using System.Text.Json;
using System.Text.Json.Serialization;
using CassandraDemo.Api.Cql;
using CassandraDemo.Api.Models;
using CassandraDemo.Api.Services;

var builder = WebApplication.CreateBuilder(args);

builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
});

builder.Services.AddOpenApi();
// Demo: libera qualquer origem para facilitar o front rodar em qualquer porta.
// (O front usa o proxy same-origin do Vite; isto é apenas uma rede de segurança.)
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

// Serviços de domínio (singletons: sessões e prepared statements são compartilhados).
builder.Services.AddSingleton<ClusterProvider>();
builder.Services.AddSingleton<IngestionService>();
builder.Services.AddSingleton<TelemetryQueryService>();
builder.Services.AddSingleton<PartitionService>();

var app = builder.Build();

app.UseCors();
app.MapOpenApi();

// JSON options reutilizadas no streaming SSE.
var jsonOpts = new JsonSerializerOptions(JsonSerializerDefaults.Web)
{
    Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) }
};

static DbTarget ParseTarget(string? s) =>
    string.Equals(s, "scylla", StringComparison.OrdinalIgnoreCase) ? DbTarget.Scylla : DbTarget.Cassandra;

static PartitionStrategy ParseStrategy(string? s) =>
    string.Equals(s, "singleHot", StringComparison.OrdinalIgnoreCase) ? PartitionStrategy.SingleHot : PartitionStrategy.Bucketed;

// ---------------------------------------------------------------------------
// Health / topologia
// ---------------------------------------------------------------------------
app.MapGet("/api/health", async (TelemetryQueryService svc) => new
{
    cassandra = await svc.GetHealthAsync(DbTarget.Cassandra),
    scylla = await svc.GetHealthAsync(DbTarget.Scylla),
})
.WithSummary("Status de conectividade e topologia das duas engines.");

app.MapGet("/api/health/{target}", async (string target, TelemetryQueryService svc) =>
    Results.Ok(await svc.GetHealthAsync(ParseTarget(target))));

// ---------------------------------------------------------------------------
// Schema / modelagem
// ---------------------------------------------------------------------------
app.MapGet("/api/schema", () => new
{
    keyspace = Schema.Keyspace,
    createKeyspace = Schema.CreateKeyspace(Schema.Keyspace).Trim(),
    tables = Schema.Tables.Select(t => new
    {
        name = t.Name,
        cql = t.Cql.Trim(),
        rationale = t.Rationale,
    }),
})
.WithSummary("DDL do keyspace e a justificativa de modelagem de cada tabela.");

// ---------------------------------------------------------------------------
// Ingestão write-heavy — streaming de progresso via Server-Sent Events
// ---------------------------------------------------------------------------
app.MapGet("/api/ingest/stream", async (HttpContext ctx, IngestionService svc,
    string? target, int? sensors, int? readingsPerSensor, int? batchSize,
    int? concurrency, string? consistency, string? partitionStrategy) =>
{
    var req = new BenchmarkRequest
    {
        Target = ParseTarget(target),
        Sensors = Math.Clamp(sensors ?? 500, 1, 20000),
        ReadingsPerSensor = Math.Clamp(readingsPerSensor ?? 200, 1, 5000),
        BatchSize = Math.Clamp(batchSize ?? 20, 1, 100),
        Concurrency = Math.Clamp(concurrency ?? 32, 1, 256),
        Consistency = consistency ?? "LocalOne",
        PartitionStrategy = ParseStrategy(partitionStrategy),
    };

    ctx.Response.Headers.CacheControl = "no-cache";
    ctx.Response.Headers.ContentType = "text/event-stream";
    ctx.Response.Headers["X-Accel-Buffering"] = "no";

    await foreach (var progress in svc.RunAsync(req, ctx.RequestAborted))
    {
        var json = JsonSerializer.Serialize(progress, jsonOpts);
        await ctx.Response.WriteAsync($"event: {progress.Phase}\ndata: {json}\n\n", ctx.RequestAborted);
        await ctx.Response.Body.FlushAsync(ctx.RequestAborted);
    }
})
.WithSummary("Executa o benchmark de escrita e transmite o progresso em tempo real (SSE).");

// Versão não-streaming (conveniência para scripts/testes).
app.MapPost("/api/ingest", async (BenchmarkRequest req, IngestionService svc, CancellationToken ct) =>
{
    BenchmarkResult? final = null;
    await foreach (var p in svc.RunAsync(req, ct))
        if (p.Result is not null) final = p.Result;
    return Results.Ok(final);
})
.WithSummary("Executa o benchmark e devolve apenas o resultado final.");

// ---------------------------------------------------------------------------
// Consultas de série temporal
// ---------------------------------------------------------------------------
app.MapGet("/api/telemetry", async (TelemetryQueryService svc,
    string? target, string sensorId, string? day, int? limit) =>
{
    var d = string.IsNullOrWhiteSpace(day) ? "2026-07-10" : day;
    var rows = await svc.GetBySensorDayAsync(ParseTarget(target), sensorId, d, Math.Clamp(limit ?? 100, 1, 5000));
    return Results.Ok(new { sensorId, day = d, count = rows.Count, rows });
})
.WithSummary("Série temporal de um sensor em um dia (uma única partição).");

app.MapGet("/api/telemetry/latest", async (TelemetryQueryService svc, string? target, int? limit) =>
    Results.Ok(await svc.GetLatestAsync(ParseTarget(target), Math.Clamp(limit ?? 50, 1, 1000))))
.WithSummary("Snapshot do último valor por sensor (tabela sensor_latest).");

// ---------------------------------------------------------------------------
// Explorador de particionamento (tokens Murmur3 no anel)
// ---------------------------------------------------------------------------
app.MapGet("/api/partitions", async (PartitionService svc,
    string? target, string? strategy, int? sampleCount) =>
    Results.Ok(await svc.ComputeAsync(ParseTarget(target), ParseStrategy(strategy), sampleCount ?? 1000)))
.WithSummary("Calcula tokens Murmur3 de chaves de exemplo e sua distribuição no anel.");

app.MapGet("/", () => Results.Redirect("/openapi/v1.json"));

app.Run();
