namespace CassandraDemo.Api.Models;

/// <summary>Alvo do teste: qual engine CQL usar.</summary>
public enum DbTarget
{
    Cassandra,
    Scylla
}

/// <summary>
/// Estratégia de particionamento demonstrada no benchmark de escrita.
/// <list type="bullet">
/// <item><b>Bucketed</b>: chave de partição (sensor_id, dia) — distribui a carga
/// por milhares de partições, padrão recomendado para séries temporais.</item>
/// <item><b>SingleHot</b>: chave de partição constante — concentra tudo em uma
/// única partição (anti-padrão "hot partition") para efeito de comparação.</item>
/// </list>
/// </summary>
public enum PartitionStrategy
{
    Bucketed,
    SingleHot
}

/// <summary>Parâmetros do workload de escrita (write-heavy).</summary>
public sealed record BenchmarkRequest
{
    public DbTarget Target { get; init; } = DbTarget.Cassandra;
    public int Sensors { get; init; } = 500;
    public int ReadingsPerSensor { get; init; } = 200;
    public int BatchSize { get; init; } = 20;
    public int Concurrency { get; init; } = 32;
    public string Consistency { get; init; } = "LocalOne";
    public PartitionStrategy PartitionStrategy { get; init; } = PartitionStrategy.Bucketed;

    public long TotalWrites => (long)Sensors * ReadingsPerSensor;
}

/// <summary>Evento de progresso emitido durante o benchmark (via SSE).</summary>
public sealed record BenchmarkProgress
{
    public required string Phase { get; init; }          // "ingesting" | "done"
    public long WritesCompleted { get; init; }
    public long TotalWrites { get; init; }
    public double ElapsedMs { get; init; }
    public double InstantThroughput { get; init; }       // writes/s na última janela
    public double AverageThroughput { get; init; }        // writes/s acumulado
    public BenchmarkResult? Result { get; init; }         // preenchido só na fase "done"
}

/// <summary>Resultado consolidado de um benchmark de escrita.</summary>
public sealed record BenchmarkResult
{
    public required string Target { get; init; }
    public required string PartitionStrategy { get; init; }
    public long TotalWrites { get; init; }
    public int Batches { get; init; }
    public double ElapsedMs { get; init; }
    public double ThroughputPerSecond { get; init; }
    public LatencyStats BatchLatencyMs { get; init; } = new();
    public int DistinctPartitions { get; init; }
    public string Consistency { get; init; } = "";
}

/// <summary>Percentis de latência (ms) de uma amostra de operações.</summary>
public sealed record LatencyStats
{
    public double Min { get; init; }
    public double P50 { get; init; }
    public double P95 { get; init; }
    public double P99 { get; init; }
    public double Max { get; init; }
    public double Mean { get; init; }
}

/// <summary>Uma leitura de telemetria devolvida por consultas de série temporal.</summary>
public sealed record TelemetryReading
{
    public required string SensorId { get; init; }
    public DateTimeOffset ReadingAt { get; init; }
    public double Temperature { get; init; }
    public double Humidity { get; init; }
    public double Pressure { get; init; }
    public double Battery { get; init; }
    public string Region { get; init; } = "";
}

/// <summary>Status de conectividade e topologia de um cluster.</summary>
public sealed record ClusterHealth
{
    public required string Target { get; init; }
    public bool Connected { get; init; }
    public string? Error { get; init; }
    public string? ClusterName { get; init; }
    public string? CassandraVersion { get; init; }
    public string? Partitioner { get; init; }
    public IReadOnlyList<HostInfo> Hosts { get; init; } = [];
}

public sealed record HostInfo
{
    public required string Address { get; init; }
    public string? Datacenter { get; init; }
    public string? Rack { get; init; }
    public bool IsUp { get; init; }
    public int TokenCount { get; init; }
}

/// <summary>
/// Amostra de particionamento: token Murmur3 calculado para cada chave e o host
/// réplica escolhido pelo driver (token-aware routing).
/// </summary>
public sealed record PartitionSample
{
    public required string PartitionKey { get; init; }
    public long Token { get; init; }
    public double RingPositionPct { get; init; }   // 0..100 posição no anel de tokens
    public string? ReplicaHost { get; init; }
}

public sealed record PartitionDistribution
{
    public required string Target { get; init; }
    public required string Strategy { get; init; }
    public int SampleCount { get; init; }
    public int DistinctPartitions { get; init; }
    public int DistinctTokens { get; init; }
    /// <summary>Contagem de chaves por fatia do anel (histograma de 0..100%).</summary>
    public IReadOnlyList<RingBucket> RingHistogram { get; init; } = [];
    public IReadOnlyList<PartitionSample> Samples { get; init; } = [];
}

public sealed record RingBucket
{
    public double FromPct { get; init; }
    public double ToPct { get; init; }
    public int Count { get; init; }
}
