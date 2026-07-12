# net-cassandra

Demonstração interativa de **Cassandra** e **ScyllaDB** em **.NET 10**, focada em três
pilares de bancos wide-column:

- **Modelagem wide-column / query-first** — tabelas desenhadas a partir das consultas.
- **Cargas write-heavy** — prepared statements, batches por partição, token-aware routing,
  perfis de execução (consistência) e medição de throughput/latência ao vivo.
- **Particionamento** — cálculo real do token Murmur3 de cada chave de partição e sua
  distribuição no anel, incluindo a demonstração de *hot partition*.

O backend (ASP.NET Core 10 + driver DataStax) fala CQL com as duas engines em paralelo;
o front (React + Vite) consome os endpoints e o stream de progresso (SSE) em tempo real.

```
┌────────────┐        HTTP / SSE        ┌──────────────────┐   CQL   ┌───────────────┐
│  React/Vite │ ───────────────────────▶ │  ASP.NET Core 10 │ ──────▶ │ Cassandra 5.0 │ :9042
│  (web/)     │ ◀─────────────────────── │  (src/…​.Api)     │ ──────▶ │ ScyllaDB 6.2  │ :9043
│  :5233      │                          │  :5099           │         └───────────────┘
└────────────┘                          └──────────────────┘
```

## Stack

| Camada    | Tecnologia |
|-----------|------------|
| Backend   | .NET 10 · ASP.NET Core Minimal API · `CassandraCSharpDriver` 3.22 · OpenAPI |
| Frontend  | React 18 · Vite 5 · TypeScript · Recharts |
| Bancos    | Apache Cassandra 5.0 · ScyllaDB 6.2 (ambos falam CQL) |
| Infra     | Docker Compose |

## Estrutura do projeto

```
net-cassandra/
├── docker-compose.yml              # Cassandra + ScyllaDB
├── CassandraDemo.slnx
├── src/CassandraDemo.Api/          # API .NET 10
│   ├── Program.cs                  # endpoints (Minimal API) + CORS + OpenAPI + SSE
│   ├── Cql/
│   │   ├── Schema.cs               # DDL do keyspace/tabelas
│   │   └── Murmur3Token.cs         # partitioner Murmur3 (tokens reais)
│   ├── Models/Contracts.cs         # DTOs
│   └── Services/
│       ├── ClusterProvider.cs      # sessões das 2 engines + prepared statements
│       ├── IngestionService.cs     # benchmark write-heavy (SSE)
│       ├── TelemetryQueryService.cs
│       └── PartitionService.cs     # tokens + distribuição no anel
└── web/                            # front React + Vite
    └── src/
        ├── App.tsx                 # abas + banner de status da API
        ├── api.ts                  # fetch + EventSource (SSE)
        └── components/             # Overview, SchemaView, Benchmark, Partitioning, TimeSeries
```

## Pré-requisitos

- .NET SDK 10
- Node.js 20+ / npm
- Docker + Docker Compose

## 1. Subir as engines

```bash
docker compose up -d
```

Sobem dois containers, ambos compatíveis com CQL:

| Engine        | Imagem              | Porta host | Datacenter    |
|---------------|---------------------|------------|---------------|
| Apache Cassandra | `cassandra:5.0`   | `9042`     | `dc1`         |
| ScyllaDB      | `scylladb/scylla:6.2` | `9043`   | `datacenter1` |

Aguarde ambos ficarem `healthy` (`docker compose ps`). O primeiro boot do Cassandra leva ~1–2 min.

## 2. Rodar a API (.NET 10)

```bash
dotnet run --project src/CassandraDemo.Api
```

- Escuta em `http://localhost:5099`.
- Na primeira requisição, conecta às duas engines, cria o keyspace `iot` e as tabelas
  (idempotente) e prepara os statements.
- OpenAPI em `http://localhost:5099/openapi/v1.json`.

## 3. Rodar o front (React)

```bash
cd web
npm install
npm run dev
```

Abra `http://localhost:5233`. O Vite faz proxy de `/api` para a porta `5099`
(inclui o stream SSE do benchmark).

