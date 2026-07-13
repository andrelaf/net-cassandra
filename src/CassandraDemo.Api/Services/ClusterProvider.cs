using System.Collections.Concurrent;
using Cassandra;
using CassandraDemo.Api.Cql;
using CassandraDemo.Api.Models;
using ISession = Cassandra.ISession;

namespace CassandraDemo.Api.Services;

/// <summary>
/// Mantém uma <see cref="ISession"/> por engine (Cassandra e ScyllaDB), aplicando
/// o schema uma única vez e cacheando prepared statements. As sessões são caras e
/// thread-safe: devem viver durante toda a aplicação (singleton) e ser compartilhadas.
/// </summary>
public sealed class ClusterProvider : IAsyncDisposable
{
    private readonly IConfiguration _config;
    private readonly ILogger<ClusterProvider> _log;

    private readonly ConcurrentDictionary<DbTarget, Task<SessionBundle>> _sessions = new();

    public ClusterProvider(IConfiguration config, ILogger<ClusterProvider> log)
    {
        _config = config;
        _log = log;
    }

    /// <summary>Sessão + cache de prepared statements de uma engine (conecta na primeira chamada).</summary>
    public Task<SessionBundle> GetAsync(DbTarget target) =>
        _sessions.GetOrAdd(target, t =>
        {
            var task = ConnectAndPrepareAsync(t);
            // Não cacheia falhas: se a conexão der erro (ex.: container ainda subindo),
            // remove a entrada para permitir nova tentativa numa requisição futura.
            _ = task.ContinueWith(
                _ => _sessions.TryRemove(new KeyValuePair<DbTarget, Task<SessionBundle>>(t, task)),
                TaskContinuationOptions.OnlyOnFaulted | TaskContinuationOptions.ExecuteSynchronously);
            return task;
        });

    private async Task<SessionBundle> ConnectAndPrepareAsync(DbTarget target)
    {
        var (host, port) = Endpoint(target);
        _log.LogInformation("Conectando em {Target} ({Host}:{Port})...", target, host, port);

        // Conecta sem keyspace, cria o keyspace e as tabelas de forma idempotente.
        var (cluster, session) = await ConnectWithRetryAsync(target, host, port);
        await ApplySchemaAsync(session);
        session.ChangeKeyspace(Schema.Keyspace);

        var prepared = await PrepareStatementsAsync(session);
        _log.LogInformation("{Target} pronto (keyspace '{Ks}').", target, Schema.Keyspace);
        return new SessionBundle(target, cluster, session, prepared);
    }

    private static ICluster BuildCluster(string host, int port) =>
        Cluster.Builder()
            .AddContactPoint(host)
            .WithPort(port)
            // Token-aware + DC-aware: o driver roteia cada escrita direto para a réplica
            // dona do token da partição, economizando um hop de coordenação. O datacenter
            // local é inferido do primeiro nó contatado — funciona para Cassandra (dc1) e
            // ScyllaDB (datacenter1) sem hardcode.
            .WithLoadBalancingPolicy(new TokenAwarePolicy(new DCAwareRoundRobinPolicy()))
            .WithReconnectionPolicy(new ConstantReconnectionPolicy(2000))
            .WithQueryTimeout(30000)
            .WithPoolingOptions(
                new PoolingOptions()
                    .SetMaxConnectionsPerHost(HostDistance.Local, 8)
                    .SetCoreConnectionsPerHost(HostDistance.Local, 4))
            .WithExecutionProfiles(opts => opts
                .WithProfile("write-fast", p => p.WithConsistencyLevel(ConsistencyLevel.LocalOne))
                .WithProfile("write-quorum", p => p.WithConsistencyLevel(ConsistencyLevel.Quorum))
                .WithProfile("read", p => p.WithConsistencyLevel(ConsistencyLevel.LocalOne)))
            .Build();

