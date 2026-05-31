# 初期 Issue バックログ

この一覧を GitHub Issues に登録し、Project に追加します。

## 001 [M0] Project ボード・Issue テンプレート・ラベル整備

- Milestone: M0: 設計・基盤整備
- Labels: type:task, area:docs, priority:p0
- Priority: P0
- Area: Docs
- Type: Task
- Size: S
- Risk: Low

    ## 目的
    analytics リポジトリを GitHub Projects/Issues で開発管理できる状態にする。

    ## スコープ
    - Project v2 を作成する
- Issue Forms を `.github/ISSUE_TEMPLATE` に追加する
- ラベル、マイルストーン、Project fields を設定する
- 初期 Issue を Project に登録する

    ## 受け入れ条件
    - [ ] Status / Priority / Area / Type / Size / Risk の Project fields が作成されている
- [ ] Issue 作成時にテンプレートを選択できる
- [ ] このバックログの Issue が登録されている
- [ ] M0〜M3 のマイルストーンが設定されている

    ## 依存関係
    - なし

    ## Project fields 推奨値
    - **Status**: Ready
- **Priority**: P0
- **Area**: Docs
- **Type**: Task
- **Size**: S
- **Risk**: Low

    ## 備考
    - 特になし


## 002 [ADR] 技術スタックとデプロイ方式の確定

- Milestone: M0: 設計・基盤整備
- Labels: type:adr, area:backend, area:devops, priority:p0
- Priority: P0
- Area: Backend
- Type: ADR
- Size: M
- Risk: Medium

    ## 目的
    Bot、API、Dashboard、DB、Queue、デプロイ方式を明文化し、以降の Issue の前提を固定する。

    ## スコープ
    - TypeScript monorepo / Python / Go など候補比較
- discord.js / discord.py など Bot ライブラリ比較
- DB は PostgreSQL 単体、TimescaleDB、ClickHouse 併用の比較
- ホスティング方式と Secret 管理方式の比較
- ADR として `docs/adr/0001-tech-stack.md` に記録

    ## 受け入れ条件
    - [ ] 選定理由と不採用理由が ADR に記録されている
- [ ] ローカル開発、staging、production の構成方針が決まっている
- [ ] MVP で採用する最小構成が明示されている

    ## 依存関係
    - なし

    ## Project fields 推奨値
    - **Status**: Ready
- **Priority**: P0
- **Area**: Backend
- **Type**: ADR
- **Size**: M
- **Risk**: Medium

    ## 備考
    推奨初期構成: TypeScript monorepo、discord.js v14、Fastify/NestJS、PostgreSQL、Redis/BullMQ、Next.js。


## 003 [SEC] データ分類・保持期間・プライバシーポリシー確定

- Milestone: M0: 設計・基盤整備
- Labels: type:task, area:security, priority:p0, risk:high, kind:privacy
- Priority: P0
- Area: Security
- Type: Task
- Size: M
- Risk: High

    ## 目的
    収集する Discord データを分類し、保存可否、保持期間、閲覧権限、削除方針を決める。

    ## スコープ
    - データ分類表を作る: guild_id, user_id, channel_id, role_id, message_id, audit_log, message_content など
- 既定でメッセージ本文は保存しない方針にする
- raw events、aggregates、access logs の保持期間を決める
- Guild 退会時・Bot 削除時の削除方針を定義する
- プライバシーポリシー草案を `docs/privacy.md` に置く

    ## 受け入れ条件
    - [ ] データ分類表に保存可否・保持期間・マスキング方針がある
- [ ] Message Content を使う場合の追加審査 Issue が切り出されている
- [ ] 管理画面から保持期間設定を参照できる設計になっている
- [ ] 運用者が説明できるプライバシーポリシー草案がある

    ## 依存関係
    - なし

    ## Project fields 推奨値
    - **Status**: Ready
- **Priority**: P0
- **Area**: Security
- **Type**: Task
- **Size**: M
- **Risk**: High

    ## 備考
    MVP は本文・添付ファイル内容・DM を対象外にする。


## 004 [SPEC] 収集イベント一覧と権限/Intent マトリクス作成

- Milestone: M0: 設計・基盤整備
- Labels: type:task, area:bot, area:security, priority:p0
- Priority: P0
- Area: Bot
- Type: Task
- Size: M
- Risk: High

    ## 目的
    Discord Gateway Events、Audit Log、REST API のどれから何を取得するかを明確化する。

    ## スコープ
    - Guild/Member/Channel/Role/Message/Voice/Audit Log の収集イベント一覧を作る
