# [WEB] Discord OAuth2 ログインと Guild 選択

    ## 目的
    運営者が Discord アカウントでログインし、管理可能な Guild を選択できるようにする。

    ## スコープ
    - OAuth2 identify/guilds scopes
- session management
- guild list と bot installed 状態表示
- 権限チェック: owner / administrator / manage_guild など
- ログアウト

    ## 受け入れ条件
    - [ ] ログイン後、自分が管理可能な guild だけ表示される
- [ ] Bot 未導入 guild には導入 CTA を表示する
- [ ] CSRF/session fixation 対策がある
- [ ] 権限不足時は 403 と説明を出す

    ## 依存関係
    - [SEC] データ分類・保持期間・プライバシーポリシー確定

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Web
- **Type**: Feature
- **Size**: M
- **Risk**: Medium

    ## 備考
    - 特になし
