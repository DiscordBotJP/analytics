# [WEB] MVP ダッシュボード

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