- 必要な Gateway Intents と Bot 権限を列挙する
- Message Content が必要な機能を MVP から除外するか明示する
- Rate limit と再試行方針を記載する

    ## 受け入れ条件
    - [ ] イベントごとに source、必要権限、保存項目、保持期間、MVP/Beta/将来が記載されている
- [ ] 権限不足時の degrade 方針がある
- [ ] テストイベントの fixtures 方針がある

    ## 依存関係
    - [SEC] データ分類・保持期間・プライバシーポリシー確定

    ## Project fields 推奨値
    - **Status**: Ready
- **Priority**: P0
- **Area**: Bot
- **Type**: Task
- **Size**: M
- **Risk**: High

    ## 備考
    - 特になし


## 005 [EPIC] Discord イベント収集 Bot

- Milestone: M1: MVP
- Labels: type:epic, area:bot, priority:p1
- Priority: P1
- Area: Bot
- Type: Epic
- Size: XL
- Risk: High

    ## 目的
    Discord サーバー運営に必要な統計・ログの元データを安全に収集する Bot を実装する。

    ## スコープ
    - Gateway 接続、再接続、sharding 対応
- イベントメタデータの収集
- Audit Log 取得
- Ingestion API または Queue への投入
- 権限不足・Intent 不足時の通知

    ## 受け入れ条件
    - [ ] MVP 対象イベントが staging guild で収集される
- [ ] イベント投入が冪等で、再送しても重複しない
- [ ] Bot token と秘密情報がログ出力されない
- [ ] 運用者が必要権限を確認できる

    ## 依存関係
    - [SPEC] 収集イベント一覧と権限/Intent マトリクス作成

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Bot
- **Type**: Epic
- **Size**: XL
- **Risk**: High

    ## 備考
    - 特になし


## 006 [BOT] Gateway 接続・再接続・Shard 対応の基盤

- Milestone: M1: MVP
- Labels: type:task, area:bot, priority:p1
- Priority: P1
- Area: Bot
- Type: Task
- Size: L
- Risk: Medium

    ## 目的
    Discord Gateway からイベントを安定して受信する基盤を作る。

    ## スコープ
    - Bot の起動設定、Intents、healthcheck
- reconnect/resume/session invalidation 対応
- shard 数の設定と将来の horizontal scaling 方針
- Gateway rate limit を踏まえた送信制御
- 構造化ログを出力

    ## 受け入れ条件
    - [ ] staging guild で 24h 稼働して disconnect 復帰できる
- [ ] 未処理例外でプロセスが落ちない
- [ ] shard id/guild id/event type を含むログが出る
- [ ] Gateway 接続状態を `/healthz` または metrics で確認できる

    ## 依存関係
    - [ADR] 技術スタックとデプロイ方式の確定
- [SPEC] 収集イベント一覧と権限/Intent マトリクス作成

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Bot
- **Type**: Task
- **Size**: L
- **Risk**: Medium

    ## 備考
    - 特になし


## 007 [BOT] Guild/Member/Channel/Role/Message/Voice イベントのメタデータ収集

- Milestone: M1: MVP
- Labels: type:feature, area:bot, area:data, priority:p1, kind:privacy
- Priority: P1
- Area: Bot
- Type: Feature
- Size: L
- Risk: High

    ## 目的
    統計集計に必要な Discord イベントを本文なしで収集し、正規化する。

    ## スコープ
    - guild create/delete/update
- member join/leave/update のメタデータ
- channel/role create/update/delete
- message create/update/delete のメタデータ: author_id, channel_id, attachments_count, embeds_count, mention_count など
- voice state update から voice session を生成

    ## 受け入れ条件
    - [ ] message content を保存しない
- [ ] 対象イベントが raw_events に保存される
- [ ] message_id/user_id/channel_id/guild_id の型とマスキング方針が実装されている
- [ ] voice join/leave から duration を計算できる
- [ ] イベント fixture で単体テストできる

    ## 依存関係
    - [BOT] Gateway 接続・再接続・Shard 対応の基盤
- [DATA] PostgreSQL スキーマ・マイグレーション

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Bot
- **Type**: Feature
- **Size**: L
- **Risk**: High

    ## 備考
    - 特になし


## 008 [BOT] Audit Log 取込ワーカー

- Milestone: M1: MVP
- Labels: type:feature, area:bot, area:backend, priority:p1
- Priority: P1
- Area: Bot
- Type: Feature
- Size: M
- Risk: Medium

    ## 目的
    モデレーション・管理操作の記録として Discord Audit Log を取り込む。

    ## スコープ
    - guild ごとに audit log を差分取得する
- entry_id による重複排除
- ban/kick/timeout/role/channel 変更など MVP 対象 action_type を保存
- 権限不足時の状態を guild settings に記録
- reason は保存可否をデータ分類方針に合わせる

    ## 受け入れ条件
    - [ ] Audit Log の既取得 cursor を保持する
- [ ] 重複保存されない
- [ ] 権限不足時にダッシュボードで警告できる状態になる
- [ ] rate limit に従って retry/backoff される

    ## 依存関係
    - [SPEC] 収集イベント一覧と権限/Intent マトリクス作成
- [DATA] PostgreSQL スキーマ・マイグレーション

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Bot
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 009 [DATA] PostgreSQL スキーマ・マイグレーション

- Milestone: M1: MVP
- Labels: type:task, area:data, priority:p1
- Priority: P1
- Area: Data
- Type: Task
- Size: L
- Risk: Medium

    ## 目的
    raw events、audit logs、aggregates、settings、auth に必要な DB スキーマを作る。

    ## スコープ
    - guilds/guild_settings
- raw_events partitioned by occurred_at
- audit_log_entries
- message_events / voice_sessions
- daily_guild_metrics / daily_channel_metrics
- oauth_accounts / dashboard_access_logs
- indexes と migration pipeline

    ## 受け入れ条件
    - [ ] ローカル環境で migration up/down が動く
- [ ] 主要クエリに index がある
- [ ] raw_events は時系列削除しやすい構造になっている
- [ ] ERD または schema doc が `docs/data-model.md` にある

    ## 依存関係
    - [ADR] 技術スタックとデプロイ方式の確定
- [SEC] データ分類・保持期間・プライバシーポリシー確定

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Data
- **Type**: Task
- **Size**: L
- **Risk**: Medium

    ## 備考
    - 特になし


## 010 [DATA] イベント正規化・冪等性・重複排除

- Milestone: M1: MVP
- Labels: type:task, area:data, area:backend, priority:p1
- Priority: P1
- Area: Data
- Type: Task
- Size: M
- Risk: Medium

    ## 目的
    Gateway/API 再送や worker retry で重複が発生しても統計が壊れないようにする。

    ## スコープ
    - dedupe_key の仕様を定義
- raw_events unique constraint
- event normalizer layer
- retry-safe な upsert
- invalid event の dead-letter 設計

    ## 受け入れ条件
    - [ ] 同一 fixture を複数回流しても raw/event metrics が重複しない
- [ ] dedupe_key の設計がドキュメント化されている
- [ ] 不正 payload を隔離できる
- [ ] worker retry のテストがある

    ## 依存関係
    - [DATA] PostgreSQL スキーマ・マイグレーション

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Data
- **Type**: Task
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 011 [API] Ingestion API と内部認証

- Milestone: M1: MVP
- Labels: type:feature, area:backend, area:security, priority:p1
- Priority: P1
- Area: Backend
- Type: Feature
- Size: M
- Risk: Medium

    ## 目的
    Bot/worker からイベントを安全に受け取る内部 API または queue interface を実装する。

    ## スコープ
    - POST /internal/events または queue producer/consumer interface
- service token / mTLS / private network のいずれかで内部認証
- payload validation
- rate limit / body size limit
- dead-letter queue

    ## 受け入れ条件
    - [ ] 未認証リクエストが拒否される
- [ ] schema validation エラーが監視可能
- [ ] 正常イベントが raw_events に保存される
- [ ] 大量投入時にバックプレッシャーが働く

    ## 依存関係
    - [DATA] イベント正規化・冪等性・重複排除

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Backend
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 012 [API] 集計 API: メンバー・メッセージ・チャンネル・モデレーション

- Milestone: M1: MVP
- Labels: type:feature, area:backend, area:data, priority:p1
- Priority: P1
- Area: Backend
- Type: Feature
- Size: L
- Risk: Medium

    ## 目的
    Dashboard が表示する MVP 統計の読み取り API を実装する。

    ## スコープ
    - GET /guilds/:id/metrics/overview
- GET /guilds/:id/metrics/members
- GET /guilds/:id/metrics/channels
- GET /guilds/:id/metrics/moderation
- from/to/granularity filters
- cache headers or server-side cache

    ## 受け入れ条件
    - [ ] guild 権限がないユーザーは 403
- [ ] MVP dashboard に必要な指標を返す
- [ ] 日次・時間別集計の最低限の粒度を返せる
- [ ] N+1 クエリがない

    ## 依存関係
    - [DATA] PostgreSQL スキーマ・マイグレーション
- [WEB] Discord OAuth2 ログインと Guild 選択

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Backend
- **Type**: Feature
- **Size**: L
- **Risk**: Medium

    ## 備考
    - 特になし


## 013 [WEB] Discord OAuth2 ログインと Guild 選択

- Milestone: M1: MVP
- Labels: type:feature, area:web, area:security, priority:p1
- Priority: P1
- Area: Web
- Type: Feature
- Size: M
- Risk: Medium

    ## 目的
    運営者が Discord アカウントでログインし、管理可能な Guild を選択できるようにする。

    ## スコープ
    - OAuth2 identify/guilds scopes
- session management
- guild list と bot installed 状態表示
- 権限チェック: owner / administrator / manage_guild など
- ログアウト

    ## 受け入れ条件
    - [ ] ログイン後、自分が管理可能な guild だけ表示される
- [ ] Bot 未導入 guild には導入 CTA を表示する
- [ ] CSRF/session fixation 対策がある
- [ ] 権限不足時は 403 と説明を出す

    ## 依存関係
    - [SEC] データ分類・保持期間・プライバシーポリシー確定

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Web
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 014 [WEB] MVP ダッシュボード

- Milestone: M1: MVP
- Labels: type:feature, area:web, priority:p1
- Priority: P1
- Area: Web
- Type: Feature
- Size: L
- Risk: Medium

    ## 目的
    Discord 運営者がサーバー状況を把握できる基本ダッシュボードを作る。

    ## スコープ
    - Overview cards: total members, joins, leaves, active users, messages, moderation actions
- time-series chart
- channel activity ranking
- member growth chart
- 権限/Intent 不足 warning panel
- 期間フィルタ

    ## 受け入れ条件
    - [ ] MVP 集計 API の値が表示される
- [ ] データなし状態が破綻しない
- [ ] mobile 幅でも最低限閲覧できる
- [ ] 権限不足/データ収集中/エラー状態を区別して表示する

    ## 依存関係
    - [API] 集計 API: メンバー・メッセージ・チャンネル・モデレーション
- [WEB] Discord OAuth2 ログインと Guild 選択

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Web
- **Type**: Feature
- **Size**: L
- **Risk**: Medium

    ## 備考
    - 特になし


## 015 [WEB] ログ検索画面

- Milestone: M1: MVP
- Labels: type:feature, area:web, area:backend, priority:p1
- Priority: P1
- Area: Web
- Type: Feature
- Size: L
- Risk: Medium

    ## 目的
    運営上の確認・監査に使うイベントログ検索 UI と API を作る。

    ## スコープ
    - 期間、event_type、actor、target、channel filters
- Audit Log と raw event の統合表示
- ページネーション
- CSV export は別 Issue で扱う
- 閲覧履歴を dashboard_access_logs に記録

    ## 受け入れ条件
    - [ ] 権限がある guild のログのみ検索できる
- [ ] ページングが安定している
- [ ] message content を表示しない
- [ ] ログ閲覧がアクセスログに残る
- [ ] 検索条件が URL に反映される

    ## 依存関係
    - [API] 集計 API: メンバー・メッセージ・チャンネル・モデレーション
- [SEC] 監査ログ閲覧のアクセスログ

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Web
- **Type**: Feature
- **Size**: L
- **Risk**: Medium

    ## 備考
    - 特になし


## 016 [SEC] RBAC: Discord 権限/ロール連携

- Milestone: M2: Beta
- Labels: type:feature, area:security, area:web, priority:p2
- Priority: P2
- Area: Security
- Type: Feature
- Size: M
- Risk: High

    ## 目的
    Dashboard の閲覧/設定変更/ログ検索権限を Discord 側の権限や設定ロールと連携する。

    ## スコープ
    - Owner/Admin/Manage Guild の既定ポリシー
- 許可ロール ID の追加設定
- read_metrics/read_logs/manage_settings の権限分離
- 権限判定キャッシュと失効
- 権限変更時の反映方針

    ## 受け入れ条件
    - [ ] 権限なしユーザーが metrics/logs/settings にアクセスできない
- [ ] 権限判定がテストされている
- [ ] 設定ロールを UI から確認できる
- [ ] 監査対象操作が記録される

    ## 依存関係
    - [WEB] Discord OAuth2 ログインと Guild 選択

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: Security
- **Type**: Feature
- **Size**: M
- **Risk**: High

    ## 備考
    - 特になし


## 017 [SEC] 監査ログ閲覧のアクセスログ

- Milestone: M2: Beta
- Labels: type:task, area:security, area:data, priority:p2, kind:privacy
- Priority: P2
- Area: Security
- Type: Task
- Size: S
- Risk: Medium

    ## 目的
    誰がどの Guild の統計・ログを閲覧したかを記録し、不正利用の調査に使えるようにする。

    ## スコープ
    - dashboard_access_logs schema
- metrics/logs/settings のアクセス記録
- 個人データを含む検索条件のマスキング
- 閲覧ログの保持期間
- 管理者向け閲覧履歴 API は将来 Issue に分離

    ## 受け入れ条件
    - [ ] logs search 実行が access_logs に記録される
- [ ] 保存する検索条件に過剰な個人情報が含まれない
- [ ] 保持期間削除ジョブの対象になっている

    ## 依存関係
    - [DATA] PostgreSQL スキーマ・マイグレーション

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: Security
- **Type**: Task
- **Size**: S
- **Risk**: Medium

    ## 備考
    - 特になし


## 018 [DATA] 日次集計ジョブと保持期間削除

- Milestone: M2: Beta
- Labels: type:task, area:data, priority:p2, kind:privacy
- Priority: P2
- Area: Data
- Type: Task
- Size: M
- Risk: Medium

    ## 目的
    raw events から日次集計を作成し、保持期間を過ぎたデータを削除する。

    ## スコープ
    - hourly/daily aggregation job
- raw_events retention purge
- aggregates retention policy
- guild 別 retention settings
- 削除ジョブの dry-run とログ

    ## 受け入れ条件
    - [ ] 過去データから日次集計が再生成できる
- [ ] 保持期間切れ raw_events が削除される
- [ ] 削除件数が metrics/log に出る
- [ ] guild ごとの設定を尊重する

    ## 依存関係
    - [DATA] PostgreSQL スキーマ・マイグレーション
- [SEC] データ分類・保持期間・プライバシーポリシー確定

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: Data
- **Type**: Task
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 019 [OBS] メトリクス・構造化ログ・アラート

- Milestone: M2: Beta
- Labels: type:task, area:devops, priority:p2, kind:observability
- Priority: P2
- Area: DevOps
- Type: Task
- Size: M
- Risk: Medium

    ## 目的
    Bot/API/worker/dashboard の稼働状況を監視できるようにする。

    ## スコープ
    - Prometheus/OpenTelemetry などの採用
- Gateway connected shards
- events received/processed/failed
- queue length/dead-letter
- API latency/error rate
- DB slow query
- alert rules

    ## 受け入れ条件
    - [ ] 主要メトリクスが staging で取得できる
- [ ] dead-letter 増加時にアラートできる
- [ ] dashboard/API の p95 latency が見える
- [ ] runbook に障害時対応がある

    ## 依存関係
    - [API] Ingestion API と内部認証
- [BOT] Gateway 接続・再接続・Shard 対応の基盤

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: DevOps
- **Type**: Task
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 020 [QA] E2E テストとイベントリプレイテスト

- Milestone: M2: Beta
- Labels: type:task, area:qa, priority:p2
- Priority: P2
- Area: QA
- Type: Task
- Size: M
- Risk: Medium

    ## 目的
    Gateway event fixture から DB、集計 API、UI 表示までの整合性を検証する。

    ## スコープ
    - fixture event corpus
- event replay CLI
- DB snapshot assertion
- API contract tests
- dashboard smoke tests
- 権限別 E2E

    ## 受け入れ条件
    - [ ] fixture を replay すると期待した metrics が出る
- [ ] 重複 replay しても統計が増えない
- [ ] 権限なしアクセスが拒否される
- [ ] CI で最低限のテストが走る

    ## 依存関係
    - [DATA] イベント正規化・冪等性・重複排除
- [WEB] MVP ダッシュボード

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: QA
- **Type**: Task
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 021 [PERF] 高流量 Guild 向けバッチ化・バックプレッシャー

