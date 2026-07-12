import { useEffect, useState } from "react";
import { api } from "./api";
import { Overview } from "./components/Overview";
import { SchemaView } from "./components/SchemaView";
import { Benchmark } from "./components/Benchmark";
import { Partitioning } from "./components/Partitioning";
import { TimeSeries } from "./components/TimeSeries";

type TabId = "overview" | "schema" | "benchmark" | "partitioning" | "timeseries";

const TABS: { id: TabId; label: string }[] = [
  { id: "overview", label: "Visão geral" },
  { id: "schema", label: "Modelagem / Schema" },
  { id: "benchmark", label: "Benchmark de escrita" },
  { id: "partitioning", label: "Particionamento" },
  { id: "timeseries", label: "Consulta série temporal" },
];

function ApiStatusBanner() {
  const [online, setOnline] = useState<boolean | null>(null);

  const check = () => {
    setOnline(null);
    api.health().then(() => setOnline(true)).catch(() => setOnline(false));
  };

  useEffect(() => {
    check();
    const id = setInterval(check, 15000); // revalida periodicamente
    return () => clearInterval(id);
  }, []);

  if (online !== false) return null; // só aparece quando a API está inacessível

  return (
    <div className="api-banner">
      <span>
        ⚠ <strong>API .NET offline</strong> em <code>http://localhost:5099</code>. As abas não vão carregar
        dados até a API subir — rode <code>dotnet run --project src/CassandraDemo.Api</code>.
      </span>
      <button className="btn ghost" onClick={check}>Verificar de novo</button>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<TabId>("overview");

  return (
    <div className="app">
      <header className="header">
        <h1>Cassandra × ScyllaDB em .NET 10</h1>
        <p className="sub">
          Demonstração interativa de modelagem <strong>wide-column</strong>,
          cargas <strong>write-heavy</strong> e <strong>particionamento</strong>.
          O backend (ASP.NET Core 10 + driver DataStax) conecta às duas engines em paralelo;
          este front consome os endpoints e o stream de progresso (SSE) em tempo real.
        </p>
        <div className="badges">
          <span className="badge">.NET 10 Minimal API</span>
          <span className="badge">CassandraCSharpDriver 3.22</span>
          <span className="badge">Apache Cassandra 5.0</span>
          <span className="badge">ScyllaDB 6.2</span>
          <span className="badge">React + Vite</span>
        </div>
      </header>

      <ApiStatusBanner />

      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${tab === t.id ? "active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === "overview" && <Overview />}
      {tab === "schema" && <SchemaView />}
      {tab === "benchmark" && <Benchmark />}
      {tab === "partitioning" && <Partitioning />}
      {tab === "timeseries" && <TimeSeries />}
    </div>
  );
}
