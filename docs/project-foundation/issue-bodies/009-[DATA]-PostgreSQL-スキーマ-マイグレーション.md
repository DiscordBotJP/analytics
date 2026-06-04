# [DATA] PostgreSQL スキーマ・マイグレーション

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
