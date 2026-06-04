# Architecture

## Stack

- WebApp: Next.js App Router, React 19, Tailwind CSS
- Auth: Auth.js / NextAuth with Discord provider
- Bot: discord.js v14
- DB: Prisma MongoDB connector + MongoDB Atlas
- Billing: Stripe Checkout + Webhook

## Data Flow

1. Admin logs in with Discord OAuth.
2. WebApp refreshes short-lived Discord OAuth tokens when needed, then fetches `/users/@me/guilds` and grants access to guilds where the user is owner, has Manage Server, or has a synced Discord role configured for dashboard sharing.
3. Admin invites the bot with `bot applications.commands`.
4. Bot writes event metadata to Prisma:
   - message create: message id, guild, channel, user, timestamp, optional length bucket
   - voice state: active session and completed session duration
   - guild member join/leave when `DISCORD_ENABLE_GUILD_MEMBERS=true`
   - role definitions and current member-role snapshots when member data is available
   - invite snapshots and join attribution when the bot has Manage Server / invite access
   - audit log entries
5. Bot also writes collection diagnostics to `GuildIntegrationHealth`, covering permissions, privileged intent flags, invite sync, and audit log readiness.
6. `getGuildSetupReadiness` combines install diagnostics, event volume, plan gates, delivery settings, shared roles, counters, KPI targets, custom monitors, report snapshots, saved views, annotations, and channel controls into one readiness score shared by WebApp and Bot `/setup`. Paid feature checks use `effectiveGuildPlan`, which only accepts Stripe subscription plans with entitled statuses (`ACTIVE`, `TRIALING`, `PAST_DUE`) and falls back to the configured guild plan for canceled, unpaid, incomplete, paused, or missing subscriptions.
7. `getLaunchReadiness` checks app-level production readiness for Discord OAuth, Bot install credentials, privileged intent posture, Stripe billing, policy URLs, scheduled jobs, monitoring, core env state, recent `ScheduledJobRun` history, Discord REST telemetry, and Stripe webhook telemetry. `getOperationalHealth` exposes a monitor-friendly `/api/health` summary with optional `STRICT_HEALTH_CHECK=true` HTTP 503 behavior; `pnpm ops:alerts` turns the same state plus recent job, Discord REST, and Stripe webhook concentration into SaaS operator alerts. Detailed launch readiness is available through CLI and protected API.
8. WebApp enforces dashboard access roles from `GuildConfig.allowedRoleIdsJson`; destructive and billing operations still require Manage Server.
9. WebApp aggregates recent event metadata into dashboard metrics, applying guild settings such as ignored channels, plan-aware history windows, and Pro custom segments before producing activity, channel/member drilldowns, weekly comparison, segment comparison, role segment, moderation, health, export, and API metrics.
10. Insight engine materializes rule-based insights into `Insight`, respecting plan limits and anomaly-alert gates. Forecasts project the next 7 days from daily metadata trends, and growth playbooks derive prioritized next actions from the same current `GuildAnalytics` snapshot.
11. `getGuildRetentionRisks` turns metadata-only member lifecycle data into Pro retention risk reporting: silent newcomers, inactive members, role risk, campaign risk, and recommended operator actions. `getGuildEventExplorer` normalizes metadata-only message, voice, audit, and operational rows into a Business event stream without returning message content.
12. `buildOperatingBrief` combines forecasts, playbooks, retention risks, custom monitors, and KPI targets into a Pro weekly operating review shared by the Web dashboard and Bot `/brief`.
13. `sendGuildOperatingBrief` posts the same operating review to the configured Discord operations channel with `allowed_mentions` disabled, using digest channel/frequency settings while tracking `brief_sent` separately from digest cadence; Web manual sends record `brief_send_requested` so admins can inspect the latest result in Settings. Discord REST calls go through `discordApiRequest`, which preflight-paces against recent `DiscordRestLog` 429s, retries retryable 429/5xx responses using Discord retry headers/body, and records telemetry before surfacing a failure.
14. Bot `/insights`, `/playbooks`, `/forecast`, `/brief`, `/risks`, `/events`, `/roles`, `/segment`, `/moderation`, `/channel`, `/member`, `/cohort`, `/campaign`, `/monitor`, and `/annotation` return operational analytics, recommendations, next-cycle forecasts, weekly operating briefs, metadata event investigation, custom threshold monitor management, and context capture inside Discord.
15. Bot `/digest` and the WebApp share digest channel, daily/weekly cadence, and delivery settings.
16. Bot `/alerts` and `pnpm alerts:send` deliver new WATCH/CRITICAL insights to Discord for Pro and Business servers.
17. Bot `/backfill audit-logs` and `pnpm audit:backfill` fetch recent Discord Audit Log rows through the shared Discord REST helper for Pro and Business moderation analytics.
18. Bot `/backfill daily-rollups` and `pnpm rollups:rebuild` rebuild channel/member/invite daily metric tables from raw message, voice, audit, and member invite data, recording completion or failure in `GuildInstallEvent`.
19. Bot `/counters`, WebApp Settings, and `pnpm counters:update` manage Pro Discord stat counters with conservative channel rename updates through the shared Discord REST helper.
20. Bot `/targets` and the WebApp KPI Targets panel manage Pro operational goals for health, activation, retention, and moderation quality.
21. Bot `/targets send-now` and `pnpm targets:send` deliver target-breach alerts to the configured Discord operations channel.
22. Bot `/monitor`, the WebApp Custom Monitors panel, and `pnpm monitors:send` manage and deliver admin-defined threshold alerts for activity, growth, retention, moderation, and health metrics.
23. Bot `/snapshot` and the WebApp Report Snapshots panel save point-in-time operational summaries for weekly reviews, experiment baselines, and post-campaign comparisons.
24. Bot `/view` and the WebApp Saved Views panel save plan-aware dashboard starting points and optional role/channel/invite/campaign segments for recurring operator workflows.
25. Bot `/annotation`, `/annotation impact`, the WebApp Operational Annotations panel, and Impact Reviews panel attach campaign, event, incident, moderation, release, and note context to trend reviews, then compare the 7 days before and after each annotation.
26. Bot `/campaign` and the WebApp Acquisition panel group invite codes into Pro invite campaigns for launches, collaborations, ads, and events, with campaign drilldowns for invite-code quality, first-action channels, and attributed members.
27. Bot `/access` and the WebApp Settings panel manage dashboard-sharing roles.
28. Retention Cohorts links and Bot `/cohort` provide Pro cohort drilldowns across activation path, invite quality, role quality, first-action channels, and member-level D1/D7 status.
29. `pnpm jobs:run` orchestrates frequent scheduled work for insights, alerts, target alerts, custom monitor alerts, operating briefs, digests, and counters; `pnpm jobs:maintenance` orchestrates rollups and Audit Log backfill. Each sub-job records a `ScheduledJobRun` row with profile, job id, status, duration, summary JSON, error, and timestamps.
30. Scheduled digest and brief jobs post daily/weekly summaries back to Discord based on guild cadence.
31. WebApp exposes Pro CSV export, Business Bearer-token metrics API, retention risks API access, and Business Event Explorer API access. JSON and CSV responses apply the same feature gates, plan-capped history windows, and Pro custom segment filters as the dashboard. CSV downloads from Web sessions and API tokens create `DataExportJob` audit records with kind, window, row count, requester type, filename, and completion time. Business bearer requests are capped per token and create `ApiUsageLog` records for route, status, window, export kind, rate-limit state, token, and timestamp.
32. Stripe webhook updates `Subscription` for paid plan gates and records `StripeWebhookLog` rows for processed, ignored, invalid, unconfigured, and failed attempts. Stale paid subscription rows do not unlock paid features once their status is no longer entitled.
33. Customer Portal lets customers manage payment methods, cancellation, and invoices.
34. Admins can purge analytics rows older than the configured retention window.