- Milestone: M2: Beta
- Labels: type:task, area:backend, area:data, priority:p2
- Priority: P2
- Area: Backend
- Type: Task
- Size: L
- Risk: High

    ## 目的
    大規模 Guild でイベント量が増えても取りこぼしや DB 過負荷を起こしにくい構成にする。

    ## スコープ
    - queue buffering
- bulk insert
- per-guild throttling
- backpressure policy
- load test scenario
- DB partitioning/index review

    ## 受け入れ条件
    - [ ] 想定イベント量の load test 結果が記録される
- [ ] bulk insert により DB 書き込み効率が改善する
- [ ] queue 遅延時の degrade 方針がある
- [ ] SLO/SLA ではなく MVP/Beta の運用品質目標が文書化される

    ## 依存関係
    - [API] Ingestion API と内部認証
- [OBS] メトリクス・構造化ログ・アラート

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: Backend
- **Type**: Task
- **Size**: L
- **Risk**: High

    ## 備考
    - 特になし


## 022 [DOCS] 導入手順・運用者向けドキュメント

- Milestone: M2: Beta
- Labels: type:docs, area:docs, priority:p2
- Priority: P2
- Area: Docs
- Type: Task
- Size: M
- Risk: Low

    ## 目的
    Discord サーバー運営者が Bot 導入、権限設定、統計閲覧、データ削除方針を理解できるドキュメントを作る。

    ## スコープ
    - Bot invite 手順
- 必要権限と Intent
- 収集されるデータ/されないデータ
- Dashboard の見方
- トラブルシュート
- プライバシーポリシーへのリンク

    ## 受け入れ条件
    - [ ] README から導入手順に到達できる
- [ ] 権限不足時の対処が書かれている
- [ ] message content を保存しないことが明記されている
- [ ] 管理者向け FAQ がある

    ## 依存関係
    - [SEC] データ分類・保持期間・プライバシーポリシー確定
- [WEB] MVP ダッシュボード

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: Docs
- **Type**: Task
- **Size**: M
- **Risk**: Low

    ## 備考
    - 特になし


## 023 [EPIC] Production release

- Milestone: M3: Production
- Labels: type:epic, area:devops, priority:p1
- Priority: P1
- Area: DevOps
- Type: Epic
- Size: XL
- Risk: High

    ## 目的
    限定運用から本番運用に移行できる品質・監視・復旧手順を整える。

    ## スコープ
    - CI/CD
- 環境分離
- Secret 管理
- 監視/アラート
- バックアップ/復旧
- セキュリティレビュー
- 運用 Runbook

    ## 受け入れ条件
    - [ ] staging と production が分離されている
- [ ] rollback 手順がある
- [ ] DB backup/restore が検証されている
- [ ] セキュリティレビューが完了している

    ## 依存関係
    - [QA] E2E テストとイベントリプレイテスト
- [OBS] メトリクス・構造化ログ・アラート

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: DevOps
- **Type**: Epic
- **Size**: XL
- **Risk**: High

    ## 備考
    - 特になし


## 024 [DEVOPS] CI/CD・環境分離・Secret 管理

- Milestone: M3: Production
- Labels: type:task, area:devops, area:security, priority:p1
- Priority: P1
- Area: DevOps
- Type: Task
- Size: L
- Risk: High

    ## 目的
    安全に継続デプロイできる pipeline と環境分離を整備する。

    ## スコープ
    - CI: lint/test/build
- CD: staging deploy / production approval
- migration 実行方針
- Secret manager
- 環境変数 schema
- 依存関係脆弱性チェック

    ## 受け入れ条件
    - [ ] main merge で staging に自動デプロイされる
- [ ] production deploy は承認制
- [ ] Bot token/API secret が GitHub Actions log に出ない
- [ ] migration 失敗時の rollback 方針がある

    ## 依存関係
    - [ADR] 技術スタックとデプロイ方式の確定

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: DevOps
- **Type**: Task
- **Size**: L
- **Risk**: High

    ## 備考
    - 特になし


## 025 [DEVOPS] バックアップ/復旧設計

- Milestone: M3: Production
- Labels: type:task, area:devops, area:data, priority:p1
- Priority: P1
- Area: DevOps
- Type: Task
- Size: M
- Risk: High

    ## 目的
    DB 障害や誤削除から復旧できる最低限の運用手順を作る。

    ## スコープ
    - PostgreSQL backup schedule
