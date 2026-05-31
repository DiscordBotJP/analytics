# [DEVOPS] バックアップ/復旧設計

    ## 目的
    DB 障害や誤削除から復旧できる最低限の運用手順を作る。

    ## スコープ
    - PostgreSQL backup schedule
- point-in-time recovery 可否
- restore rehearsal
- retention purge との整合性
- RPO/RTO 目標
- バックアップ暗号化

    ## 受け入れ条件
    - [ ] restore rehearsal の記録がある
- [ ] RPO/RTO 目標が文書化されている
- [ ] バックアップに不要な長期個人データが残り続けない
- [ ] 障害時 Runbook がある

    ## 依存関係
    - [DATA] 日次集計ジョブと保持期間削除

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: DevOps
- **Type**: Task
- **Size**: M
- **Risk**: High

    ## 備考
    - 特になし