## Abas da demo

1. **Visão geral** — conectividade e topologia das duas engines + conceitos.
2. **Modelagem / Schema** — o DDL real e a justificativa de cada tabela.
3. **Benchmark de escrita** — dispara uma carga write-heavy e acompanha throughput e
   latência ao vivo (SSE). Compare **Cassandra × ScyllaDB** e **bucketed × hot partition**.
4. **Particionamento** — calcula tokens Murmur3 reais e mostra a distribuição no anel.
5. **Consulta série temporal** — lê uma partição (sensor + dia) e mostra o clustering.

## Modelo de dados (keyspace `iot`)

| Tabela                     | Chave                                   | Propósito |
|----------------------------|-----------------------------------------|-----------|
| `telemetry_by_sensor_day`  | `((sensor_id, day), reading_at DESC)`   | Série temporal write-heavy com *time bucketing* por dia |
| `sensor_latest`            | `(sensor_id)`                           | Último valor por sensor (upsert) |
| `telemetry_hot`            | `((bucket), reading_at, sensor_id)`     | Anti-padrão *hot partition* (bucket constante) para comparação |
| `ingest_counters`          | `((target), day)`                       | Contadores CQL de escrita |

O `day` é um bucket **`text`** (`YYYY-MM-DD`) — padrão idiomático em modelagem time-series
que mantém o token de partição estável e **verificável** via `SELECT token(sensor_id, day)`.

## Sobre o cálculo de token (Murmur3)

`src/CassandraDemo.Api/Cql/Murmur3Token.cs` reimplementa o `Murmur3Partitioner`
(MurmurHash3 x64_128, primeiro long) e a codificação de chave composta do Cassandra
(`[len:2][valor][0x00]` por componente). É byte-a-byte idêntico ao roteamento token-aware
do driver DataStax e ao `SELECT token(...)` do servidor para chaves de texto — por isso os
tokens exibidos na aba de particionamento são os tokens reais.

## Principais endpoints da API

| Método | Rota | Descrição |
|--------|------|-----------|
| `GET`  | `/api/health` | Status/topologia das duas engines |
| `GET`  | `/api/schema` | DDL + justificativa de modelagem |
| `GET`  | `/api/ingest/stream?...` | Benchmark de escrita com progresso via SSE |
| `POST` | `/api/ingest` | Benchmark (resultado final apenas) |
| `GET`  | `/api/telemetry?target=&sensorId=&day=&limit=` | Série temporal de uma partição |
| `GET`  | `/api/telemetry/latest?target=&limit=` | Snapshot do último valor por sensor |
| `GET`  | `/api/partitions?target=&strategy=&sampleCount=` | Tokens Murmur3 e distribuição no anel |

## Solução de problemas

- **Uma aba mostra "não foi possível carregar" ou fica vazia** → a **API .NET não está no ar**.
  Suba com `dotnet run --project src/CassandraDemo.Api`. O front exibe um banner vermelho no topo
  quando não alcança `http://localhost:5099`, e cada aba tem botão de "tentar novamente".
- **`connected: false` na Visão geral** → os containers ainda estão subindo (o Cassandra leva
  ~1–2 min no primeiro boot) ou não subiram. Confira `docker compose ps`.
- **Porta 5099 ou 5233 ocupada** → a API usa `5099` (veja `Properties/launchSettings.json`) e o
  Vite usa `5233` fixo (`web/vite.config.ts`). Ajuste ali se precisar; o proxy do Vite aponta para
  `http://127.0.0.1:5099`.
- **Mudou o tipo de uma coluna no schema** → `CREATE TABLE IF NOT EXISTS` não altera tabela
  existente. Recrie: `docker exec cass-demo-cassandra cqlsh -e "DROP KEYSPACE IF EXISTS iot;"`
  (e o equivalente em `cass-demo-scylla`), depois reinicie a API.

## Parar tudo

```bash
docker compose down          # mantém os volumes
docker compose down -v       # remove também os dados
```
