import { useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import type { DbTarget, PartitionDistribution, PartitionStrategy } from "../types";
import { Card, NumberField, Segmented, Stat, fmt } from "./ui";

export function Partitioning() {
  const [target, setTarget] = useState<DbTarget>("cassandra");
  const [strategy, setStrategy] = useState<PartitionStrategy>("bucketed");
  const [sampleCount, setSampleCount] = useState(1000);
  const [dist, setDist] = useState<PartitionDistribution | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    setLoading(true);
    setError(null);
    api.partitions(target, strategy, sampleCount)
      .then(setDist)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  };

  const histogram = dist?.ringHistogram.map((b) => ({
    range: `${b.fromPct.toFixed(0)}`,
    count: b.count,
  }));

  const hot = dist?.strategy === "SingleHot";

  return (
    <div className="stack">
      <Card
        title="Explorador de particionamento"
        desc="Calculamos o token Murmur3 real de cada chave de partição (mesma codificação do servidor) e mostramos onde ela cai no anel [-2⁶³, 2⁶³). É assim que a engine decide em qual nó/shard o dado vive."
      >
        <div className="controls">
          <div className="field">
            <label>Engine</label>
            <Segmented<DbTarget>
              value={target}
              onChange={setTarget}
              options={[
                { value: "cassandra", label: "Cassandra" },
                { value: "scylla", label: "ScyllaDB" },
              ]}
            />
          </div>
          <div className="field">
            <label>Estratégia de chave</label>
            <Segmented<PartitionStrategy>
              value={strategy}
              onChange={setStrategy}
              options={[
                { value: "bucketed", label: "(sensor, dia)" },
                { value: "singleHot", label: "constante" },
              ]}
            />
          </div>
          <NumberField label="Nº de chaves" value={sampleCount} min={1} max={5000} onChange={setSampleCount} />
          <div className="field">
            <label>&nbsp;</label>
            <button className="btn" onClick={run} disabled={loading}>{loading ? "Calculando…" : "Calcular tokens"}</button>
          </div>
        </div>
        {error && <p className="err-text" style={{ marginTop: 12 }}>{error}</p>}
      </Card>

      {dist && (
        <>
          <div className="grid grid-4">
            <Stat label="Chaves amostradas" value={fmt(dist.sampleCount)} />
            <Stat label="Partições distintas" value={fmt(dist.distinctPartitions)} color={hot ? "var(--bad)" : "var(--good)"} />
            <Stat label="Tokens distintos" value={fmt(dist.distinctTokens)} color={hot ? "var(--bad)" : "var(--good)"} />
            <Stat label="Fatias do anel ocupadas" value={`${dist.ringHistogram.filter((b) => b.count > 0).length} / ${dist.ringHistogram.length}`} />
          </div>

          <Card
            title="Distribuição no anel de tokens"
            desc="Histograma das chaves por fatia do anel (0% → 100%). Distribuição uniforme = carga balanceada. Uma única barra cheia = hot partition."
          >
            <div className={`callout ${hot ? "bad" : "good"}`} style={{ marginBottom: 14 }}>
              {hot ? (
                <>
                  <strong>Hot partition detectada.</strong> Todas as {fmt(dist.sampleCount)} chaves colapsam
                  em 1 token → um único nó/shard recebe 100% da carga. Não escala e cria pontos quentes de compaction.
                </>
              ) : (
                <>
                  <strong>Boa distribuição.</strong> As chaves (sensor_id, dia) se espalham por{" "}
                  {fmt(dist.distinctTokens)} tokens ao longo de todo o anel → carga balanceada entre nós/shards.
                </>
              )}
            </div>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={histogram} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="range" unit="%" stroke="var(--text-faint)" fontSize={11} interval={2} />
                <YAxis stroke="var(--text-faint)" fontSize={11} width={54} tickFormatter={(v) => fmt(v)} />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.04)" }}
                  contentStyle={{ background: "var(--bg-elev2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                  formatter={(v: number) => [`${fmt(v)} chaves`, "nesta fatia"]}
                  labelFormatter={(l) => `posição ~${l}% do anel`}
                />
                <Bar dataKey="count" fill={hot ? "var(--bad)" : "var(--cassandra)"} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </Card>

          <Card title="Amostras de tokens" desc="Token Murmur3 de cada chave e o host réplica escolhido pelo driver (token-aware routing). Primeiras 200 amostras.">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Chave de partição</th>
                    <th className="mono">Token (Murmur3)</th>
                    <th>Posição no anel</th>
                    <th>Réplica</th>
                  </tr>
                </thead>
                <tbody>
                  {dist.samples.slice(0, 60).map((s, i) => (
                    <tr key={i}>
                      <td className="mono">{s.partitionKey}</td>
                      <td className="mono">{s.token.toString()}</td>
                      <td>{s.ringPositionPct.toFixed(2)}%</td>
                      <td className="mono">{s.replicaHost ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {dist.samples.length > 60 && <p className="hint" style={{ marginTop: 8 }}>Mostrando 60 de {dist.samples.length} amostras.</p>}
          </Card>
        </>
      )}
    </div>
  );
}
