# [FEATURE] CSV/JSON エクスポート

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
