import { useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import type { BenchmarkParams, BenchmarkResult, DbTarget, PartitionStrategy } from "../types";
import { Card, NumberField, Segmented, Stat, fmt } from "./ui";

interface Point { t: number; throughput: number; }

const TARGET_COLOR: Record<string, string> = {
  Cassandra: "var(--cassandra)",
  Scylla: "var(--scylla)",
};

export function Benchmark() {
  const [params, setParams] = useState<BenchmarkParams>({
    target: "cassandra",
    sensors: 500,
    readingsPerSensor: 200,
    batchSize: 20,
    concurrency: 32,
    consistency: "LocalOne",
    partitionStrategy: "bucketed",
  });
  const [running, setRunning] = useState(false);
  const [series, setSeries] = useState<Point[]>([]);
  const [pct, setPct] = useState(0);
  const [live, setLive] = useState<{ done: number; total: number; instant: number } | null>(null);
  const [results, setResults] = useState<BenchmarkResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);

  const set = <K extends keyof BenchmarkParams>(k: K, v: BenchmarkParams[K]) =>
    setParams((p) => ({ ...p, [k]: v }));

  const run = () => {
    setRunning(true);
    setError(null);
    setSeries([]);
    setPct(0);
    setLive(null);
    const started = performance.now();

    cancelRef.current = api.runBenchmark(
      params,
      (p) => {
        if (p.phase === "ingesting") {
          const t = (performance.now() - started) / 1000;
          setSeries((s) => [...s, { t: Number(t.toFixed(1)), throughput: Math.round(p.instantThroughput) }]);
          setPct(p.totalWrites ? (p.writesCompleted / p.totalWrites) * 100 : 0);
          setLive({ done: p.writesCompleted, total: p.totalWrites, instant: p.instantThroughput });
        } else if (p.phase === "done" && p.result) {
          setPct(100);
          setLive({ done: p.result.totalWrites, total: p.result.totalWrites, instant: p.result.throughputPerSecond });
          setResults((r) => [p.result!, ...r].slice(0, 6));
          setRunning(false);
        }
      },
      (err) => {
        setError(err);
        setRunning(false);
      },
    );
  };

  const stop = () => {
    cancelRef.current?.();
    setRunning(false);
  };

  const comparison = results.slice(0, 4).map((r) => ({
    name: `${r.target}/${r.partitionStrategy === "Bucketed" ? "bkt" : "hot"}`,
    throughput: Math.round(r.throughputPerSecond),
    target: r.target,
  }));

  return (
    <div className="stack">
      <Card
        title="Configuração do workload"
        desc="Cada leitura vira um INSERT no modelo wide-column, agrupado em batches unlogged por partição, com prepared statements e concorrência limitada. Total de escritas = sensores × leituras/sensor."
      >
        <div className="controls">
          <div className="field">
            <label>Engine</label>
            <Segmented<DbTarget>
              value={params.target}
              onChange={(v) => set("target", v)}
              options={[
                { value: "cassandra", label: "Cassandra" },
                { value: "scylla", label: "ScyllaDB" },
              ]}
            />
          </div>
          <div className="field">
            <label>Estratégia de partição</label>
            <Segmented<PartitionStrategy>
              value={params.partitionStrategy}
              onChange={(v) => set("partitionStrategy", v)}
              options={[
                { value: "bucketed", label: "Bucketed" },
                { value: "singleHot", label: "Hot partition" },
              ]}
            />
          </div>
          <div className="field">
            <label>Consistência</label>
            <select value={params.consistency} onChange={(e) => set("consistency", e.target.value)}>
              <option value="LocalOne">LocalOne (rápido)</option>
              <option value="Quorum">Quorum (seguro)</option>
            </select>
          </div>
          <NumberField label="Sensores" value={params.sensors} min={1} max={20000} onChange={(v) => set("sensors", v)} />
          <NumberField label="Leituras / sensor" value={params.readingsPerSensor} min={1} max={5000} onChange={(v) => set("readingsPerSensor", v)} />
          <NumberField label="Batch size" value={params.batchSize} min={1} max={100} onChange={(v) => set("batchSize", v)} />
          <NumberField label="Concorrência" value={params.concurrency} min={1} max={256} onChange={(v) => set("concurrency", v)} />
          <div className="field">
            <label>Total de escritas</label>
            <input readOnly value={fmt(params.sensors * params.readingsPerSensor)} />
          </div>
        </div>
        <div className="row" style={{ marginTop: 16 }}>
          {!running ? (
            <button className="btn" onClick={run}>▶ Executar benchmark</button>
          ) : (
            <button className="btn ghost" onClick={stop}>■ Parar</button>
          )}
          {params.partitionStrategy === "singleHot" && (
            <span className="hint">⚠ Hot partition: toda escrita cai na tabela telemetry_hot em uma única partição.</span>
          )}
          {error && <span className="err-text">{error}</span>}
        </div>
      </Card>

      {(running || live) && (
        <Card title="Ingestão ao vivo" desc="Throughput instantâneo transmitido pelo backend via Server-Sent Events.">
          <div className="progress" style={{ marginBottom: 12 }}>
            <div style={{ width: `${pct}%` }} />
          </div>
          <div className="grid grid-3" style={{ marginBottom: 16 }}>
            <Stat label="Progresso" value={`${pct.toFixed(0)}%`} sub={live ? `${fmt(live.done)} / ${fmt(live.total)}` : "—"} />
            <Stat label="Throughput instantâneo" value={live ? fmt(live.instant) : "—"} unit="w/s" color="var(--accent-2)" />
            <Stat label="Amostras" value={series.length} sub="janelas de ~200ms" />
          </div>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={series} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent-2)" stopOpacity={0.5} />
                  <stop offset="100%" stopColor="var(--accent-2)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--border)" vertical={false} />
              <XAxis dataKey="t" unit="s" stroke="var(--text-faint)" fontSize={11} />
              <YAxis stroke="var(--text-faint)" fontSize={11} width={54} tickFormatter={(v) => fmt(v)} />
              <Tooltip
                contentStyle={{ background: "var(--bg-elev2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                formatter={(v: number) => [`${fmt(v)} w/s`, "throughput"]}
                labelFormatter={(l) => `${l}s`}
              />
              <Area type="monotone" dataKey="throughput" stroke="var(--accent-2)" strokeWidth={2} fill="url(#g)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </Card>
      )}

      {results.length > 0 && (
        <div className="grid grid-2">
          <Card title="Último resultado">
            <ResultDetail r={results[0]} />
          </Card>
          <Card title="Comparativo de throughput" desc="Últimas execuções (mantidas nesta sessão). Rode Cassandra e Scylla, ou bucketed e hot, para comparar.">
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={comparison} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="name" stroke="var(--text-faint)" fontSize={11} />
                <YAxis stroke="var(--text-faint)" fontSize={11} width={54} tickFormatter={(v) => fmt(v)} />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  contentStyle={{ background: "var(--bg-elev2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                  formatter={(v: number) => [`${fmt(v)} w/s`, "throughput"]}
                />
                <Bar dataKey="throughput" radius={[4, 4, 0, 0]}>
                  {comparison.map((c, i) => (
                    <Cell key={i} fill={TARGET_COLOR[c.target] ?? "var(--accent)"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      )}

      {results.length > 0 && (
        <Card title="Latência de batch (ms)" desc="Percentis medidos por batch executado. p99 alto indica cauda — típico em hot partitions ou consistência mais forte.">
          <LatencyChart results={results.slice(0, 4)} />
        </Card>
      )}
    </div>
  );
}

function ResultDetail({ r }: { r: BenchmarkResult }) {
  return (
    <div className="stack">
      <div className="grid grid-2">
        <Stat label="Throughput" value={fmt(r.throughputPerSecond)} unit="w/s" color={TARGET_COLOR[r.target]} />
        <Stat label="Tempo total" value={fmt(r.elapsedMs / 1000, 2)} unit="s" />
        <Stat label="Escritas" value={fmt(r.totalWrites)} sub={`${fmt(r.batches)} batches`} />
        <Stat label="Partições distintas" value={fmt(r.distinctPartitions)} color={r.distinctPartitions === 1 ? "var(--bad)" : "var(--good)"} />
      </div>
      <table>
        <tbody>
          <tr><td className="muted">Engine / estratégia</td><td>{r.target} · {r.partitionStrategy}</td></tr>
          <tr><td className="muted">Consistência</td><td>{r.consistency}</td></tr>
          <tr><td className="muted">Latência p50 / p95 / p99</td><td className="mono">{r.batchLatencyMs.p50.toFixed(1)} / {r.batchLatencyMs.p95.toFixed(1)} / {r.batchLatencyMs.p99.toFixed(1)} ms</td></tr>
          <tr><td className="muted">Latência min / max</td><td className="mono">{r.batchLatencyMs.min.toFixed(1)} / {r.batchLatencyMs.max.toFixed(1)} ms</td></tr>
        </tbody>
      </table>
    </div>
  );
}

function LatencyChart({ results }: { results: BenchmarkResult[] }) {
  const data = results.map((r) => ({
    name: `${r.target}/${r.partitionStrategy === "Bucketed" ? "bkt" : "hot"}`,
    p50: Number(r.batchLatencyMs.p50.toFixed(1)),
    p95: Number(r.batchLatencyMs.p95.toFixed(1)),
    p99: Number(r.batchLatencyMs.p99.toFixed(1)),
  }));
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="name" stroke="var(--text-faint)" fontSize={11} />
        <YAxis stroke="var(--text-faint)" fontSize={11} width={44} unit="ms" />
        <Tooltip
          cursor={{ fill: "rgba(255,255,255,0.04)" }}
          contentStyle={{ background: "var(--bg-elev2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="p50" fill="var(--good)" radius={[3, 3, 0, 0]} />
        <Bar dataKey="p95" fill="var(--warn)" radius={[3, 3, 0, 0]} />
        <Bar dataKey="p99" fill="var(--bad)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
