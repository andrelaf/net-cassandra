import type {
  BenchmarkParams,
  BenchmarkProgress,
  HealthResponse,
  PartitionDistribution,
  PartitionStrategy,
  SchemaResponse,
  TelemetryResponse,
} from "./types";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

export const api = {
  health: () => getJson<HealthResponse>("/api/health"),
  schema: () => getJson<SchemaResponse>("/api/schema"),

  partitions: (target: string, strategy: PartitionStrategy, sampleCount: number) =>
    getJson<PartitionDistribution>(
      `/api/partitions?target=${target}&strategy=${strategy}&sampleCount=${sampleCount}`,
    ),

  telemetry: (target: string, sensorId: string, day: string, limit: number) =>
    getJson<TelemetryResponse>(
      `/api/telemetry?target=${target}&sensorId=${encodeURIComponent(sensorId)}&day=${day}&limit=${limit}`,
    ),

  /**
   * Executa o benchmark de escrita consumindo o stream SSE do backend.
   * Retorna uma função para cancelar (fecha o EventSource).
   */
  runBenchmark(
    p: BenchmarkParams,
    onProgress: (progress: BenchmarkProgress) => void,
    onError: (err: string) => void,
  ): () => void {
    const qs = new URLSearchParams({
      target: p.target,
      sensors: String(p.sensors),
      readingsPerSensor: String(p.readingsPerSensor),
      batchSize: String(p.batchSize),
      concurrency: String(p.concurrency),
      consistency: p.consistency,
      partitionStrategy: p.partitionStrategy,
    });
    const es = new EventSource(`/api/ingest/stream?${qs.toString()}`);

    const handle = (e: MessageEvent) => {
      try {
        onProgress(JSON.parse(e.data) as BenchmarkProgress);
      } catch {
        /* ignora frames malformados */
      }
    };

    es.addEventListener("ingesting", handle as EventListener);
    es.addEventListener("done", (e) => {
      handle(e as MessageEvent);
      es.close();
    });
    es.onerror = () => {
      // EventSource dispara onerror também no fim normal do stream; só reporta
      // se ainda estava conectando/aberto.
      if (es.readyState !== EventSource.CLOSED) {
        onError("Falha na conexão com o stream de ingestão.");
      }
      es.close();
    };

    return () => es.close();
  },
};
