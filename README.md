# DiscordBotJp Analytics

Discord community analytics for growth, retention, voice activity, channel health, and moderation.

This implementation was restored from `discordbotjp-analytics-handoff-20260604.tar.gz` and verified against SHA256 `69d31f205af146c1372d055aa411eba72bc64fea24fa7332f34c67d87a919e8e`. Earlier project planning material is preserved under [docs/project-foundation](docs/project-foundation/).

## What Is Implemented

- Discord OAuth login with `identify email guilds`
- Discord OAuth refresh-token handling for long-lived admin sessions
- Manage Server / Owner guild filtering
- Bot invite URL generation with `bot applications.commands`
- Discord bot ingestion for message metadata, voice sessions, member joins/leaves, and audit logs
- Invite tracking for acquisition quality, activation, and D7 retention by invite code
- Slash commands: `/analytics`, `/health`, `/insights`, `/playbooks`, `/forecast`, `/brief`, `/media-kit`, `/risks`, `/events`, `/roles`, `/segment`, `/moderation`, `/channel`, `/member`, `/cohort`, `/campaign`, `/annotation`, `/digest`, `/alerts`, `/backfill`, `/counters`, `/targets`, `/monitor`, `/snapshot`, `/view`, `/exports`, `/access`, `/setup`
- Collection diagnostics for missing bot permissions, intent settings, invite sync, and audit log readiness
- Setup Readiness score shared by WebApp and `/setup` so server admins can see the next operational fixes after install
- Launch Readiness checks for Discord OAuth, Bot install, Stripe billing, policy URLs, scheduled jobs, monitoring, and production env state
- SaaS operator alerts for Launch Readiness, health, scheduled jobs, Discord REST telemetry, and Stripe webhook telemetry through `pnpm ops:alerts`
- Dashboard with health score, activity chart, channel mix, retention cohorts, insights, growth playbooks, settings, and billing
- Role-based dashboard sharing for operations teams without granting Manage Server to every viewer
- Weekly comparison metrics for messages, active member-days, voice, joins, and moderation
- Pro 7-day forecasts for messages, active members, voice, joins, and moderation risk from Web or `/forecast`
- Pro Weekly Operating Briefs that combine forecasts, playbooks, retention risks, KPI targets, and custom monitors from Web, Web Settings delivery, or `/brief`
- Pro Community Media Kit for sponsor, partner, creator, and internal reporting from Web or `/media-kit`, using metadata-only audience reach, communicator share, message pace, voice depth, retention, acquisition quality, peak timing, and top placement channels
- Dashboard history window selector with plan-aware 7/30/90/365/1095 day options
- Pro channel and member drilldowns with activity trend, top contributors, profile context, and channel mix
- Pro retention cohort drilldowns for activation path, invite quality, role quality, first-action channels, and member-level D1/D7 status
- Pro invite campaigns and drilldowns for grouping invite codes into launches, ads, collaborations, and events from Web or `/campaign`
- Pro Discord stat counters for member count, active members, health score, and 7-day messages
- Pro KPI targets for health score, activation, D7 retention, and moderation reason coverage, with Web controls, `/targets`, and Discord target alerts
- Pro custom monitors for admin-defined threshold alerts on messages, active members, voice, joins, activation, retention, moderation, and health from Web, `/monitor`, and `pnpm monitors:send`
- Pro report snapshots for saving current health, funnel, channel, weekly-change, and KPI state from Web or `/snapshot`
- Pro saved dashboard views for recurring operating sections and plan-aware history windows from Web or `/view`
- Pro custom dashboard segments by role, channel, invite code, and invite campaign, reusable through Web URLs, CSV/API, and `/view save`
- Pro segment comparison against the guild baseline from Web, `compare=baseline` metrics API, and `/segment compare`
- Pro operational annotations for campaign, event, incident, moderation, release, and note context from Web or `/annotation`
- Pro impact reviews that compare the 7 days before and after operational annotations from Web or `/annotation impact`
- Pro growth playbooks that turn activation, retention, invite, channel, role, and moderation signals into prioritized next actions from Web or `/playbooks`
- Pro retention risk reporting for silent newcomers, inactive members, role risk, campaign risk, and next actions from Web, Business API, or `/risks`
- Business Event Explorer for metadata-only message, voice, audit, and operational event investigation from Web, Business API, or `/events`
- Pro CSV export history for Web/API downloads, visible in the dashboard and `/exports history`
- Channel exclusion settings so bot/log/private channels do not distort activity, health, exports, or API metrics
- Role segment analytics for member count, active members, messages, voice, activation, and D7 retention by Discord role
- Moderation operations analytics for audit action mix, moderator load, high-risk actions, and reason coverage
- Pro Audit Log backfill through `/backfill audit-logs` and `pnpm audit:backfill` so moderation analytics has data from the first day of installation
- Daily rollup rebuilds through `/backfill daily-rollups` and `pnpm rollups:rebuild` so high-volume raw events can be repaired into channel/member/invite daily metrics
- Premium feature gates for drilldowns, growth playbooks, weekly comparison, role segments, moderation operations, CSV export, Discord digests, and Business API access, using Stripe subscription status-aware effective plans
- Activity heatmap and onboarding funnel for activation/silent-member diagnosis
- Persistent insights with weekly plan limits and anomaly-alert gating
- Pro anomaly alert delivery to Discord for new WATCH/CRITICAL insights
- Daily/weekly Discord digest delivery with Bot and WebApp shared settings
- Rate-limit aware Discord REST helper with retry, preflight pacing, and `DiscordRestLog` telemetry for delivery, stat counters, and Audit Log backfill
- Stripe Checkout, Customer Portal, subscription webhook processing, and `StripeWebhookLog` telemetry
- Authenticated JSON metrics API
- Pro CSV export and Business API tokens with hashed token storage, export audit records, API usage logs, and Business API rate limiting
- Stripe Customer Portal entrypoint for subscription management
- Data retention purge and product audit trail
- Health check endpoint with strict production monitoring mode
- Draft Privacy Policy and Terms pages for Discord OAuth launch preparation
- Prisma schema and local seed data

