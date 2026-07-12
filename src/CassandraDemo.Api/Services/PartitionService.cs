using CassandraDemo.Api.Cql;
using CassandraDemo.Api.Models;

namespace CassandraDemo.Api.Services;

/// <summary>
/// Demonstra particionamento calculando o token Murmur3 de chaves de exemplo e
/// mostrando como elas se distribuem no anel — o coração de como Cassandra/Scylla
/// espalham (ou concentram) a carga.
/// </summary>
public sealed class PartitionService
{
    private readonly ClusterProvider _clusters;
    private const int RingBuckets = 24;

    public PartitionService(ClusterProvider clusters) => _clusters = clusters;

    public async Task<PartitionDistribution> ComputeAsync(DbTarget target, PartitionStrategy strategy, int sampleCount)
    {
        sampleCount = Math.Clamp(sampleCount, 1, 5000);
        var bundle = await _clusters.GetAsync(target);
        var meta = bundle.Cluster.Metadata;
        const string baseDay = "2026-07-10";

        var samples = new List<PartitionSample>(Math.Min(sampleCount, 200));
        var histogram = new int[RingBuckets];
        var distinctPartitions = new HashSet<string>();
        var distinctTokens = new HashSet<long>();

        for (var i = 0; i < sampleCount; i++)
        {
            string partitionKey;
            long token;
            byte[] routingKey;

            if (strategy == PartitionStrategy.SingleHot)
            {
                // Chave constante -> sempre o mesmo token -> uma única partição (hot).
                partitionKey = "bucket='ALL'";
                routingKey = Murmur3Token.Text("ALL");
                token = Murmur3Token.ForSingle(routingKey);
            }
            else
            {
                var sensorId = $"sensor-{i:D5}";
                partitionKey = $"(sensor_id='{sensorId}', day='{baseDay}')";
                routingKey = Murmur3Token.EncodeComposite(
                    Murmur3Token.Text(sensorId), Murmur3Token.Text(baseDay));
                token = Murmur3Token.ForComposite(
                    Murmur3Token.Text(sensorId), Murmur3Token.Text(baseDay));
            }

            distinctPartitions.Add(partitionKey);
            distinctTokens.Add(token);

            var pct = Murmur3Token.RingPositionPct(token);
            var bucket = Math.Clamp((int)(pct / 100.0 * RingBuckets), 0, RingBuckets - 1);
            histogram[bucket]++;

            // Guarda só as primeiras N amostras detalhadas para a UI (com host réplica).
            if (samples.Count < 200)
            {
                string? replica = null;
                try
                {
                    var replicas = meta.GetReplicas(Schema.Keyspace, routingKey);
                    replica = replicas.FirstOrDefault()?.Address.ToString();
                }
                catch { /* metadata pode não ter token map em single-node; ignora */ }

                samples.Add(new PartitionSample
                {
                    PartitionKey = partitionKey,
                    Token = token,
                    RingPositionPct = pct,
                    ReplicaHost = replica,
                });
            }
        }

        var ringHistogram = new List<RingBucket>(RingBuckets);
        for (var b = 0; b < RingBuckets; b++)
        {
            ringHistogram.Add(new RingBucket
            {
                FromPct = b * 100.0 / RingBuckets,
                ToPct = (b + 1) * 100.0 / RingBuckets,
                Count = histogram[b],
            });
        }

        return new PartitionDistribution
        {
            Target = target.ToString(),
            Strategy = strategy.ToString(),
            SampleCount = sampleCount,
            DistinctPartitions = distinctPartitions.Count,
            DistinctTokens = distinctTokens.Count,
            RingHistogram = ringHistogram,
            Samples = samples,
        };
    }
}
