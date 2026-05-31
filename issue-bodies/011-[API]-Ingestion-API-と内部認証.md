# [API] Ingestion API と内部認証

    ## 目的
    Bot/worker からイベントを安全に受け取る内部 API または queue interface を実装する。

    ## スコープ
    - POST /internal/events または queue producer/consumer interface
- service token / mTLS / private network のいずれかで内部認証
- payload validation
- rate limit / body size limit
- dead-letter queue

    ## 受け入れ条件
    - [ ] 未認証リクエストが拒否される
- [ ] schema validation エラーが監視可能
- [ ] 正常イベントが raw_events に保存される
- [ ] 大量投入時にバックプレッシャーが働く

    ## 依存関係
    - [DATA] イベント正規化・冪等性・重複排除

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Backend
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし
