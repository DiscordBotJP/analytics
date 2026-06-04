# GitHub Project 設定案

## Project 名

`analytics - Discord 運営統計/ログ管理システム`

## 目的

Discord サーバー運営に必要な統計、監査ログ、運用ログ、権限/保持期間管理を、GitHub Issues と Project で段階的に設計・実装する。

## Project fields

| Field | Options |
|---|---|
| Status | Backlog, Ready, In progress, In review, Blocked, Done |
| Priority | P0, P1, P2, P3 |
| Area | Bot, Backend, Data, Web, Security, DevOps, QA, Docs |
| Type | Epic, Feature, Task, Bug, Spike, ADR |
| Size | XS, S, M, L, XL |
| Risk | Low, Medium, High |

追加推奨フィールド:

| Field | Type | 用途 |
|---|---|---|
| Target date | Date | 着手/完了目安 |
| Depends on | Text | 依存 Issue 番号 |
| Owner | Text | 担当領域責任者 |
| Design link | Text | ADR、仕様、Figma、API doc など |

## Views

| View | Layout | Filter / Group |
|---|---|---|
| Board | Board | Group by `Status` |
| MVP Scope | Table | `Milestone = M1: MVP`, sort by `Priority` |
| Roadmap | Roadmap | Group by `Milestone`, use `Target date` |
| Security & Privacy | Table | `Area = Security` or label `kind:privacy` |
| Bot/Data Pipeline | Table | `Area in Bot, Data, Backend` |
| Blockers | Table | `Status = Blocked` or `Priority = P0` |
| Done Archive | Table | `Status = Done` |

## Labels

| Label | Description | Color |
|---|---|---|
| `type:epic` | 大きな機能単位・横断テーマ | `#5319e7` |
| `type:feature` | ユーザー価値を持つ機能 | `#0e8a16` |
| `type:task` | 実装・設定・調査タスク | `#1d76db` |
| `type:bug` | 不具合 | `#d73a4a` |
| `type:docs` | ドキュメント | `#0075ca` |
| `type:adr` | Architecture Decision Record | `#c5def5` |
| `area:bot` | Discord Bot / Gateway / Audit Log | `#bfdadc` |
| `area:backend` | API / worker / auth | `#bfdadc` |
| `area:data` | DB schema / aggregation / retention | `#bfdadc` |
| `area:web` | Dashboard frontend | `#bfdadc` |
| `area:security` | Security / privacy / authz | `#ee0701` |
| `area:devops` | CI/CD / infra / observability | `#fbca04` |
| `area:qa` | Testing / quality | `#fbca04` |
| `priority:p0` | ブロッカー。これがないと進行不可 | `#b60205` |
| `priority:p1` | MVP 必須 | `#d93f0b` |
| `priority:p2` | Beta までに必要 | `#fbca04` |
| `priority:p3` | Production 後でもよい | `#cfd3d7` |
| `risk:high` | 仕様・規約・負荷・セキュリティ上の不確実性が高い | `#b60205` |
| `kind:privacy` | 個人データ・保持期間・同意に関係 | `#ee0701` |
| `kind:observability` | 監視・ログ・メトリクス | `#7057ff` |
| `kind:good-first-issue` | 初回貢献向け | `#7057ff` |

## Milestones

| Milestone | Description |
|---|---|
| M0: 設計・基盤整備 | Project/Issue 運用、仕様確定、技術選定、データ分類を完了する。 |
| M1: MVP | メタデータ収集、基本集計、ログ検索、管理者ダッシュボードを動かす。 |
| M2: Beta | RBAC、保持期間削除、監査、負荷対策、E2E テストを加えて限定運用可能にする。 |
| M3: Production | CI/CD、監視、バックアップ、運用ドキュメント、セキュリティレビューを完了する。 |

## 運用ルール

1. 仕様が変わる Issue は、本文の「受け入れ条件」を更新してから実装する。
2. Message Content、個人データ、保持期間、権限を変える Issue は `kind:privacy` を付ける。
3. 本番前に `priority:p0` と `risk:high` の未完了 Issue をゼロにする。
4. PR は原則として Issue に紐付ける。
5. `Done` にする条件は、実装、テスト、ドキュメント、必要な監視が揃っていること。
