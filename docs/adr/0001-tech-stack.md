# ADR 0001: 技術スタックとデプロイ方式

- Status: Accepted
- Date: 2026-06-04
- Related Issue: [#1](https://github.com/DiscordBotJP/analytics/issues/1)

## Context

DiscordBotJP/analytics は、Discord サーバー運営者向けに統計、監査ログ、運用ログ、権限/保持期間管理を提供する。

MVP ではメッセージ本文、添付ファイル内容、DM を保存しない。Discord Gateway / Audit Log 由来のメタデータを収集し、Guild ごとの認可境界、保持期間、redaction、access log を前提に Dashboard で表示する。

初期の制約:

- Bot / API / Web / worker の境界を保ちつつ、少人数で開発できる構成にする
- Discord.js、OAuth2、Dashboard API、worker の型を共有できることを優先する
- MVP は PostgreSQL 中心で始め、ClickHouse / TimescaleDB などの分析特化DBは実負荷が見えてから判断する
- Production は Railway を第一候補にし、GitHub から deploy する
- Secret 値は repo / Issue / PR / docs に記録せず、Railway variables または GitHub Actions secrets で注入する

## Decision

MVP の採用構成:

| Area | Decision |
| --- | --- |
| Repository | TypeScript monorepo with pnpm workspaces |
| Bot | TypeScript + discord.js v14 |
| Backend API | Fastify |
| Web Dashboard | Next.js |
| Worker / jobs | TypeScript worker processes |
| Queue | Redis + BullMQ |
| Database | PostgreSQL 16+ |
| ORM / migrations | Drizzle ORM + drizzle-kit |
| Validation | Zod schemas shared across API / workers where practical |
| Auth | Discord OAuth2 login, server-side session cookie |
| Observability | Structured JSON logs, health endpoints, OpenTelemetry-compatible instrumentation hooks |
| Local development | Docker Compose for PostgreSQL / Redis; local env files excluded from git |
| Staging | Railway environment connected to protected staging variables |
| Production | Railway services deployed from GitHub with production variables and manual approval gate once CI exists |

### MVP service boundaries

```text
apps/bot
  Discord Gateway event metadata and Audit Log polling

apps/api
  Dashboard API, Discord OAuth2 auth, guild authorization, internal ingestion API

apps/web
  Next.js dashboard

apps/worker
  event normalization, aggregation, retention purge, dead-letter retry

packages/shared
  event types, zod schemas, authz helpers, redaction helpers

packages/db
  Drizzle schema, migrations, repository helpers
```

MVP data path:

```text
Discord Gateway / REST Audit Log
  -> apps/bot
  -> apps/api /internal/events or BullMQ queue
  -> apps/worker normalization
  -> PostgreSQL raw_events / audit_log_entries / aggregates
  -> apps/api Dashboard read endpoints
  -> apps/web Dashboard
```

### Environment policy

| Environment | Configuration |
| --- | --- |
| Local | `.env.local` / `.env` ignored by git, local Discord test app, Docker Compose PostgreSQL and Redis |
| Staging | Railway staging services, staging Discord application/guild, staging DB/Redis, seeded non-production data |
| Production | Railway production services, production Discord application, production DB/Redis, protected variables, no local fallback |

Required environment classes:

- Discord application credentials: Bot token, OAuth client ID, OAuth client secret, public key
- Internal service auth: ingestion service token and session secret
- Database and queue URLs
- Retention defaults and feature flags
- Observability export endpoint if enabled

Secret values are never documented in plaintext. PRs may document variable names, ownership, and rotation procedures only.

## Consequences

Positive:

- One language covers Bot, API, worker, and web code paths, reducing context switching and schema drift
- discord.js v14 is the strongest fit for TypeScript Discord Gateway and REST usage
- Fastify gives a small, explicit API surface with good validation and plugin ergonomics
- PostgreSQL is enough for MVP analytics while keeping deployment and backup simple
- Redis + BullMQ gives retry, delayed jobs, and dead-letter patterns without introducing a second analytical database
- Railway matches the existing DiscordBotJP production deployment direction

Tradeoffs:

- PostgreSQL-only analytics may need partitioning and careful indexes earlier than an OLAP-first design
- Next.js + Fastify creates two HTTP runtimes instead of a single full-stack framework
- BullMQ adds Redis operational dependency even before traffic is high
- Drizzle requires more explicit query design than Prisma, but keeps SQL behavior visible for retention and aggregate jobs

Required follow-up:

- #2 must finalize data classification and privacy policy implications
- #3 must define the Discord event / Intent / permission matrix
- #22 must define CI/CD, environment separation, secret management, masking, and rotation
- #23 must define backup / restore and retention purge consistency
- #24 must keep security review open until real Discord settings, external secrets, CI, and dependency manifests exist

## Alternatives considered

### Python monorepo with discord.py and FastAPI

Rejected for MVP. Python is strong for data workflows, but the Dashboard, shared web/API schemas, and Discord OAuth UI still need a JavaScript/TypeScript stack. This would split the codebase earlier without a clear MVP benefit.

### Go services with DiscordGo

Rejected for MVP. Go is attractive for low-memory services and explicit concurrency, but Discord library ecosystem fit and Dashboard integration are weaker for the current team. It would also slow early iteration on schemas and UI.

### NestJS instead of Fastify

Deferred. NestJS is viable if the API grows into a larger modular service, but Fastify is enough for the initial Dashboard API and internal ingestion API with less framework surface.

### Prisma instead of Drizzle

Rejected for MVP default. Prisma is productive for CRUD APIs, but analytics tables, partitioning, retention purge, and aggregate jobs benefit from explicit SQL-aware modeling. Prisma can be reconsidered if Dashboard CRUD becomes the dominant workload.

### TimescaleDB as primary storage

Deferred. TimescaleDB may help if time-series retention and aggregation become the main scaling pain. MVP should start with plain PostgreSQL partitioning and indexes, then adopt TimescaleDB only if operational evidence justifies it.

### ClickHouse alongside PostgreSQL

Deferred. ClickHouse is a strong OLAP option for high-volume analytics, but it adds replication, privacy deletion, backup, and operational complexity. It is not part of the MVP until PostgreSQL metrics show it is needed.

### Serverless functions only

Rejected for MVP. Gateway sessions, workers, queue consumers, and retention jobs need long-running processes. Serverless can still be used later for narrow read APIs or scheduled tasks if it fits the deployment platform.
