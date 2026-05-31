# [EPIC] Production release

    ## 目的
    限定運用から本番運用に移行できる品質・監視・復旧手順を整える。

    ## スコープ
    - CI/CD
- 環境分離
- Secret 管理
- 監視/アラート
- バックアップ/復旧
- セキュリティレビュー
- 運用 Runbook

    ## 受け入れ条件
    - [ ] staging と production が分離されている
- [ ] rollback 手順がある
- [ ] DB backup/restore が検証されている
- [ ] セキュリティレビューが完了している

    ## 依存関係
    - [QA] E2E テストとイベントリプレイテスト
- [OBS] メトリクス・構造化ログ・アラート

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: DevOps
- **Type**: Epic
- **Size**: XL
- **Risk**: High

    ## 備考
    - 特になし
