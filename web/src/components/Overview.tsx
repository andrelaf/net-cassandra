import { useEffect, useState } from "react";
import { api } from "../api";
import type { ClusterHealth, HealthResponse } from "../types";
import { Badge, Card } from "./ui";

function ClusterCard({ h, accent }: { h: ClusterHealth; accent: string }) {
  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 12 }}>
        <span style={{ width: 10, height: 10, borderRadius: 3, background: accent }} />
        <h3 style={{ margin: 0 }}>{h.target}</h3>
        <div className="spacer" />
        <Badge ok={h.connected}>{h.connected ? "conectado" : "offline"}</Badge>
      </div>
      {h.connected ? (
        <table>
          <tbody>
            <tr><td className="muted">Cluster</td><td>{h.clusterName ?? "—"}</td></tr>
            <tr><td className="muted">Versão CQL</td><td>{h.cassandraVersion ?? "—"}</td></tr>
            <tr><td className="muted">Partitioner</td><td className="mono">{h.partitioner?.split(".").pop() ?? "—"}</td></tr>
            <tr><td className="muted">Hosts</td><td>{h.hosts.map((x) => `${x.address} (${x.datacenter}/${x.rack})`).join(", ") || "—"}</td></tr>
          </tbody>
        </table>
      ) : (
        <p className="err-text">{h.error ?? "Sem conexão. Suba os containers com docker compose up -d."}</p>
      )}
    </div>
  );
}

const CHARACTERISTICS: { icon: string; title: string; text: string }[] = [
  {
    icon: "🕸️",
    title: "Distribuído e masterless",
    text: "Todos os nós são iguais (peer-to-peer, protocolo gossip). Não há líder nem ponto único de falha — qualquer nó atende qualquer requisição.",
  },
  {
    icon: "📈",
    title: "Escala horizontal linear",
    text: "Dobrar a capacidade é adicionar nós. O particionamento por token (consistent hashing) redistribui os dados automaticamente, sem sharding manual.",
  },
  {
    icon: "🟢",
    title: "Alta disponibilidade (AP)",
    text: "Replicação com replication factor e suporte multi-datacenter nativo: continua servindo mesmo com nós — ou datacenters inteiros — fora do ar.",
  },
  {
    icon: "🎚️",
    title: "Consistência ajustável",
    text: "Por operação você escolhe o nível (ONE, QUORUM, ALL…), trocando latência por consistência conforme a necessidade de cada consulta.",
  },
  {
    icon: "🧱",
    title: "Modelo wide-column / query-first",
    text: "Partições com colunas dinâmicas; você modela a partir das consultas, não das entidades. Sem JOIN e sem transação entre partições.",
  },
  {
    icon: "⚡",
    title: "Escrita barata (LSM-tree)",
    text: "Commit log + memtable + SSTable tornam a escrita sequencial em disco, entregando throughput altíssimo — ideal para cargas write-heavy.",
  },
];

const USE_CASES: { icon: string; title: string; text: string }[] = [
  { icon: "📡", title: "IoT & telemetria", text: "Milhões de sensores/dispositivos gravando leituras continuamente (é o cenário desta demo)." },
  { icon: "📊", title: "Séries temporais & métricas", text: "Observabilidade, monitoramento e métricas com escrita constante e leitura por janela de tempo." },
  { icon: "🧾", title: "Logs & eventos", text: "Ingestão massiva de eventos, cliques, auditoria e trilhas de atividade em escala." },
  { icon: "💬", title: "Mensageria & feeds", text: "Timelines, mensagens e notificações. O Discord guarda trilhões de mensagens em Cassandra/ScyllaDB." },
  { icon: "🛒", title: "Catálogo & personalização", text: "Catálogos de produto, carrinho, histórico e recomendação com leitura por chave de baixa latência." },
  { icon: "🛡️", title: "Fraude & rastreamento", text: "Históricos de alto volume para detecção de fraude, rastreio e perfis de comportamento." },
];

const COMPARISON: { aspect: string; cassandra: string; scylla: string }[] = [
  { aspect: "Linguagem / runtime", cassandra: "Java (JVM)", scylla: "C++ nativo (sem garbage collector)" },
  { aspect: "Arquitetura de execução", cassandra: "Thread-pool sobre a JVM", scylla: "Shard-per-core (Seastar): 1 shard por núcleo, shared-nothing" },
  { aspect: "Latência de cauda (p99)", cassandra: "Boa, mas sujeita a pausas de GC", scylla: "Mais baixa e previsível (sem GC)" },
  { aspect: "Throughput por nó", cassandra: "Referência do mercado", scylla: "Tipicamente 2–10× maior → menos nós" },
  { aspect: "Compatibilidade", cassandra: "CQL / protocolo nativo", scylla: "Drop-in: mesmo CQL, protocolo e drivers" },
  { aspect: "Operação / tuning", cassandra: "Mais knobs; tuning de JVM e GC", scylla: "Auto-tuning; menos nós para manter" },
  { aspect: "Ecossistema / maturidade", cassandra: "Maior e mais antigo (2008)", scylla: "Mais novo (2015), crescendo rápido" },
];

