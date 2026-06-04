# アーキテクチャ設計

## 推奨初期構成

```text
Discord Gateway / REST Audit Log
        |
        v
Discord Bot Service
        |
        v
Queue or Ingestion API  ---> Dead Letter Queue
        |
        v
Ingestion Worker / Normalizer
        |
        v
PostgreSQL
  - raw_events
  - audit_log_entries
  - message_events
  - voice_sessions
  - aggregates
        |
        +--> Aggregation Worker
        |
        v
Backend API  <--- Discord OAuth2 Auth
        |
        v
Web Dashboard
```

## コンポーネント

### Bot Service

- Discord Gateway に接続する。
- MVP ではメッセージ本文を保存しない。
- 受信イベントを正規化し、Queue または Ingestion API に投入する。
- Audit Log は差分取得 worker として分離してよい。

### Ingestion Worker

- schema validation
- dedupe_key 生成
- redaction / masking
- PostgreSQL への bulk insert
- dead-letter への退避

### Aggregation Worker

- raw_events から hourly/daily aggregates を生成する。
- 再集計可能な idempotent job とする。
- retention purge を実行する。

### Backend API

- Dashboard 用 read API。
- Discord OAuth2 セッションと guild authorization を扱う。
- ログ検索、集計、設定参照を提供する。

### Web Dashboard

- Overview
- Member growth
- Channel activity
- Moderation activity
- Logs search
- Bot permissions / intents warning

## 技術選定の初期案

| 領域 | 候補 |
|---|---|
| Monorepo | pnpm workspaces / Turborepo |
| Bot | TypeScript + discord.js v14 |
| API | Fastify or NestJS |
| Web | Next.js |
| DB | PostgreSQL 16+ |
| Queue | Redis + BullMQ / Cloud queue |
| ORM | Prisma or Drizzle |
| Observability | OpenTelemetry + Prometheus compatible metrics |

M0 の ADR Issue で最終確定する。

## Rate limit / retry 方針

- Discord REST API は route/global rate limit に従う。
- Audit Log polling は guild ごとの cursor と backoff を持つ。
- Gateway send operation は必要最小限にする。
- Ingestion は at-least-once 前提で、DB 側で冪等性を担保する。
