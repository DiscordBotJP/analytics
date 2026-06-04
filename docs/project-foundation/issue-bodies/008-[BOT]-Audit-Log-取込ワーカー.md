# [BOT] Audit Log 取込ワーカー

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