## Setup

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm db:push
pnpm db:seed
pnpm dev
```

Set `DATABASE_URL` in `.env` to a MongoDB Atlas connection string before running Prisma commands.

Open `http://localhost:3000`.

## Discord Setup

Create an application in Discord Developer Portal and set:

- `DISCORD_CLIENT_ID`
- `DISCORD_CLIENT_SECRET`
- `DISCORD_BOT_TOKEN`
- OAuth redirect: `http://localhost:3000/api/auth/callback/discord`
- Privacy URL: `http://localhost:3000/privacy`
- Terms URL: `http://localhost:3000/terms`

Register slash commands:

```bash
pnpm bot:commands
```

The bot invite requests Manage Channels so Pro stat counters can update channel names. Collection Health shows this permission if it is missing.

Run the bot:

```bash
pnpm dev:bot
```

Run the production scheduled job group:

```bash
pnpm jobs:run
pnpm jobs:maintenance
pnpm ops:alerts
```

`jobs:run` covers frequent due work: insights, alerts, target alerts, custom monitor alerts, operating briefs, digests, and counters. `jobs:maintenance` covers rollups and Audit Log backfill. See [docs/operations.md](docs/operations.md) for production scheduling guidance.

Each grouped run records `ScheduledJobRun` rows, which Launch Readiness uses to show whether frequent and maintenance schedulers are fresh or failing.

`ops:alerts` scans Launch Readiness, Operational Health, `ScheduledJobRun`, `DiscordRestLog`, and `StripeWebhookLog` for SaaS operator alerts. Set `OPS_ALERT_WEBHOOK_URL` to send critical/warning alerts to an internal Discord webhook with mentions disabled.

Generate saved insights for all installed guilds:

```bash
pnpm insights:run
```

Send due Discord digests:

```bash
pnpm digests:send
```

Send due weekly operating briefs:

```bash
pnpm briefs:send
```

Send due anomaly alerts:

```bash
pnpm alerts:send
```

Send due KPI target alerts:

```bash
pnpm targets:send
```

Send due custom monitor alerts:

```bash
pnpm monitors:send
```

Backfill recent Audit Log rows for installed Pro and Business guilds:

```bash
pnpm audit:backfill
```

Rebuild channel/member/invite daily rollups for installed guilds:

```bash
pnpm rollups:rebuild
```

