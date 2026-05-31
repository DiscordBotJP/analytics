# [BOT] Guild/Member/Channel/Role/Message/Voice イベントのメタデータ収集

    ## 目的
    統計集計に必要な Discord イベントを本文なしで収集し、正規化する。

    ## スコープ
    - guild create/delete/update
- member join/leave/update のメタデータ
- channel/role create/update/delete
- message create/update/delete のメタデータ: author_id, channel_id, attachments_count, embeds_count, mention_count など
- voice state update から voice session を生成

    ## 受け入れ条件
    - [ ] message content を保存しない
- [ ] 対象イベントが raw_events に保存される
- [ ] message_id/user_id/channel_id/guild_id の型とマスキング方針が実装されている
- [ ] voice join/leave から duration を計算できる
- [ ] イベント fixture で単体テストできる

    ## 依存関係
    - [BOT] Gateway 接続・再接続・Shard 対応の基盤
- [DATA] PostgreSQL スキーマ・マイグレーション

    ## Project fields 推奨値
    - **Status**: Backlog
- **Priority**: P1
- **Area**: Bot
- **Type**: Feature
- **Size**: L
- **Risk**: High

    ## 備考
    - 特になし
