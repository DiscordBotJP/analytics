# [API] 集計 API: メンバー・メッセージ・チャンネル・モデレーション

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
