# [SPEC] 収集イベント一覧と権限/Intent マトリクス作成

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
