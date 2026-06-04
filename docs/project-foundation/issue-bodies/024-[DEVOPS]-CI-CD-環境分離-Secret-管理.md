# [DEVOPS] CI/CD・環境分離・Secret 管理

    ## 目的
    安全に継続デプロイできる pipeline と環境分離を整備する。

    ## スコープ
    - CI: lint/test/build
- CD: staging deploy / production approval
- migration 実行方針
- Secret manager
- 環境変数 schema
- 依存関係脆弱性チェック

    ## 受け入れ条件
    - [ ] main merge で staging に自動デプロイされる
- [ ] production deploy は承認制
- [ ] Bot token/API secret が GitHub Actions log に出ない
- [ ] migration 失敗時の rollback 方針がある

    ## 依存関係
    - [ADR] 技術スタックとデプロイ方式の確定

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: DevOps
- **Type**: Task
- **Size**: L
- **Risk**: High

    ## 備考
    - 特になし