Set `ROLLUP_DAYS=365` to override the default 30-day rebuild window. Each guild is capped by its plan history window.

Update Discord stat counters:

```bash
pnpm counters:update
```

Enable `DISCORD_ENABLE_GUILD_MEMBERS=true` only after the Guild Members privileged intent is enabled or approved. Keep `DISCORD_ENABLE_MESSAGE_CONTENT=false` unless you intentionally build an opt-in content analysis mode.

## Verification

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm readiness:launch
```

## API and Export

Business API tokens are generated in the guild dashboard. The plain token is shown once and only a SHA-256 hash is stored. `days` accepts 7 to 1095 and is capped by the guild plan. Pro and Business segment filters use `roleId`, `channelId`, `inviteCode`, and `campaignId`.
Business bearer requests are capped at 120 requests per minute per token and are recorded in `ApiUsageLog` with route, status, plan-capped window, export kind, rate-limit state, token, and timestamp.

```bash
curl -H "Authorization: Bearer djpa_xxxx_secret" \
  "http://localhost:3000/api/guilds/<guild-id>/metrics?days=30&roleId=<role-id>"
```

Add `compare=baseline` with any segment filter to return `{ analytics, comparison }`, where `comparison` contains segment-vs-guild metric deltas.

Business API tokens can also fetch Pro/Business retention risk reporting:

```bash
curl -H "Authorization: Bearer djpa_xxxx_secret" \
  "http://localhost:3000/api/guilds/<guild-id>/retention-risks?take=25"
```

Business Event Explorer exposes metadata-only event rows for message, voice, audit, and operational events:

```bash
curl -H "Authorization: Bearer djpa_xxxx_secret" \
  "http://localhost:3000/api/guilds/<guild-id>/events?kind=all&limit=50"
```

Pro and Business servers can export CSV. Export windows use the same plan-aware cap as the dashboard:

```bash
curl -H "Authorization: Bearer djpa_xxxx_secret" \
  "http://localhost:3000/api/guilds/<guild-id>/export?days=30&kind=daily"