- point-in-time recovery 可否
- restore rehearsal
- retention purge との整合性
- RPO/RTO 目標
- バックアップ暗号化

    ## 受け入れ条件
    - [ ] restore rehearsal の記録がある
- [ ] RPO/RTO 目標が文書化されている
- [ ] バックアップに不要な長期個人データが残り続けない
- [ ] 障害時 Runbook がある

    ## 依存関係
    - [DATA] 日次集計ジョブと保持期間削除

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: DevOps
- **Type**: Task
- **Size**: M
- **Risk**: High

    ## 備考
    - 特になし


## 026 [SEC] セキュリティレビューと権限最小化

- Milestone: M3: Production
- Labels: type:task, area:security, priority:p0, risk:high
- Priority: P0
- Area: Security
- Type: Task
- Size: L
- Risk: High

    ## 目的
    本番公開前に権限、データ、認証、Secret、ログの安全性を確認する。

    ## スコープ
    - Bot permissions review
- OAuth scopes review
- Dashboard auth/authz review
- Secret exposure review
- message content 非保存の確認
- access log/retention 確認
- dependency vulnerability check

    ## 受け入れ条件
    - [ ] レビュー結果が Issue または docs/security-review.md に記録されている
- [ ] P0/P1 指摘が解消されている
- [ ] 不要な Bot 権限が外されている
- [ ] 公開ドキュメントと実装が一致している

    ## 依存関係
    - [SEC] RBAC: Discord 権限/ロール連携
- [DEVOPS] CI/CD・環境分離・Secret 管理

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P0
- **Area**: Security
- **Type**: Task
- **Size**: L
- **Risk**: High

    ## 備考
    - 特になし


## 027 [FEATURE] Invite/流入経路分析

- Milestone: M3: Production
- Labels: type:feature, area:bot, area:web, priority:p3
- Priority: P3
- Area: Bot
- Type: Feature
- Size: M
- Risk: Medium

    ## 目的
    招待リンクごとの join 数や流入傾向を可視化する。

    ## スコープ
    - invite snapshot の取得
- member join と invite uses 差分の紐付け
- 権限不足時の degrade
- dashboard chart
- プライバシー説明の更新

    ## 受け入れ条件
    - [ ] 招待リンク別 join 数が表示される
- [ ] 正確に判定できない場合は ambiguous として扱う
- [ ] 必要権限がドキュメント化されている

    ## 依存関係
    - [BOT] Guild/Member/Channel/Role/Message/Voice イベントのメタデータ収集
- [WEB] MVP ダッシュボード

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P3
- **Area**: Bot
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 028 [FEATURE] CSV/JSON エクスポート

- Milestone: M3: Production
- Labels: type:feature, area:backend, area:web, priority:p3, kind:privacy
- Priority: P3
- Area: Backend
- Type: Feature
- Size: M
- Risk: Medium

    ## 目的
    運営レポート作成用に統計と検索結果を CSV/JSON でエクスポートできるようにする。

    ## スコープ
    - metrics export
- logs export
- 権限チェック
- row limit / async export
- export audit log
- 個人データを含む列の制御

    ## 受け入れ条件
    - [ ] 権限のない guild/export は拒否される
- [ ] export 実行がアクセスログに残る
- [ ] 大量 export は制限される
- [ ] 個人データを含む列が明示されている

    ## 依存関係
    - [WEB] ログ検索画面
- [SEC] RBAC: Discord 権限/ロール連携

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P3
- **Area**: Backend
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし


## 029 [FEATURE] Webhook/通知ルール

- Milestone: M3: Production
- Labels: type:feature, area:backend, area:web, priority:p3
- Priority: P3
- Area: Backend
- Type: Feature
- Size: M
- Risk: Medium

    ## 目的
    異常な join/leave 増加、モデレーション急増、Bot 権限不足などを Discord チャンネルへ通知する。

    ## スコープ
    - rule settings
- threshold evaluation job
- Discord webhook send
- cooldown/dedup
- notification history
- test notification

    ## 受け入れ条件
    - [ ] 閾値超過時に指定 channel/webhook へ通知される
- [ ] 通知スパムを防ぐ cooldown がある
- [ ] 権限不足通知を出せる
- [ ] 通知履歴を確認できる

    ## 依存関係
    - [OBS] メトリクス・構造化ログ・アラート
- [WEB] MVP ダッシュボード

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P3
- **Area**: Backend
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし

