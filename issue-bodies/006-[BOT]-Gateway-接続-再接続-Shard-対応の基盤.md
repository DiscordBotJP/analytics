# [BOT] Gateway 接続・再接続・Shard 対応の基盤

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