export function Overview() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    setError(null);
    api.health().then(setHealth).catch((e) => setError(String(e))).finally(() => setLoading(false));
  };

  useEffect(load, []);

  return (
    <div className="stack">
      {/* -------------------- O que é este tipo de banco -------------------- */}
      <Card
        title="O que é Cassandra / ScyllaDB?"
        desc="São bancos de dados NoSQL distribuídos do tipo wide-column (família de colunas). Nasceram para um problema que o banco relacional resolve mal: guardar volumes enormes de dados, com escrita intensa, espalhados por muitas máquinas, sem ponto único de falha e sem parar."
      >
        <div className="grid grid-3">
          {CHARACTERISTICS.map((c) => (
            <div key={c.title} className="feature">
              <div className="feature-icon">{c.icon}</div>
              <div>
                <div className="feature-title">{c.title}</div>
                <div className="feature-text">{c.text}</div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* -------------------- Casos de uso -------------------- */}
      <Card
        title="Para que serve — casos de uso"
        desc="Brilha quando a prioridade é escrita intensa, escala horizontal e disponibilidade contínua, com acesso por chave conhecida. Adotado por Netflix, Apple, Instagram, Uber e Discord."
      >
        <div className="grid grid-3">
          {USE_CASES.map((u) => (
            <div key={u.title} className="feature">
              <div className="feature-icon">{u.icon}</div>
              <div>
                <div className="feature-title">{u.title}</div>
                <div className="feature-text">{u.text}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="callout bad" style={{ marginTop: 16 }}>
          <strong>Quando evitar:</strong> transações ACID entre várias linhas, JOINs, relatórios ad-hoc,
          agregações relacionais pesadas ou dados fortemente normalizados. Nesses casos um banco relacional
          (ex.: PostgreSQL) costuma ser a escolha certa.
        </div>
      </Card>

      {/* -------------------- Cassandra vs ScyllaDB -------------------- */}
      <Card
        title="Cassandra × ScyllaDB — qual a diferença?"
        desc="ScyllaDB é uma reimplementação do Cassandra em C++, compatível a nível de CQL e protocolo. Mesmo modelo de dados e particionamento (Murmur3), com foco em desempenho por nó e latência previsível."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Aspecto</th>
                <th><span style={{ color: "var(--cassandra)" }}>●</span> Apache Cassandra</th>
                <th><span style={{ color: "var(--scylla)" }}>●</span> ScyllaDB</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON.map((r) => (
                <tr key={r.aspect}>
                  <td className="muted">{r.aspect}</td>
                  <td style={{ whiteSpace: "normal" }}>{r.cassandra}</td>
                  <td style={{ whiteSpace: "normal" }}>{r.scylla}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="callout good" style={{ marginTop: 16 }}>
          <strong>Em resumo:</strong> Cassandra tem o ecossistema mais maduro e a maior adoção;
          ScyllaDB entrega mais throughput por nó e latências de cauda menores (sem GC).
          Como falam o <strong>mesmo CQL</strong>, esta demo usa o <strong>mesmo driver .NET</strong> para os dois —
          troque a engine em qualquer aba e compare o comportamento você mesmo.
        </div>
      </Card>

      {/* -------------------- Conectividade -------------------- */}
      <Card
        title="Conectividade das engines"
        desc="O mesmo driver CQL fala com as duas. Ambas usam o Murmur3Partitioner — por isso a demo de particionamento vale para as duas."
        right={<button className="btn ghost" onClick={load} disabled={loading}>{loading ? "..." : "Atualizar"}</button>}
      >
        {error && <p className="err-text">Erro ao consultar /api/health: {error}. A API está rodando na porta 5099?</p>}
        <div className="grid grid-2">
          {health && <ClusterCard h={health.cassandra} accent="var(--cassandra)" />}
          {health && <ClusterCard h={health.scylla} accent="var(--scylla)" />}
        </div>
      </Card>

      {/* -------------------- Os 3 pilares desta demo -------------------- */}
      <div className="section-title">Os 3 pilares explorados nesta demo</div>
      <div className="grid grid-3">
        <Card title="Wide-column / query-first">
          <p className="card-desc" style={{ margin: 0 }}>
            Não se modela por entidade e sim por consulta. Cada tabela é desenhada para
            servir um padrão de acesso, aceitando desnormalização e escrita redundante.
            Sem JOINs, sem transações multi-partição.
          </p>
        </Card>
        <Card title="Write-heavy">
          <p className="card-desc" style={{ margin: 0 }}>
            A arquitetura LSM-tree (commit log + memtable + SSTable) torna a escrita
            sequencial e barata. Prepared statements, batches por partição e token-aware
            routing extraem o máximo de throughput.
          </p>
        </Card>
        <Card title="Particionamento">
          <p className="card-desc" style={{ margin: 0 }}>
            A chave de partição vira um token Murmur3 no anel [-2⁶³, 2⁶³). Chaves bem
            distribuídas espalham a carga; uma chave constante gera uma "hot partition".
            Bucketing temporal controla o tamanho das partições.
          </p>
        </Card>
      </div>

      <Card title="Como explorar" desc="Cada aba isola um conceito, com chamadas reais às duas engines.">
        <div className="callout">
          <strong>1. Modelagem / Schema</strong> — veja o DDL e a justificativa de cada tabela.<br />
          <strong>2. Benchmark de escrita</strong> — dispare uma carga write-heavy e acompanhe throughput e latência ao vivo (SSE). Compare Cassandra × ScyllaDB e bucketed × hot partition.<br />
          <strong>3. Particionamento</strong> — calcule tokens Murmur3 reais e veja a distribuição no anel.<br />
          <strong>4. Consulta série temporal</strong> — leia uma partição (sensor + dia) e veja o clustering em ação.
        </div>
      </Card>
    </div>
  );
}
