export type DbTarget = "cassandra" | "scylla";
export type PartitionStrategy = "bucketed" | "singleHot";

export interface HostInfo {
  address: string;
  datacenter?: string;
  rack?: string;
  isUp: boolean;
  tokenCount: number;
}

export interface ClusterHealth {
  target: string;
  connected: boolean;
  error?: string;
  clusterName?: string;
  cassandraVersion?: string;
  partitioner?: string;
  hosts: HostInfo[];
}

export interface HealthResponse {
  cassandra: ClusterHealth;
  scylla: ClusterHealth;
}

export interface TableSchema {
  name: string;
  cql: string;
  rationale: string;
}

export interface SchemaResponse {
  keyspace: string;
  createKeyspace: string;
  tables: TableSchema[];
}

export interface LatencyStats {
  min: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  mean: number;
}

export interface BenchmarkResult {
  target: string;
  partitionStrategy: string;
  totalWrites: number;
  batches: number;
  elapsedMs: number;
  throughputPerSecond: number;
  batchLatencyMs: LatencyStats;
  distinctPartitions: number;
  consistency: string;
}

export interface BenchmarkProgress {
  phase: "ingesting" | "done";
  writesCompleted: number;
  totalWrites: number;
  elapsedMs: number;
  instantThroughput: number;
  averageThroughput: number;
  result?: BenchmarkResult;
}

export interface BenchmarkParams {
  target: DbTarget;
  sensors: number;
  readingsPerSensor: number;
  batchSize: number;
  concurrency: number;
  consistency: string;
  partitionStrategy: PartitionStrategy;
}

export interface PartitionSample {
  partitionKey: string;
  token: number;
  ringPositionPct: number;
  replicaHost?: string;
}

export interface RingBucket {
  fromPct: number;
  toPct: number;
  count: number;
}

export interface PartitionDistribution {
  target: string;
  strategy: string;
  sampleCount: number;
  distinctPartitions: number;
  distinctTokens: number;
  ringHistogram: RingBucket[];
  samples: PartitionSample[];
}

export interface TelemetryReading {
  sensorId: string;
  readingAt: string;
  temperature: number;
  humidity: number;
  pressure: number;
  battery: number;
  region: string;
}

export interface TelemetryResponse {
  sensorId: string;
  day: string;
  count: number;
  rows: TelemetryReading[];
}