```

Supported export kinds are `daily`, `channels`, `retention`, `invites`, `roles`, `moderation`, and `weekly`. Invite exports include campaign name, source, and owner when configured. Role, moderation, and weekly exports follow the same paid feature gates as the dashboard. Successful exports create `DataExportJob` records with requester type, export kind, plan-capped window, row count, filename, and completion time.

## Operations

Health check:

```bash
curl http://localhost:3000/api/health
```

`/api/health` returns database status, operational status, Launch Readiness summary, scheduled-job health, and Discord REST telemetry health. By default it keeps HTTP 200 for degraded-but-running local or staging state. Set `STRICT_HEALTH_CHECK=true` in production monitoring environments to return HTTP 503 when launch readiness, scheduled jobs, or Discord REST telemetry are degraded or unhealthy.

Launch readiness check:

```bash
pnpm readiness:launch
curl http://localhost:3000/api/launch-readiness
```

Set `STRICT_LAUNCH_READINESS=true` to make `pnpm readiness:launch` fail when required launch items are missing. In production, detailed `/api/launch-readiness` responses require `LAUNCH_READINESS_TOKEN`; the dashboard panel is hidden unless `SHOW_LAUNCH_READINESS=true`.

Operational alert check:

```bash
OPS_ALERT_WEBHOOK_URL=https://discord.com/api/webhooks/... pnpm ops:alerts
```

Use `OPS_ALERT_WINDOW_MINUTES`, `OPS_ALERT_DISCORD_FAILURE_THRESHOLD`, `OPS_ALERT_DISCORD_RATE_LIMIT_THRESHOLD`, `OPS_ALERT_STRIPE_FAILURE_THRESHOLD`, and `OPS_ALERT_SLOW_JOB_MS` to tune alert sensitivity.

The guild dashboard includes:

- Stripe Customer Portal button for paid subscriptions
- Launch Readiness panel in development or operator-enabled environments for app-level OAuth, Bot, Stripe, policy, job, and monitoring checks
- Launch Readiness includes recent scheduled job history from `ScheduledJobRun`
- Launch Readiness includes recent Discord REST failure and rate-limit telemetry from `DiscordRestLog`
- Launch Readiness includes recent Stripe webhook success/failure telemetry from `StripeWebhookLog`
- Collection Health panel for bot permissions, privileged intents, invite sync, and audit log readiness
- Audit Log backfill status from `/backfill audit-logs` or `pnpm audit:backfill`
- Setup Readiness panel for install quality, event collection, privileged intent, invite sync, moderation, Discord delivery, team access, stat counters, KPI targets, custom monitors, report snapshots, saved views, annotations, invite campaigns, and noisy-channel controls
- Collection Health and Setup Readiness surface daily rollup freshness so operators can repair aggregate data from Web-visible diagnostics or `/backfill daily-rollups`
- Growth Playbooks panel for prioritized operational recommendations with evidence, next steps, owner hints, and drilldown links
- Forecasts panel for next-cycle activity, acquisition, voice, and moderation risk review
- Weekly Operating Brief panel for a one-screen operating score, wins, risks, and next actions, with Web Settings send-now, Bot `/brief deliver:true`, and `pnpm briefs:send` delivery back to Discord
- Community Media Kit panel for sponsor-ready audience proof, partner angles, placement channels, acquisition story, and privacy disclosures, mirrored by Bot `/media-kit`
- Retention Risks panel for silent newcomers, inactive members, high-risk roles, risky invite campaigns, and operator next actions
- Event Explorer panel for Business metadata-only event investigation across message, voice, audit, and operational events
- Impact Reviews panel for measuring the 7-day before/after effect of annotations such as campaigns, incidents, events, releases, and moderation changes
- KPI Targets panel for operating goals and current-window target progress
- Custom Monitors panel for admin-defined threshold alerts and Discord notification status
- Report Snapshots panel for saving weekly reviews, experiment baselines, and post-campaign state
- Saved Views panel for reopening recurring operating views such as activity, retention, acquisition, roles, moderation, and settings
- Segments panel for filtering the current dashboard, comparing the segment against the guild baseline, saving views, CSV exports, and JSON metrics by role, channel, invite code, or invite campaign
- Operational Annotations panel for attaching launch, incident, event, moderation, and release context to trend reviews
- Retention Cohorts panel links to Pro cohort drilldowns for invite, role, first-action channel, and member-level retention diagnosis
- dashboard history window selector for Free 30-day, Pro 365-day, and Business 1095-day analysis windows
- ignored channel settings for cleaner activity and channel-mix metrics
- Discord digest/brief channel, daily/weekly frequency, delivery toggle, brief send-now, and last brief delivery result
- dashboard access role controls for sharing analytics with trusted operations members
- Pro stat counter controls for Discord channel-name metrics
- Pro KPI target controls and target breach delivery for managed community outcomes
- Pro custom monitor controls and scheduled threshold alert delivery for activity, growth, retention, moderation, and health signals
- Pro report snapshot controls for recurring operational reviews
- Pro saved view controls for shared operating workflows
- Pro annotation controls for timeline context and incident/campaign review
- Pro invite campaign controls and drilldowns for launch, creator, ad, and event attribution
- Pro export history for CSV/API download auditability
- Business API usage history and per-token rate limiting
- retention purge for old metadata rows
- audit trail for install, setup, export, and purge events

## Plan Gates

- Free: 30-day dashboard, core activity, channel mix, retention cohorts, heatmap, onboarding, invite quality, and limited insights.
- Pro: 365-day history, daily rollup repair, channel/member/cohort/campaign drilldowns, invite campaigns, custom segments and segment comparison, growth playbooks, 7-day forecasts, weekly operating briefs with Discord delivery, retention risks, impact reviews, Discord stat counters, KPI targets and target alerts, custom monitors, report snapshots, saved dashboard views, operational annotations, weekly comparison, role segment analytics, moderation operations analytics, anomaly alerts, daily/weekly Discord digests, and CSV exports with export history.
- Business: 1095-day history, Business API tokens with usage logs and per-token rate limiting, metadata-only Event Explorer, higher insight volume, and future warehouse sync.

The Prisma datasource is MongoDB. Use `pnpm db:generate` and `pnpm db:push`; do not use Prisma migrate or SQLite reset scripts for this project.

## Research

See [docs/research.md](docs/research.md), [docs/architecture.md](docs/architecture.md), [docs/operations.md](docs/operations.md), and [docs/handoff.md](docs/handoff.md).
