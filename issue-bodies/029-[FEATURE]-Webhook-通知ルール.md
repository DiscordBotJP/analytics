# [FEATURE] Webhook/通知ルール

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