## Privacy Position

Default mode is `metadata_only`. The bot intentionally does not require Message Content Intent. If a future customer wants topic or sentiment analysis, treat it as an opt-in enterprise mode that requires:

- Discord approval for Message Content Intent
- explicit server admin consent
- configurable retention
- clear data processing terms
- ideally derived features rather than raw content storage

## Production Notes

MongoDB Atlas is the primary persistence layer for development, staging, and production. For paid production:

- Keep `DATABASE_URL` pointed at the target Atlas database and apply schema changes with `pnpm db:push`.
- Move high-volume `MessageEvent`, `VoiceSession`, and daily metrics to ClickHouse or Timescale when volume grows.
- Run `pnpm jobs:run` frequently for due insights, alerts, briefs, digests, target alerts, monitor alerts, and counters.
- Run `pnpm jobs:maintenance` separately for rollups and Audit Log backfill.
- Run `pnpm ops:alerts` frequently with `OPS_ALERT_WEBHOOK_URL` for SaaS operator alerts.
- Add background jobs for daily rollups.
- Run `pnpm rollups:rebuild` on a schedule until the production pipeline moves high-volume rollups to a queue or columnar store.
- Schedule custom monitor alerts separately from generated insights so customer-defined thresholds keep firing even when insight generation is paused.
- Schedule operating brief delivery separately from digest delivery; they share channel and frequency settings, but `brief_sent` events dedupe the review cadence independently.
- Treat Event Explorer as metadata-only investigation; for high-volume Business customers, move event scans behind a cursor-indexed columnar store or warehouse read model.
- Use the shared rate-limit aware Discord REST client for Discord delivery, counters, and audit log backfill; use `DiscordRestLog` preflight pacing for recent route/target 429s and add distributed queue pacing for high-volume multi-worker production deployments.
- Keep per-guild API tokens hashed, rotateable, and scoped by plan.
- Keep Business API usage logs and per-token rate limits; replace the local DB limiter with Redis/edge limits in production.
- Keep export audit trails through `DataExportJob`.
- Use invite snapshots to compare acquisition volume with activation and retention quality.
- Add webhook signature monitoring and Stripe customer portal.
- Add legal review for `/privacy` and `/terms` before production launch.
- Run `pnpm readiness:launch` in release checks; set `STRICT_LAUNCH_READINESS=true` in CI only when all production credentials are expected to exist.
- Set `STRICT_HEALTH_CHECK=true` for production uptime checks so stale scheduled jobs, missing launch requirements, or Discord REST telemetry problems can fail `/api/health`.
- Tune `OPS_ALERT_WINDOW_MINUTES`, `OPS_ALERT_DISCORD_FAILURE_THRESHOLD`, `OPS_ALERT_DISCORD_RATE_LIMIT_THRESHOLD`, `OPS_ALERT_STRIPE_FAILURE_THRESHOLD`, and `OPS_ALERT_SLOW_JOB_MS` for production alert volume.

