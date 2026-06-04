# データモデル草案

## ERD 概要

```text
guilds 1---1 guild_settings
guilds 1---n raw_events
guilds 1---n audit_log_entries
guilds 1---n message_events
guilds 1---n voice_sessions
guilds 1---n daily_guild_metrics
guilds 1---n daily_channel_metrics
oauth_accounts 1---n dashboard_access_logs
```

## テーブル案

### guilds

| column | type | note |
|---|---|---|
| guild_id | text pk | Discord Snowflake |
| name_snapshot | text nullable | 表示用。保存可否は privacy policy に従う |
| icon_hash | text nullable | 任意 |
| installed_at | timestamptz | Bot 導入日時 |
| left_at | timestamptz nullable | Bot 離脱日時 |
| created_at | timestamptz | internal |
| updated_at | timestamptz | internal |

### guild_settings

| column | type | note |
|---|---|---|
| guild_id | text pk/fk |  |
| raw_retention_days | int | default 90 |
| audit_retention_days | int | default 180 |
| allowed_role_ids | text[] | Dashboard 権限追加用 |
| message_content_enabled | boolean | default false。MVP では false 固定 |
| audit_log_enabled | boolean | 権限不足なら false |

### raw_events

時系列 partition 推奨。

| column | type | note |
|---|---|---|
| id | uuid pk | internal |
| guild_id | text | partition/index key |
| event_type | text | e.g. MESSAGE_CREATE_METADATA |
| source | text | gateway/rest/internal |
| dedupe_key | text unique | idempotency |
| actor_user_id | text nullable |  |
| target_id | text nullable |  |
| channel_id | text nullable |  |
| occurred_at | timestamptz | Discord event time |
| received_at | timestamptz | system receive time |
| payload | jsonb | redacted payload |

### audit_log_entries

| column | type | note |
|---|---|---|
| guild_id | text |  |
| entry_id | text | Discord audit log entry id |
| action_type | int | Discord AuditLogEvent |
| actor_user_id | text nullable |  |
| target_id | text nullable |  |
| reason_redacted | text nullable | 保存する場合のみ |
| changes | jsonb | redacted |
| occurred_at | timestamptz |  |

unique: `(guild_id, entry_id)`

### message_events

| column | type | note |
|---|---|---|
| guild_id | text |  |
| message_id | text |  |
| event_type | text | create/update/delete |
| channel_id | text |  |
| author_user_id | text nullable |  |
| attachments_count | int | content は保存しない |
| embeds_count | int |  |
| mention_count | int |  |
| occurred_at | timestamptz |  |

### voice_sessions

| column | type | note |
|---|---|---|
| guild_id | text |  |
| user_id | text |  |
| channel_id | text |  |
| joined_at | timestamptz |  |
| left_at | timestamptz nullable |  |
| duration_sec | int nullable |  |

### daily_guild_metrics

| column | type | note |
|---|---|---|
| guild_id | text |  |
| date | date |  |
| members_total | int | snapshot |
| joins | int |  |
| leaves | int |  |
| active_users | int | approximate distinct 可 |
| messages | int |  |
| moderation_actions | int |  |
| voice_minutes | int |  |

unique: `(guild_id, date)`

### dashboard_access_logs

| column | type | note |
|---|---|---|
| id | uuid pk |  |
| guild_id | text |  |
| viewer_user_id | text |  |
| action | text | view_metrics/search_logs/export/settings_update |
| query_redacted | jsonb |  |
| ip_hash | text nullable | 保存する場合のみ |
| user_agent_hash | text nullable | 保存する場合のみ |
| created_at | timestamptz |  |
