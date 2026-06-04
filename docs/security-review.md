# セキュリティレビュー

対象 Issue: [#24](https://github.com/DiscordBotJP/analytics/issues/24)

## 判定

Status: Review

現時点のリポジトリは Project/Issue と設計文書が中心で、Bot/API/Web/worker の実装、CI/CD、Secret manager 設定、Discord Developer Portal 設定は未投入である。そのため本レビューは設計レビューとして記録し、実環境または Secret が必要な検証は Blocked 条件に分離する。

P0/P1 の実装済み欠陥は確認できない。ただし本番公開前に解消が必要な未実装リスクは残っている。

## レビュー範囲

- `docs/requirements.md`
- `docs/architecture.md`
- `docs/api.md`
- `docs/data-model.md`
- `README.md`

## データ最小化

| 項目 | 判定 | 根拠 / 必要対応 |
|---|---|---|
| メッセージ本文 | OK | MVP 非スコープで保存しない方針。`guild_settings.message_content_enabled` は MVP では `false` 固定。 |
| 添付ファイル内容 / URL | OK | 添付内容は保存せず、件数のみ保持する方針。 |
| DM | OK | 収集しない方針。 |
| user_id / channel_id / guild_id | Review | 統計・ログに必要な識別子として保持する。表示、検索、export は権限確認と access log が必須。 |
| audit log reason | Review | 保存する場合のみ `reason_redacted` とし、保持期間と表示権限を限定する。 |
| IP / User-Agent | Review | `dashboard_access_logs` では hash のみ nullable。保存する場合は salt 管理と保持期間を固定する。 |

## Bot 権限 / Intent

| 項目 | 判定 | 必要対応 |
|---|---|---|
| Guild metadata / member / channel / role / voice events | Review | 収集対象イベントごとに必要 Intent と Bot 権限の matrix を確定する。 |
| Message Content Intent | OK | MVP では利用しない。message content を保存・処理しない。 |
| Audit Log | Review | Audit Log 取得権限が不足する Guild では `audit_log_enabled=false` とし、Dashboard に不足警告を出す。 |
| 最小権限 invite URL | Blocked | Discord Developer Portal の OAuth2 URL と実 Bot 権限設定の確認が必要。 |

## 認証 / 認可

| 項目 | 判定 | 必要対応 |
|---|---|---|
| Dashboard login | Review | Discord OAuth2 login を前提とする。session cookie の `HttpOnly`, `Secure`, `SameSite=Lax/Strict` を実装時に必須化する。 |
| Guild authorization | Review | owner / administrator / manage_guild / configured role の allowlist。全 API で `guild_id` tenant 境界を強制する。 |
| ログ検索 | Review | actor/target/channel の表示は権限者に限定し、実行時に `dashboard_access_logs` を必ず記録する。 |
| Internal API | Review | `Authorization: Bearer <service-token>` と `Idempotency-Key` を前提とする。service token は Secret manager から注入し、ログ出力禁止。 |

## Secret / CI / 依存関係

| 項目 | 判定 | 必要対応 |
|---|---|---|
| Bot token / API secret | Blocked | 実 Secret は参照しない。GitHub Actions secrets または Secret manager の設定確認が必要。 |
| Secret exposure | Review | CI log masking、環境変数 schema、起動時 redaction を CI/CD Issue 側で必須化する。 |
| Dependency vulnerability check | Blocked | package manifest が未投入。導入後に `npm audit`、`pnpm audit`、または採用 package manager の標準検査を CI に追加する。 |
| Production approval | Blocked | deployment workflow 未投入。production は手動承認制にする。 |

## ログ / 監査 / 保持期間

| 項目 | 判定 | 必要対応 |
|---|---|---|
| raw_events | Review | 既定 90 days。Guild 設定で短縮可能、延長は privacy/security review 必須。 |
| audit_log_entries | Review | 既定 180 days。理由や変更内容は redaction 後のみ保存。 |
| dashboard_access_logs | Review | 既定 180 days。ログ閲覧、export、settings_update は必ず記録する。 |
| aggregates | Review | hourly 400 days、daily 3 years。個人識別子を不要に残さない集計設計にする。 |
| backup | Review | backup retention が raw retention を無期限に迂回しないよう、復旧設計で RPO/RTO と purge 整合性を確認する。 |

## 指摘

| Severity | 内容 | Owner / 解除条件 |
|---|---|---|
| P1 | 実装時に `guild_id` tenant 境界を全 Dashboard API / export / logs search に強制する必要がある。 | API/Web 実装 PR で authz middleware と contract test を確認する。 |
| P1 | Bot token、service token、OAuth client secret の注入・masking・rotation 方針が未確定。 | #22 で Secret manager、GitHub Actions masking、rotation runbook を確定する。 |
| P1 | Bot 権限 / OAuth scopes の実設定確認が未実施。 | Discord Developer Portal の invite URL、scopes、permission integer、privileged intents を人間が確認し、記録する。 |
| P2 | access log の query redaction と hash salt 管理が未設計。 | data model / API 実装時に `query_redacted` schema と salt Secret 管理を追加する。 |
| P2 | backup retention が privacy retention を迂回するリスクがある。 | #23 で restore rehearsal と retention purge との整合性を記録する。 |

## Blocked 条件

以下は外部 Secret または実 Discord 設定が必要なため、このレビューでは実行しない。

- Discord Developer Portal の Bot 権限、OAuth scopes、privileged intents の実設定確認。
- 実 Bot token / OAuth client secret / service token の所在、masking、rotation の検証。
- GitHub Actions secrets、environment protection、production approval の実設定確認。
- 依存関係脆弱性スキャン。package manifest 導入後に実行する。

## 本番公開前チェックリスト

- [ ] Message Content Intent を有効化しない、または有効化時は別 Issue で privacy/security review を通す。
- [ ] Dashboard API は全 endpoint で `guild_id` ごとの認可を強制する。
- [ ] logs search / export / settings_update は `dashboard_access_logs` に記録する。
- [ ] Internal API は service token と body size limit を必須にする。
- [ ] redaction 済み payload だけを DB に保存する。
- [ ] Bot token / API secret / OAuth secret が CI logs に出ないことを確認する。
- [ ] 最小権限 invite URL と Bot 権限 matrix を docs に記録する。
- [ ] backup retention と raw/audit retention の整合性を確認する。
