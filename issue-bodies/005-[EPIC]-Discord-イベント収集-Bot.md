# [EPIC] Discord イベント収集 Bot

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