## Railway Deployment Shape

Railway should run the app as separate services that share the same Atlas `DATABASE_URL` and production secrets:

- `analytics-web`: `pnpm build`, then `pnpm start`
- `analytics-bot`: `pnpm bot`
- `analytics-jobs-frequent`: `pnpm jobs:run` every 5-15 minutes
- `analytics-jobs-maintenance`: `pnpm jobs:maintenance` hourly or every few hours
- `analytics-ops-alerts`: `pnpm ops:alerts` every 5-15 minutes

## Operational Surfaces

- `/api/health`: database, operational health status, configuration, scheduled-job health, Discord REST telemetry health, and Launch Readiness summary for monitors.
- `/api/launch-readiness`: detailed app-level production readiness, protected by `LAUNCH_READINESS_TOKEN` in production.
- `pnpm jobs:run`: production scheduled-job profile for frequent due work.
- `pnpm jobs:maintenance`: production scheduled-job profile for rollups and Audit Log backfill.
- `pnpm ops:alerts`: SaaS operator alert job for Launch Readiness, Operational Health, scheduled job, Discord REST telemetry, and Stripe webhook issues.
- `ScheduledJobRun`: production job history used by Launch Readiness to detect missing, stale, or failed scheduler runs.
- `DiscordRestLog`: Discord REST telemetry used by Launch Readiness to detect failed, retried, or rate-limited Discord calls.
- `StripeWebhookLog`: Stripe webhook telemetry used by Launch Readiness and operator alerts to detect failed or invalid billing webhooks.
- `/privacy`: draft data handling statement for Discord OAuth review.
- `/terms`: draft product usage and billing terms.
- Dashboard Launch Readiness panel: development/operator-enabled app-level checks for Discord OAuth, Bot install, Stripe billing, policy URLs, scheduled jobs, monitoring, privileged intent posture, and env state.
- Guild dashboard Billing panel: Checkout and Stripe Customer Portal.
- Guild dashboard Collection Health panel: missing bot permissions, Members Intent, Message Content mode, invite sync status, audit log readiness.
- Guild dashboard Collection Health panel: latest Audit Log backfill status from the Bot command or scheduled job.
- Guild dashboard Collection Health panel: latest daily rollup rebuild status and row counts from Bot `/backfill daily-rollups` or `pnpm rollups:rebuild`.
- Guild dashboard Setup Readiness panel: operational checklist and readiness score matching Bot `/setup`, including daily rollup, KPI target, report snapshot, and saved view readiness for Pro operations.
- Guild dashboard history window selector: 7/30/90/365/1095 day options, locked by plan and reused by JSON/CSV links.
- Guild dashboard Weekly Change panel: current 7 days vs previous 7 days for messages, active member-days, voice, joins, and moderation.
- Guild dashboard Forecasts panel and Bot `/forecast`: Pro next-7-day projections for messages, active members, voice hours, joins, and moderation actions with risk labels and next actions.
- Guild dashboard Weekly Operating Brief panel and Bot `/brief`: Pro one-screen review of operating score, wins, risks, and next actions assembled from forecasts, playbooks, retention risk, KPI targets, and custom monitors.
- Web Settings send-now, `/brief deliver:true`, and `pnpm briefs:send`: Pro operating brief delivery to the configured Discord operations channel, deduped by cadence through `brief_sent` events. Web manual attempts also record `brief_send_requested` with the final sent/skipped/failed result for admin-visible status.
- Guild dashboard Growth Playbooks panel and Bot `/playbooks`: Pro action plans with priority, evidence, metric target, next steps, owner hint, command hint, and drilldown link.
- Guild dashboard Retention Risks panel and Bot `/risks`: Pro member lifecycle risk reporting for silent newcomers, inactive members, high-risk roles, invite campaign risk, and recommended operator actions.
- Guild dashboard Event Explorer panel and Bot `/events`: Business metadata-only investigation across message, voice, audit, and operational events.
- Guild dashboard Channel Mix links: Pro channel drilldowns for activity trend, top members, message shape, and message type mix.
- Guild member drilldowns: Pro member activity trend, profile context, role context, and per-channel mix.
- Guild cohort drilldowns and Bot `/cohort`: Pro weekly retention cohorts with activation shape, invite quality, role quality, first-action channels, and member-level D1/D7 status.
- Guild dashboard Acquisition panel, campaign drilldown pages, and Bot `/campaign show`: Pro invite campaigns that group invite codes by source, owner, launch, creator collaboration, ad, or event and drill into invite-code quality, first-action channels, attributed members, activation, and D7 retention.
- Guild dashboard Role Segments panel: member count, active members, messages, voice, activation, and D7 retention by current Discord role.
- Guild dashboard Moderation Ops panel: audit action mix, moderator load, high-risk action count, and reason coverage.
- Guild dashboard Settings panel: digest/brief channel, daily/weekly frequency, delivery toggle, last digest timestamp, brief send-now, and last brief delivery result.
- Guild dashboard Settings panel: dashboard access roles for sharing read access with trusted Discord roles.
- Guild dashboard Settings panel: ignored channel controls for bot/log/private channels that should not affect activity analysis.
- Guild dashboard Stat Counters panel: Pro channel-name counters for member count, active members, health score, and 7-day message volume.
- Guild dashboard KPI Targets panel: Pro operating targets and current-window target progress for health score, activation, D7 retention, and moderation reason coverage.
- `/targets send-now` and `pnpm targets:send`: Pro target breach alerts for KPI targets that are below goal, deduped by metric over the recent delivery window.
- Guild dashboard Custom Monitors panel and Bot `/monitor`: Pro admin-defined threshold monitors for messages, active members, voice hours, joins, activation, D7 retention, moderation actions, moderation reason coverage, and health score.
- `/monitor send-now` and `pnpm monitors:send`: Pro custom monitor breach alerts, deduped by monitor over the recent delivery window.
- Guild dashboard Report Snapshots panel and Bot `/snapshot`: Pro point-in-time summaries of health, activity, onboarding, channel, weekly-change, and KPI target state.
- Guild dashboard Impact Reviews panel and Bot `/annotation impact`: Pro before/after analysis for annotations using messages, active member-days, voice, joins, activation, D7 retention, and moderation action deltas.
- Guild dashboard Segments panel and Bot `/segment compare`: Pro role, channel, invite-code, and invite-campaign filters that scope dashboard metrics, compare segment metrics against the guild baseline, feed saved views, CSV export links, and JSON metrics API responses.
- `/api/guilds/:guildId/retention-risks`: Business API endpoint for retention risk reporting, governed by the same bearer-token auth, plan checks, usage logging, and rate limits as the metrics API.
- `/api/guilds/:guildId/events`: Business API endpoint for metadata-only event investigation, governed by bearer-token auth, plan checks, usage logging, and rate limits.
- Guild dashboard Saved Views panel and Bot `/view`: Pro dashboard bookmarks for overview, activity, channels, retention, acquisition, roles, moderation, and settings with plan-aware history windows and optional custom segments.
- Guild dashboard Operational Annotations panel and Bot `/annotation`: Pro timeline context for launches, events, incidents, moderation changes, releases, and weekly review notes.
- Guild dashboard Export History panel and Bot `/exports history`: Pro CSV/API export audit trail for requester type, export kind, history window, row count, filename, and completion time.
- Guild dashboard API Usage panel and Bot `/exports api-usage`: Business API audit trail and per-token request limit visibility.
- Guild dashboard Data Controls panel: retention purge and recent audit events.
- `pnpm insights:run`: scheduled job entrypoint for saved insight generation.
- `pnpm alerts:send`: scheduled job entrypoint for Pro anomaly alert delivery to Discord.
- `pnpm targets:send`: scheduled job entrypoint for Pro KPI target breach delivery to Discord.
- `pnpm monitors:send`: scheduled job entrypoint for Pro custom monitor threshold delivery to Discord.
- `pnpm briefs:send`: scheduled job entrypoint for Pro weekly operating brief delivery to Discord.
- `pnpm audit:backfill`: scheduled/manual job entrypoint for recent Audit Log REST backfill on Pro and Business guilds.
- `pnpm rollups:rebuild`: scheduled/manual job entrypoint for channel/member/invite daily metric rebuilds.
- `pnpm counters:update`: scheduled job entrypoint for Pro Discord stat counter updates.
- `pnpm digests:send`: scheduled job entrypoint for due Discord digest delivery using each guild's cadence.

## Paid Capability Gates

- Free: 30-day dashboard, retention cohorts, limited insights.
- Pro: 365-day history, daily rollup repair, channel/member/cohort/campaign drilldowns, invite campaigns, custom segments and segment comparison, growth playbooks, forecasts, weekly operating briefs with Discord delivery, retention risks, impact reviews, Discord stat counters, KPI targets and target alerts, custom monitors, report snapshots, saved dashboard views, operational annotations, weekly comparison, role segments, moderation operations, anomaly alerts, CSV exports with export history, daily/weekly Discord digest operations.
- Business: 1095-day history, API tokens with usage logs and per-token rate limiting, metadata-only Event Explorer API, higher insight volume, future warehouse sync.
