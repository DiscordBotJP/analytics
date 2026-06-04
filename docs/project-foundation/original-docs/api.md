# API 草案

## Auth

- Discord OAuth2 login
- Session cookie or short-lived access token
- Guild authorization: owner / administrator / manage_guild / configured role

## Public Dashboard API

### `GET /api/guilds`

ログインユーザーが閲覧可能な Guild 一覧を返す。

### `GET /api/guilds/{guild_id}/metrics/overview?from=&to=&granularity=`

Overview cards と時系列集計。

Response example:

```json
{
  "guild_id": "123",
  "range": { "from": "2026-05-01", "to": "2026-05-31", "granularity": "day" },
  "summary": {
    "members_total": 1234,
    "joins": 120,
    "leaves": 35,
    "active_users": 430,
    "messages": 9921,
    "moderation_actions": 18,
    "voice_minutes": 2430
  },
  "series": []
}
```

### `GET /api/guilds/{guild_id}/metrics/channels?from=&to=`

チャンネル別 message count / active users / voice minutes。

### `GET /api/guilds/{guild_id}/logs?from=&to=&event_type=&actor=&target=&channel=&cursor=`

ログ検索。

- message content は返さない。
- actor/target/channel は権限のあるユーザーにだけ表示する。
- 実行時に `dashboard_access_logs` へ記録する。

### `GET /api/guilds/{guild_id}/settings`

保持期間、Bot 権限状態、収集設定を返す。

## Internal API

### `POST /internal/events`

Bot/worker からイベントを投入する。

Headers:

- `Authorization: Bearer <service-token>`
- `Idempotency-Key: <dedupe-key>` optional

Body:

```json
{
  "guild_id": "123",
  "source": "gateway",
  "event_type": "MESSAGE_CREATE_METADATA",
  "occurred_at": "2026-05-31T00:00:00Z",
  "dedupe_key": "gateway:123:MESSAGE_CREATE:456",
  "actor_user_id": "789",
  "channel_id": "456",
  "payload": {
    "attachments_count": 0,
    "embeds_count": 0,
    "mention_count": 1
  }
}
```

Validation:

- guild_id required
- event_type allowlist
- payload redaction enforced
- body size limit
- service auth required
