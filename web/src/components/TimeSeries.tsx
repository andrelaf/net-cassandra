import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import type { DbTarget, TelemetryResponse } from "../types";
import { Card, Field, Segmented, Stat, fmt } from "./ui";

export function TimeSeries() {
  const [target, setTarget] = useState<DbTarget>("cassandra");
  const [sensorId, setSensorId] = useState("sensor-00000");
  const [day, setDay] = useState("2026-07-10");
  const [limit, setLimit] = useState(100);
  const [data, setData] = useState<TelemetryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    setLoading(true);
    setError(null);
    api.telemetry(target, sensorId, day, limit)
      .then(setData)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  };

  // O clustering devolve mais recente primeiro; para o gráfico invertemos p/ ordem cronológica.
  const chart = data?.rows
    .slice()
    .reverse()
    .map((r) => ({
      time: new Date(r.readingAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      temperatura: Number(r.temperature.toFixed(2)),
      umidade: Number(r.humidity.toFixed(2)),
    }));

  return (
    <div className="stack">
      <Card
        title="Consulta de série temporal"
        desc="Lê uma única partição ((sensor_id, day)). A engine devolve as linhas já ordenadas pelo clustering key (reading_at DESC) — sem sort em memória. Rode o benchmark antes, no modo bucketed, para popular os dados."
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
          <Field label="sensor_id">
            <input value={sensorId} onChange={(e) => setSensorId(e.target.value)} />
          </Field>
          <Field label="day">
            <input value={day} onChange={(e) => setDay(e.target.value)} placeholder="AAAA-MM-DD" />
          </Field>
          <Field label="limit">
            <input type="number" value={limit} min={1} max={5000} onChange={(e) => setLimit(Number(e.target.value))} />
          </Field>
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn" onClick={run} disabled={loading}>{loading ? "Consultando…" : "Consultar partição"}</button>
          <span className="hint">CQL: SELECT … FROM telemetry_by_sensor_day WHERE sensor_id = ? AND day = ? LIMIT ?</span>
        </div>
        {error && <p className="err-text" style={{ marginTop: 12 }}>{error}</p>}
      </Card>

      {data && (
        <>
          <div className="grid grid-3">
            <Stat label="Linhas na partição" value={fmt(data.count)} />
            <Stat label="Sensor" value={data.sensorId} />
            <Stat label="Dia (bucket)" value={data.day} />
          </div>

          {chart && chart.length > 0 && (
            <Card title="Leituras ao longo do dia" desc="Temperatura e umidade da partição consultada (ordem cronológica).">
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={chart} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="time" stroke="var(--text-faint)" fontSize={11} minTickGap={40} />
                  <YAxis stroke="var(--text-faint)" fontSize={11} width={44} />
                  <Tooltip
                    contentStyle={{ background: "var(--bg-elev2)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                  />
                  <Line type="monotone" dataKey="temperatura" stroke="var(--scylla)" strokeWidth={2} dot={false} isAnimationActive={false} />
                  <Line type="monotone" dataKey="umidade" stroke="var(--accent-2)" strokeWidth={2} dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </Card>
          )}

          <Card title="Linhas (clustering: reading_at DESC)">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>reading_at</th>
                    <th>temp (°C)</th>
                    <th>umid (%)</th>
                    <th>pressão (hPa)</th>
                    <th>bateria (%)</th>
                    <th>região</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.slice(0, 100).map((r, i) => (
                    <tr key={i}>
                      <td className="mono">{new Date(r.readingAt).toLocaleString("pt-BR")}</td>
                      <td>{r.temperature.toFixed(2)}</td>
                      <td>{r.humidity.toFixed(2)}</td>
                      <td>{r.pressure.toFixed(1)}</td>
                      <td>{r.battery.toFixed(1)}</td>
                      <td>{r.region}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.count === 0 && <p className="hint" style={{ marginTop: 10 }}>Partição vazia. Rode o benchmark (modo bucketed) para gerar dados deste sensor/dia.</p>}
          </Card>
        </>
      )}
    </div>
  );
}