    private async Task<(ICluster, ISession)> ConnectWithRetryAsync(DbTarget target, string host, int port)
    {
        const int maxAttempts = 30;
        for (var attempt = 1; ; attempt++)
        {
            // Reconstrói o cluster a cada tentativa: um erro fatal de init é cacheado no
            // objeto Cluster, então reusá-lo nunca se recuperaria.
            var cluster = BuildCluster(host, port);
            try
            {
                var session = await cluster.ConnectAsync();
                return (cluster, session);
            }
            catch (Exception ex) when (attempt < maxAttempts)
            {
                _log.LogWarning("{Target} indisponível (tentativa {Attempt}/{Max}): {Msg}",
                    target, attempt, maxAttempts, ex.Message);
                await cluster.ShutdownAsync();
                await Task.Delay(TimeSpan.FromSeconds(3));
            }
        }
    }

    private static async Task ApplySchemaAsync(ISession session)
    {
        await session.ExecuteAsync(new SimpleStatement(Schema.CreateKeyspace(Schema.Keyspace)));
        session.ChangeKeyspace(Schema.Keyspace);
        foreach (var (_, cql, _) in Schema.Tables)
            await session.ExecuteAsync(new SimpleStatement(cql));
    }

    private static async Task<PreparedStatements> PrepareStatementsAsync(ISession session)
    {
        // Prepared statements: o servidor faz o parse/plan uma vez; cada execução envia
        // só o id + valores. Essencial em cargas write-heavy.
        var insertTelemetry = await session.PrepareAsync(@"
INSERT INTO telemetry_by_sensor_day (sensor_id, day, reading_at, temperature, humidity, pressure, battery, region)
VALUES (?, ?, ?, ?, ?, ?, ?, ?)");

        var upsertLatest = await session.PrepareAsync(@"
INSERT INTO sensor_latest (sensor_id, reading_at, temperature, humidity, region)
VALUES (?, ?, ?, ?, ?)");

        // Mesmas 8 colunas do insert bucketed: a única variável entre os dois é a chave
        // de partição, que é o que o benchmark quer medir.
        var insertHot = await session.PrepareAsync(@"
INSERT INTO telemetry_hot (bucket, reading_at, sensor_id, day, temperature, humidity, pressure, battery, region)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");

        var incCounter = await session.PrepareAsync(@"
UPDATE ingest_counters SET writes = writes + ? WHERE target = ? AND day = ?");

        var selectBySensorDay = await session.PrepareAsync(@"
SELECT sensor_id, day, reading_at, temperature, humidity, pressure, battery, region
FROM telemetry_by_sensor_day
WHERE sensor_id = ? AND day = ? LIMIT ?");

        var selectLatest = await session.PrepareAsync(@"
SELECT sensor_id, reading_at, temperature, humidity, region FROM sensor_latest LIMIT ?");

        return new PreparedStatements(
            insertTelemetry, upsertLatest, insertHot, incCounter, selectBySensorDay, selectLatest);
    }

    private (string Host, int Port) Endpoint(DbTarget target)
    {
        var section = _config.GetSection($"Clusters:{target}");
        var host = section["Host"] ?? "localhost";
        var port = int.TryParse(section["Port"], out var p) ? p : (target == DbTarget.Scylla ? 9043 : 9042);
        return (host, port);
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var task in _sessions.Values)
        {
            if (!task.IsCompletedSuccessfully) continue;
            var bundle = await task;
            await bundle.Session.ShutdownAsync();
            await bundle.Cluster.ShutdownAsync();
        }
    }
}

/// <summary>Conjunto imutável de prepared statements reutilizados por todas as requisições.</summary>
public sealed record PreparedStatements(
    PreparedStatement InsertTelemetry,
    PreparedStatement UpsertLatest,
    PreparedStatement InsertHot,
    PreparedStatement IncCounter,
    PreparedStatement SelectBySensorDay,
    PreparedStatement SelectLatest);

/// <summary>Sessão de uma engine + metadados + prepared statements.</summary>
public sealed record SessionBundle(
    DbTarget Target,
    ICluster Cluster,
    ISession Session,
    PreparedStatements Prepared);
