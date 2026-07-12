using Cassandra;
using CassandraDemo.Api.Cql;
using CassandraDemo.Api.Models;

namespace CassandraDemo.Api.Services;

/// <summary>Consultas de leitura sobre o modelo wide-column e diagnóstico dos clusters.</summary>
public sealed class TelemetryQueryService
{
    private readonly ClusterProvider _clusters;

    public TelemetryQueryService(ClusterProvider clusters) => _clusters = clusters;

    /// <summary>
    /// Série temporal de um sensor em um dia. A leitura toca uma única partição
    /// ((sensor_id, day)) e devolve as linhas já ordenadas pelo clustering (mais recentes primeiro).
    /// </summary>
    public async Task<IReadOnlyList<TelemetryReading>> GetBySensorDayAsync(
        DbTarget target, string sensorId, string day, int limit)
    {
        var bundle = await _clusters.GetAsync(target);
        var stmt = bundle.Prepared.SelectBySensorDay.Bind(sensorId, day, limit);
        var rs = await bundle.Session.ExecuteAsync(stmt, "read");
        return rs.Select(MapReading).ToList();
    }

    public async Task<IReadOnlyList<TelemetryReading>> GetLatestAsync(DbTarget target, int limit)
    {
        var bundle = await _clusters.GetAsync(target);
        var stmt = bundle.Prepared.SelectLatest.Bind(limit);
        var rs = await bundle.Session.ExecuteAsync(stmt, "read");
        return rs.Select(row => new TelemetryReading
        {
            SensorId = row.GetValue<string>("sensor_id"),
            ReadingAt = row.GetValue<DateTimeOffset>("reading_at"),
            Temperature = row.GetValue<double>("temperature"),
            Humidity = row.GetValue<double>("humidity"),
            Region = row.GetValue<string>("region") ?? "",
        }).ToList();
    }

    public async Task<ClusterHealth> GetHealthAsync(DbTarget target)
    {
        try
        {
            var bundle = await _clusters.GetAsync(target);
            var meta = bundle.Cluster.Metadata;
            var hosts = meta.AllHosts().Select(h => new HostInfo
            {
                Address = h.Address.ToString(),
                Datacenter = h.Datacenter,
                Rack = h.Rack,
                IsUp = h.IsUp,
            }).ToList();

            var row = (await bundle.Session.ExecuteAsync(
                new SimpleStatement("SELECT cluster_name, release_version, partitioner FROM system.local")))
                .FirstOrDefault();

            return new ClusterHealth
            {
                Target = target.ToString(),
                Connected = true,
                ClusterName = row?.GetValue<string>("cluster_name"),
                CassandraVersion = row?.GetValue<string>("release_version"),
                Partitioner = row?.GetValue<string>("partitioner"),
                Hosts = hosts,
            };
        }
        catch (Exception ex)
        {
            return new ClusterHealth { Target = target.ToString(), Connected = false, Error = ex.Message };
        }
    }

    private static TelemetryReading MapReading(Row row) => new()
    {
        SensorId = row.GetValue<string>("sensor_id"),
        ReadingAt = row.GetValue<DateTimeOffset>("reading_at"),
        Temperature = row.GetValue<double>("temperature"),
        Humidity = row.GetValue<double>("humidity"),
        Pressure = row.GetValue<double>("pressure"),
        Battery = row.GetValue<double>("battery"),
        Region = row.GetValue<string>("region") ?? "",
    };
}
