# Production Operations

Updated: 2026-06-04

## Runtime Processes

Run these as separate production processes:

- WebApp: `pnpm start` after `pnpm build`
- Discord Bot worker: `pnpm bot`
- Frequent scheduled jobs: `pnpm jobs:run`
- Maintenance scheduled jobs: `pnpm jobs:maintenance`
- SaaS operator alerts: `pnpm ops:alerts`

The WebApp should not be responsible for background delivery or backfill work. Keep scheduled jobs in a worker, cron, queue worker, GitHub Actions schedule, Vercel Cron, Cloudflare Cron Trigger, or another external scheduler that can run with production environment variables.

For Railway, model these as separate services: `analytics-web`, `analytics-bot`, `analytics-jobs-frequent`, `analytics-jobs-maintenance`, and `analytics-ops-alerts`. All services should share the same MongoDB Atlas `DATABASE_URL`; do not provision a Railway database for this app unless the architecture changes.

## Job Profiles

`pnpm jobs:run` uses the `frequent` profile:

- saved insight materialization
- anomaly alert delivery
- KPI target alert delivery
- custom monitor alert delivery
- weekly operating brief delivery
- daily/weekly digest delivery
- Discord stat counter updates

`pnpm jobs:maintenance` uses the `maintenance` profile:

- daily rollup rebuilds
- recent Audit Log backfill

`pnpm jobs:run:all` runs both profiles sequentially and is useful for a low-volume staging environment, but production should normally split frequent and maintenance schedules.

You can override the profile or run a subset:

```bash
SCHEDULED_JOB_PROFILE=maintenance pnpm jobs:run
SCHEDULED_JOBS=alerts,targets,monitors pnpm jobs:run
ROLLUP_DAYS=30 pnpm jobs:maintenance
```

## Suggested Schedule

- Every 5-15 minutes: `pnpm jobs:run`
- Hourly or every 6 hours: `pnpm jobs:maintenance`
- Every 5-15 minutes: `pnpm ops:alerts`
- Manually after Discord permission changes: `pnpm audit:backfill`
- Manually after data repair or import: `ROLLUP_DAYS=90 pnpm rollups:rebuild`

All runner output is JSON. Treat a top-level job `status: "failed"` as a process alert. Individual delivery jobs can still report customer-level `failed` counts inside their summaries when Discord rejects a guild/channel, so production monitoring should track both process failure and repeated customer-level delivery failures.

Each job execution is also recorded in `ScheduledJobRun` with profile, job id, status, duration, summary JSON, error, and timestamps. Launch Readiness reads this table: frequent jobs are considered fresh for 2 hours, maintenance jobs for 30 hours. If a job fails, `/api/launch-readiness` surfaces the latest failed job and recommended action.

Discord REST calls through `discordApiRequest` are recorded in `DiscordRestLog` with route key, method, target type/id, status, status code, retry count, rate-limit flags, retry-after, pacing delay, bucket, duration, and error. Before a new call, the helper checks recent `DiscordRestLog` rows for the same route/target or a global limit and waits for the remaining retry window when it is short enough. Launch Readiness reads the last 24 hours of this table and warns when Discord calls fail or hit 429.

## Monitoring

`/api/health` returns database status, operational status, Launch Readiness summary, scheduled-job health, and Discord REST telemetry health. It keeps HTTP 200 for degraded local or staging state by default so development environments do not fail simply because Discord, Stripe, or production URLs are absent.

Set `STRICT_HEALTH_CHECK=true` in production monitoring environments when monitors should receive HTTP 503 for degraded or unhealthy state. Use this for uptime services that should page on stale scheduled jobs, Launch Readiness missing items, or repeated Discord REST failures/rate limits. Keep detailed `/api/launch-readiness` protected with `LAUNCH_READINESS_TOKEN` in production.

`pnpm ops:alerts` scans Launch Readiness, Operational Health, recent `ScheduledJobRun` failures/slow runs, recent `DiscordRestLog` failure/rate-limit concentration, and recent `StripeWebhookLog` failures. It prints JSON every run. Set `OPS_ALERT_WEBHOOK_URL` to send critical/warning alerts to an internal Discord webhook with `allowed_mentions` disabled. Tune the scan with `OPS_ALERT_WINDOW_MINUTES`, `OPS_ALERT_DISCORD_FAILURE_THRESHOLD`, `OPS_ALERT_DISCORD_RATE_LIMIT_THRESHOLD`, `OPS_ALERT_STRIPE_FAILURE_THRESHOLD`, and `OPS_ALERT_SLOW_JOB_MS`.

## Production Gates

Before paid launch, verify:

- `pnpm readiness:launch` has no Missing items in the target environment.
- Discord OAuth redirect URLs, privacy URL, and terms URL point at the production HTTPS origin.
- `pnpm bot:commands` has been run against the production Discord application.
- The bot worker is online with the required gateway intents and permissions.
- `DISCORD_BOT_TOKEN`, `AUTH_SECRET`, Stripe keys, and production MongoDB Atlas `DATABASE_URL` are configured.
- `pnpm jobs:run` and `pnpm jobs:maintenance` run from the production scheduler and produce JSON logs.
- `pnpm ops:alerts` runs from the production scheduler and either posts to `OPS_ALERT_WEBHOOK_URL` or produces JSON monitored by the scheduler.
- `ScheduledJobRun` records are visible to Launch Readiness after the scheduler runs.
- `DiscordRestLog` records are visible to Launch Readiness after delivery, counter, or Audit Log REST calls run.
- `StripeWebhookLog` records are visible to Launch Readiness after a signed Stripe checkout/subscription webhook test.
- External monitors poll `/api/health` with `STRICT_HEALTH_CHECK=true`, and protected operational checks poll `/api/launch-readiness`.

## Remaining Hardening

- Add distributed queue pacing if many guilds become due at the same time across multiple workers.
- Add Redis or queue-level bucket coordination if `DiscordRestLog` shows repeated 429s across separate worker processes.
- Move high-volume raw event reads and daily rollups to a columnar read model when Atlas aggregation becomes too slow.
- Add production incident runbooks for Discord REST failures, Stripe webhook failures, and Bot gateway disconnects.
