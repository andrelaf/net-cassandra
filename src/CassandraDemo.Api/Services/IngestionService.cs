using System.Diagnostics;
using System.Runtime.CompilerServices;
using Cassandra;
using CassandraDemo.Api.Models;

namespace CassandraDemo.Api.Services;

/// <summary>
/// Executa o workload de escrita (write-heavy) e emite progresso em tempo real.
/// Usa prepared statements, batches por partição (unlogged) e concorrência limitada,
/// medindo throughput (writes/s) e percentis de latência por batch.
/// </summary>
public sealed class IngestionService
{
    private readonly ClusterProvider _clusters;
    private static readonly string[] Regions = ["us-east", "us-west", "eu-central", "sa-east", "ap-south"];

    public IngestionService(ClusterProvider clusters) => _clusters = clusters;

    public async IAsyncEnumerable<BenchmarkProgress> RunAsync(
        BenchmarkRequest req, [EnumeratorCancellation] CancellationToken ct)
    {
        var bundle = await _clusters.GetAsync(req.Target);
        var profile = req.Consistency.Equals("Quorum", StringComparison.OrdinalIgnoreCase)
            ? "write-quorum" : "write-fast";

        var batches = BuildBatches(req);
        var distinctPartitions = req.PartitionStrategy == PartitionStrategy.SingleHot
            ? 1 : req.Sensors;

        long completed = 0;
        var latenciesMs = new System.Collections.Concurrent.ConcurrentBag<double>();
        var sw = Stopwatch.StartNew();

        var run = Task.Run(() => ExecuteAllAsync(
            req, bundle, profile, batches,
            written => Interlocked.Add(ref completed, written),
            latenciesMs, ct), ct);

        // Loop de amostragem: reporta progresso a cada ~200ms enquanto a carga roda.
        long lastCompleted = 0;
        double lastElapsed = 0;
        while (!run.IsCompleted)
        {
            await Task.WhenAny(run, Task.Delay(200, ct));
            var done = Interlocked.Read(ref completed);
            var elapsed = sw.Elapsed.TotalMilliseconds;
            var windowMs = Math.Max(1, elapsed - lastElapsed);
            var instant = (done - lastCompleted) / (windowMs / 1000.0);
            lastCompleted = done;
            lastElapsed = elapsed;

            yield return new BenchmarkProgress
            {
                Phase = "ingesting",
                WritesCompleted = done,
                TotalWrites = req.TotalWrites,
                ElapsedMs = elapsed,
                InstantThroughput = instant,
                AverageThroughput = done / Math.Max(0.001, elapsed / 1000.0),
            };
        }

        await run; // propaga exceções
        sw.Stop();

        var elapsedMs = sw.Elapsed.TotalMilliseconds;
        var result = new BenchmarkResult
        {
            Target = req.Target.ToString(),
            PartitionStrategy = req.PartitionStrategy.ToString(),
            TotalWrites = req.TotalWrites,
            Batches = batches.Count,
            ElapsedMs = elapsedMs,
            ThroughputPerSecond = req.TotalWrites / Math.Max(0.001, elapsedMs / 1000.0),
            BatchLatencyMs = Percentiles(latenciesMs),
            DistinctPartitions = distinctPartitions,
            Consistency = req.Consistency,
        };

        yield return new BenchmarkProgress
        {
            Phase = "done",
            WritesCompleted = req.TotalWrites,
            TotalWrites = req.TotalWrites,
            ElapsedMs = elapsedMs,
            InstantThroughput = result.ThroughputPerSecond,
            AverageThroughput = result.ThroughputPerSecond,
            Result = result,
        };
    }

