# [FEATURE] Invite/流入経路分析

    ## 目的
    招待リンクごとの join 数や流入傾向を可視化する。

    ## スコープ
    - invite snapshot の取得
- member join と invite uses 差分の紐付け
- 権限不足時の degrade
- dashboard chart
- プライバシー説明の更新

    ## 受け入れ条件
    - [ ] 招待リンク別 join 数が表示される
- [ ] 正確に判定できない場合は ambiguous として扱う
- [ ] 必要権限がドキュメント化されている

    ## 依存関係
    - [BOT] Guild/Member/Channel/Role/Message/Voice イベントのメタデータ収集
- [WEB] MVP ダッシュボード

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P3
- **Area**: Bot
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし
