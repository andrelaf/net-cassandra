namespace CassandraDemo.Api.Cql;

/// <summary>
/// DDL do keyspace de demonstração. O modelo é <b>query-first</b> e wide-column:
/// desenhamos as tabelas a partir das consultas que queremos servir, aceitando
/// desnormalização e escrita redundante em troca de leituras baratas e escrita rápida.
/// </summary>
public static class Schema
{
    public const string Keyspace = "iot";

    /// <summary>
    /// RF=1 e SimpleStrategy são adequados para o cluster single-node de dev.
    /// Em produção usaria NetworkTopologyStrategy e RF=3.
    /// </summary>
    public static string CreateKeyspace(string keyspace) => $@"
CREATE KEYSPACE IF NOT EXISTS {keyspace}
WITH replication = {{ 'class': 'SimpleStrategy', 'replication_factor': 1 }};";

    /// <summary>Tabelas na ordem de criação. A chave `Name` serve para exibir na UI.</summary>
    public static readonly IReadOnlyList<(string Name, string Cql, string Rationale)> Tables =
    [
        (
            "telemetry_by_sensor_day",
            @"
CREATE TABLE IF NOT EXISTS telemetry_by_sensor_day (
    sensor_id   text,
    day         text,
    reading_at  timestamp,
    temperature double,
    humidity    double,
    pressure    double,
    battery     double,
    region      text,
    PRIMARY KEY ((sensor_id, day), reading_at)
) WITH CLUSTERING ORDER BY (reading_at DESC)
  AND compaction = { 'class': 'TimeWindowCompactionStrategy', 'compaction_window_unit': 'DAYS', 'compaction_window_size': 1 };",
            "Série temporal write-heavy. Partição = (sensor_id, dia) faz 'time bucketing': " +
            "limita o tamanho da partição a 1 dia por sensor, evitando partições ilimitadas. " +
            "O dia é um bucket 'text' (YYYY-MM-DD) — padrão idiomático que mantém o token estável " +
            "e verificável via SELECT token(sensor_id, day). Clustering por reading_at DESC entrega as " +
            "leituras mais recentes primeiro. TimeWindowCompactionStrategy é a compaction ideal para dados temporais."
        ),
        (
            "sensor_latest",
            @"
CREATE TABLE IF NOT EXISTS sensor_latest (
    sensor_id   text PRIMARY KEY,
    reading_at  timestamp,
    temperature double,
    humidity    double,
    region      text
);",
            "Tabela de 'último valor'. Cada escrita faz upsert sobrescrevendo a linha do sensor. " +
            "Leitura O(1) do estado atual sem varrer a série temporal."
        ),
        (
            "telemetry_hot",
            @"
CREATE TABLE IF NOT EXISTS telemetry_hot (
    bucket      text,
    reading_at  timestamp,
    sensor_id   text,
    temperature double,
    PRIMARY KEY ((bucket), reading_at, sensor_id)
) WITH CLUSTERING ORDER BY (reading_at DESC);",
            "Tabela ANTI-PADRÃO usada só para comparação: bucket é constante ('ALL'), " +
            "então TODA escrita cai na mesma partição (hot partition). Demonstra a queda de " +
            "throughput e o desbalanceamento no anel de tokens."
        ),
        (
            "ingest_counters",
            @"
CREATE TABLE IF NOT EXISTS ingest_counters (
    target  text,
    day     date,
    writes  counter,
    PRIMARY KEY ((target), day)
);",
            "Tabela de contadores (CQL counter): agrega o total de escritas por engine/dia. " +
            "Demonstra o tipo counter, que tem semântica de escrita distribuída própria."
        ),
    ];
}
