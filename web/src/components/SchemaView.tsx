import { useEffect, useState } from "react";
import { api } from "../api";
import type { SchemaResponse } from "../types";
import { Card } from "./ui";

// Realce simples de CQL para leitura (sem dependência externa).
function highlightCql(cql: string) {
  const keywords =
    /\b(CREATE|TABLE|KEYSPACE|PRIMARY|KEY|WITH|AND|CLUSTERING|ORDER|BY|DESC|ASC|IF|NOT|EXISTS|SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|LIMIT|USING|TTL)\b/g;
  const types = /\b(text|int|bigint|double|float|timestamp|date|uuid|timeuuid|counter|boolean|blob)\b/g;
  const escaped = cql.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return escaped
    .replace(/(--.*)/g, '<span class="cm">$1</span>')
    .replace(keywords, '<span class="kw">$1</span>')
    .replace(types, '<span class="fn">$1</span>');
}

export function SchemaView() {
  const [schema, setSchema] = useState<SchemaResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    setSchema(null);
    api.schema().then(setSchema).catch((e) => setError(String(e)));
  };

  useEffect(load, []);

  if (error)
    return (
      <Card title="Modelagem / Schema">
        <p className="err-text">Não foi possível carregar o schema: {error}</p>
        <p className="hint" style={{ margin: "8px 0 14px" }}>
          A API .NET está rodando em <code>http://localhost:5099</code>? Rode{" "}
          <code>dotnet run --project src/CassandraDemo.Api</code>.
        </p>
        <button className="btn ghost" onClick={load}>Tentar novamente</button>
      </Card>
    );
  if (!schema) return <Card title="Modelagem / Schema"><p className="muted">Carregando…</p></Card>;

  return (
    <div className="stack">
      <Card
        title={`Keyspace "${schema.keyspace}"`}
        desc="Modelagem query-first: cada tabela nasce de uma consulta que precisamos servir. Abaixo, o DDL real aplicado nas duas engines na inicialização da API."
      >
        <pre className="code" dangerouslySetInnerHTML={{ __html: highlightCql(schema.createKeyspace) }} />
      </Card>

      {schema.tables.map((t) => (
        <Card key={t.name} title={t.name}>
          <pre
            className="code"
            style={{ marginBottom: 12 }}
            dangerouslySetInnerHTML={{ __html: highlightCql(t.cql) }}
          />
          <div className={`callout ${t.name === "telemetry_hot" ? "bad" : "good"}`}>{t.rationale}</div>
        </Card>
      ))}
    </div>
  );
}
