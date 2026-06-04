# [SEC] RBAC: Discord 権限/ロール連携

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
