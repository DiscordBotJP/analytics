# [DATA] イベント正規化・冪等性・重複排除

    ## 目的
    Gateway/API 再送や worker retry で重複が発生しても統計が壊れないようにする。

    ## スコープ
    - dedupe_key の仕様を定義
- raw_events unique constraint
- event normalizer layer
- retry-safe な upsert
- invalid event の dead-letter 設計

    ## 受け入れ条件
    - [ ] 同一 fixture を複数回流しても raw/event metrics が重複しない
- [ ] dedupe_key の設計がドキュメント化されている
- [ ] 不正 payload を隔離できる
- [ ] worker retry のテストがある

    ## 依存関係
    - [DATA] PostgreSQL スキーマ・マイグレーション

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Data
- **Type**: Task
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし
