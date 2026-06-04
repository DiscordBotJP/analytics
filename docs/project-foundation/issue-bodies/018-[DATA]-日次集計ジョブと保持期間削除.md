# [DATA] 日次集計ジョブと保持期間削除

    ## 目的
    raw events から日次集計を作成し、保持期間を過ぎたデータを削除する。

    ## スコープ
    - hourly/daily aggregation job
- raw_events retention purge
- aggregates retention policy
- guild 別 retention settings
- 削除ジョブの dry-run とログ

    ## 受け入れ条件
    - [ ] 過去データから日次集計が再生成できる
- [ ] 保持期間切れ raw_events が削除される
- [ ] 削除件数が metrics/log に出る
- [ ] guild ごとの設定を尊重する

    ## 依存関係
    - [DATA] PostgreSQL スキーマ・マイグレーション
- [SEC] データ分類・保持期間・プライバシーポリシー確定

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P2
- **Area**: Data
- **Type**: Task
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし
