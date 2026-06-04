# [PERF] 高流量 Guild 向けバッチ化・バックプレッシャー

    ## 目的
    大規模 Guild でイベント量が増えても取りこぼしや DB 過負荷を起こしにくい構成にする。

    ## スコープ
    - queue buffering
- bulk insert
- per-guild throttling
- backpressure policy
- load test scenario
- DB partitioning/index review

    ## 受け入れ条件
    - [ ] 想定イベント量の load test 結果が記録される
- [ ] bulk insert により DB 書き込み効率が改善する
- [ ] queue 遅延時の degrade 方針がある
- [ ] SLO/SLA ではなく MVP/Beta の運用品質目標が文書化される

    ## 依存関係
    - [API] Ingestion API と内部認証
- [OBS] メトリクス・構造化ログ・アラート

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: Backend
- **Type**: Task
- **Size**: L
- **Risk**: High

    ## 備考
    - 特になし