    private async Task ExecuteAllAsync(
        BenchmarkRequest req, SessionBundle bundle, string profile,
        IReadOnlyList<BatchPlan> batches, Action<int> onWritten,
        System.Collections.Concurrent.ConcurrentBag<double> latencies, CancellationToken ct)
    {
        using var gate = new SemaphoreSlim(req.Concurrency);
        var tasks = new List<Task>(batches.Count);

        foreach (var plan in batches)
        {
            await gate.WaitAsync(ct);
            tasks.Add(Task.Run(async () =>
            {
                var swBatch = Stopwatch.StartNew();
                try
                {
                    var batch = BindBatch(bundle, req.PartitionStrategy, plan);
                    await bundle.Session.ExecuteAsync(batch, profile);
                    swBatch.Stop();
                    latencies.Add(swBatch.Elapsed.TotalMilliseconds);
                    onWritten(plan.Readings.Count);
                }
                finally
                {
                    gate.Release();
                }
            }, ct));
        }

        await Task.WhenAll(tasks);
    }

    private static BatchStatement BindBatch(SessionBundle bundle, PartitionStrategy strategy, BatchPlan plan)
    {
        // Batch UNLOGGED de partição única: agrupa escritas da mesma partição sem o
        // overhead do batchlog. Cross-partition em batch seria anti-padrão.
        var batch = new BatchStatement().SetBatchType(BatchType.Unlogged);
        var p = bundle.Prepared;
        foreach (var r in plan.Readings)
        {
            if (strategy == PartitionStrategy.SingleHot)
            {
                batch.Add(p.InsertHot.Bind("ALL", r.ReadingAt, r.SensorId, r.Temperature));
            }
            else
            {
                // Bucket de dia como texto 'YYYY-MM-DD' (particionamento estável e verificável).
                batch.Add(p.InsertTelemetry.Bind(
                    r.SensorId, r.Day, r.ReadingAt, r.Temperature, r.Humidity, r.Pressure, r.Battery, r.Region));
            }
        }
        return batch;
    }

    /// <summary>Gera dados sintéticos e os agrupa em batches por partição.</summary>
    private static IReadOnlyList<BatchPlan> BuildBatches(BenchmarkRequest req)
    {
        var rnd = new Random(1234);
        var baseDay = new DateOnly(2026, 7, 10).ToString("yyyy-MM-dd");
        var baseInstant = new DateTimeOffset(2026, 7, 10, 0, 0, 0, TimeSpan.Zero);
        var plans = new List<BatchPlan>();

        for (var s = 0; s < req.Sensors; s++)
        {
            var sensorId = $"sensor-{s:D5}";
            var region = Regions[s % Regions.Length];
            var current = new List<Reading>(req.BatchSize);

            for (var k = 0; k < req.ReadingsPerSensor; k++)
            {
                var readingAt = baseInstant.AddSeconds(k * 30);
                current.Add(new Reading(
                    sensorId, baseDay, readingAt,
                    Temperature: 15 + rnd.NextDouble() * 20,
                    Humidity: 30 + rnd.NextDouble() * 60,
                    Pressure: 990 + rnd.NextDouble() * 40,
                    Battery: 100 - rnd.NextDouble() * 40,
                    Region: region));

                if (current.Count == req.BatchSize)
                {
                    plans.Add(new BatchPlan(current));
                    current = new List<Reading>(req.BatchSize);
                }
            }
            if (current.Count > 0) plans.Add(new BatchPlan(current));
        }

        return plans;
    }

    private static LatencyStats Percentiles(IEnumerable<double> values)
    {
        var arr = values.ToArray();
        if (arr.Length == 0) return new LatencyStats();
        Array.Sort(arr);
        double Pct(double q)
        {
            var idx = (int)Math.Ceiling(q / 100.0 * arr.Length) - 1;
            return arr[Math.Clamp(idx, 0, arr.Length - 1)];
        }
        return new LatencyStats
        {
            Min = arr[0],
            P50 = Pct(50),
            P95 = Pct(95),
            P99 = Pct(99),
            Max = arr[^1],
            Mean = arr.Average(),
        };
    }

    private readonly record struct Reading(
        string SensorId, string Day, DateTimeOffset ReadingAt,
        double Temperature, double Humidity, double Pressure, double Battery, string Region);

    private sealed record BatchPlan(List<Reading> Readings);
}
