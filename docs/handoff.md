# DiscordBotJp Analytics Handoff

Updated: 2026-06-04

## Current State

DiscordBotJp Analytics is implemented as a Next.js WebApp plus discord.js Bot with Discord OAuth login, paid plan gates, metadata-only analytics, Stripe billing scaffolding, operational Discord delivery loops, production job history, Discord REST telemetry, and strict-mode health monitoring support. This is not design-only: source code exists under `src/app`, `src/bot`, `src/lib`, `src/jobs`, and `prisma/schema.prisma`; the remaining gaps are production credentials, external services, and real Discord/Stripe E2E.

Key entry points:

- Web dashboard: `src/app/guild/[guildId]/page.tsx`
- Bot commands: `src/bot/index.ts`, `src/bot/register-commands.ts`
- Analytics snapshot: `src/lib/analytics.ts`
- Plan gates: `src/lib/plans.ts`
- Weekly Operating Brief: `src/lib/operating-briefs.ts`
- Brief delivery: `src/lib/brief-delivery.ts`
- Discord REST helper: `src/lib/discord-rest.ts`
- Operational health helper: `src/lib/operational-health.ts`, `src/app/api/health/route.ts`
- Operational alerts: `src/lib/operational-alerts.ts`, `src/jobs/send-operational-alerts.ts`, `pnpm ops:alerts`
- Web brief send action: `src/app/actions/operating-briefs.ts`
- Scheduled job runner: `src/lib/scheduled-jobs.ts`, `src/jobs/run-scheduled.ts`, `src/jobs/*`
- Production operations guide: `docs/operations.md`
- Job history model: `ScheduledJobRun` in `prisma/schema.prisma`
- Discord REST telemetry model: `DiscordRestLog` in `prisma/schema.prisma`
- Stripe webhook telemetry model: `StripeWebhookLog` in `prisma/schema.prisma`
- Prisma schema and seed: `prisma/schema.prisma`, `prisma/seed.ts`

## Recently Finished

- Pro Weekly Operating Brief panel on the guild dashboard.
- Web Settings operating brief delivery card with channel/cadence status, send-now, and latest sent/skipped/failed result from `GuildInstallEvent`.
- Bot `/brief` to view the same operating review inside Discord.
- Bot `/brief deliver:true` to send the operating brief to the configured operations channel.
- `pnpm briefs:send` scheduled job for due operating brief delivery.
- Brief delivery reuses digest channel/frequency settings but records `brief_sent` separately, so digest and brief cadence do not block each other.
- Brief delivery posts embeds with `allowed_mentions: { parse: [] }`.
- Discord REST delivery, counter updates, and Audit Log backfill now use `discordApiRequest`, which retries retryable 429/5xx responses using `Retry-After`, `X-RateLimit-Reset-After`, or Discord `retry_after` before recording failures.
- `discordApiRequest` records `DiscordRestLog` rows for completed and failed REST calls, including route key, status code, retry count, rate-limit flags, retry-after, pacing delay, bucket, duration, target, and error.
- `discordApiRequest` also checks recent `DiscordRestLog` 429s for the same route/target or a global limit before making a call, and waits for the remaining short retry window.
- `pnpm jobs:run`, `pnpm jobs:maintenance`, and `pnpm jobs:run:all` provide production-friendly scheduled-job profiles while keeping individual job scripts for manual/debug use.
- Each scheduled sub-job records `ScheduledJobRun`; Launch Readiness uses recent frequent and maintenance job history to surface stale or failed schedulers.
- Launch Readiness now also uses recent `DiscordRestLog` history to surface Discord REST failures or 429s.
- Stripe webhook processing records `StripeWebhookLog` rows for processed, ignored, invalid, unconfigured, and failed webhook attempts; Launch Readiness and `pnpm ops:alerts` surface recent webhook failures.
- Plan gates now use `effectiveGuildPlan` from `src/lib/plans.ts`, so Stripe subscription plans only unlock paid features when the subscription status is entitled (`ACTIVE`, `TRIALING`, or `PAST_DUE`). `CANCELED`, `UNPAID`, `INCOMPLETE`, `INCOMPLETE_EXPIRED`, `PAUSED`, and `NONE` fall back to the configured/manual guild plan instead of blindly preserving a stale paid subscription plan.
- `/api/health` returns database status, operational status, Launch Readiness summary, scheduled-job health, and Discord REST telemetry health; `STRICT_HEALTH_CHECK=true` makes degraded or unhealthy state return HTTP 503 for production monitors.
- `pnpm ops:alerts` scans Launch Readiness, Operational Health, recent scheduled job failures/slow runs, Discord REST failure/rate-limit concentration, and Stripe webhook failures, then optionally sends SaaS operator alerts to `OPS_ALERT_WEBHOOK_URL` with mentions disabled.
- `docs/operations.md` documents runtime processes, job profiles, suggested schedules, launch gates, and remaining operational hardening.
- Launch readiness now includes `briefs:send` in scheduled job guidance.
- README, architecture, research, and this handoff doc describe the current implementation.

## Competitive Position

The product is intentionally more than a message-count dashboard:

- Competes with Statbot/Statora on message, voice, invite, dashboard, history, CSV/API, counters, and drilldowns.
- Competes with CommunityOne/Orbit/YellowWorm on health score, retention, silent member risk, actionable insights, forecasts, and no-message-content posture.
- Borrows product analytics patterns from Mixpanel/Amplitude/PostHog: activation, retention cohorts, segments, baseline comparisons, campaign attribution, KPI targets, saved views, snapshots, and impact reviews.
- Borrows observability patterns from Datadog/Grafana/OpenSearch/ClickHouse: monitors, alerts, event explorer, export audit trail, scheduled jobs, readiness checks, and future columnar/warehouse read models.
- Differentiates for Discord-first teams by returning insights into Discord through slash commands, Web send-now controls, digests, alerts, custom monitors, target alerts, and now operating briefs.

## Discord Specification Notes

Keep these assumptions current before production changes:

- OAuth uses `identify`, `email`, and `guilds`; Bot install uses `bot applications.commands`.
- Slash commands should be registered via Discord Application Commands, not prefix commands.
- Message Content Intent is privileged. Default product posture is metadata-only and should not depend on message content.
- Guild Members Intent is privileged and required for richer join/leave/member retention analysis.
- Discord REST calls must be rate-limit aware. Delivery, counter updates, and Audit Log backfill now share `discordApiRequest`, `DiscordRestLog`, retry/backoff, and preflight pacing; production should add distributed queue coordination if repeated 429s appear across multiple workers.
- Delivery payloads should keep `allowed_mentions` empty unless an explicit product decision says otherwise.

References are listed in `docs/research.md`.

## Local Verification

Use these commands before handing off changes:

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm db:generate
pnpm db:push
pnpm jobs:run
pnpm jobs:maintenance
OPS_ALERT_WEBHOOK_URL= pnpm ops:alerts
pnpm tsx -e "import { effectiveGuildPlan, hasPaidEntitlement } from './src/lib/plans'; console.log(JSON.stringify({ active: effectiveGuildPlan({ config: { plan: 'FREE' }, subscription: { plan: 'PRO', status: 'ACTIVE' } }), trialing: effectiveGuildPlan({ config: { plan: 'FREE' }, subscription: { plan: 'BUSINESS', status: 'TRIALING' } }), pastDue: effectiveGuildPlan({ config: { plan: 'FREE' }, subscription: { plan: 'PRO', status: 'PAST_DUE' } }), canceledFallsBack: effectiveGuildPlan({ config: { plan: 'FREE' }, subscription: { plan: 'PRO', status: 'CANCELED' } }), manualConfigFallback: effectiveGuildPlan({ config: { plan: 'PRO' }, subscription: { plan: 'BUSINESS', status: 'UNPAID' } }), unpaidEntitled: hasPaidEntitlement({ plan: 'PRO', status: 'UNPAID' }) }, null, 2));"
pnpm tsx -e "import { getPrisma } from './src/lib/prisma'; import { buildOperationalAlertReport } from './src/lib/operational-alerts'; void (async () => { const prisma = getPrisma(); await prisma.stripeWebhookLog.deleteMany({ where: { eventType: 'SMOKE stripe.failure' } }); await prisma.stripeWebhookLog.create({ data: { eventType: 'SMOKE stripe.failure', status: 'failed', statusCode: 500, durationMs: 5, error: 'smoke failure' } }); try { const report = await buildOperationalAlertReport({ windowMinutes: 60, stripeFailureThreshold: 1 }); const stripe = report.alerts.find((alert) => alert.id === 'stripe_webhook_failures'); console.log(JSON.stringify({ alertCount: report.alertCount, critical: report.critical, stripe }, null, 2)); } finally { await prisma.stripeWebhookLog.deleteMany({ where: { eventType: 'SMOKE stripe.failure' } }); } })();"
pnpm tsx -e "import { getOperationalHealth, operationalHealthHttpStatus } from './src/lib/operational-health'; void (async () => { const relaxed = await getOperationalHealth({ strict: false }); const strict = await getOperationalHealth({ strict: true }); console.log(JSON.stringify({ relaxed: { ok: relaxed.ok, status: relaxed.status, http: operationalHealthHttpStatus(relaxed) }, strict: { ok: strict.ok, status: strict.status, http: operationalHealthHttpStatus(strict) }, checks: relaxed.checks.map((check) => ({ id: check.id, status: check.status })) }, null, 2)); })();"
pnpm tsx -e "import { discordApiRequest } from './src/lib/discord-rest'; import { getPrisma } from './src/lib/prisma'; void (async () => { let calls = 0; const originalFetch = globalThis.fetch; globalThis.fetch = (async () => { calls += 1; return calls === 1 ? new Response(JSON.stringify({ message: 'rate limited', retry_after: 0.001 }), { status: 429, headers: { 'content-type': 'application/json', 'x-ratelimit-bucket': 'smoke' } }) : new Response(JSON.stringify({ id: 'ok' }), { status: 200, headers: { 'content-type': 'application/json', 'x-ratelimit-bucket': 'smoke' } }); }) as typeof fetch; try { const payload = await discordApiRequest('token', '/test', { method: 'POST', body: {}, maxRetries: 1, maxRetryAfterMs: 20, routeKey: 'SMOKE /test', targetType: 'smoke', targetId: 'discord-rest' }); const latest = await getPrisma().discordRestLog.findFirst({ where: { routeKey: 'SMOKE /test' }, orderBy: { createdAt: 'desc' }, select: { status: true, statusCode: true, retryCount: true, rateLimited: true, bucket: true } }); console.log(JSON.stringify({ calls, payload, latest }, null, 2)); } finally { globalThis.fetch = originalFetch; } })();"
pnpm tsx -e "import { discordApiRequest } from './src/lib/discord-rest'; import { getPrisma } from './src/lib/prisma'; void (async () => { const prisma = getPrisma(); const routeKey = 'SMOKE /pacing'; await prisma.discordRestLog.deleteMany({ where: { routeKey } }); await prisma.discordRestLog.create({ data: { routeKey, method: 'POST', targetType: 'smoke', targetId: 'discord-rest-pacing', status: 'failed', statusCode: 429, retryCount: 0, rateLimited: true, retryAfterMs: 50, durationMs: 1 } }); const originalFetch = globalThis.fetch; let calls = 0; globalThis.fetch = (async () => { calls += 1; return new Response(JSON.stringify({ id: 'paced-ok' }), { status: 200, headers: { 'content-type': 'application/json', 'x-ratelimit-bucket': 'pacing-smoke' } }); }) as typeof fetch; try { const startedAt = Date.now(); await discordApiRequest('token', '/pacing', { method: 'POST', body: {}, maxRetries: 0, maxRetryAfterMs: 200, routeKey, targetType: 'smoke', targetId: 'discord-rest-pacing' }); const latest = await prisma.discordRestLog.findFirst({ where: { routeKey, status: 'completed' }, orderBy: { createdAt: 'desc' }, select: { pacingDelayMs: true, retryCount: true, rateLimited: true, bucket: true } }); console.log(JSON.stringify({ calls, elapsedMs: Date.now() - startedAt, latest }, null, 2)); } finally { globalThis.fetch = originalFetch; await prisma.discordRestLog.deleteMany({ where: { routeKey } }); } })();"
pnpm tsx -e "import { getGuildOperatingBrief } from './src/lib/operating-briefs'; void (async () => { const b = await getGuildOperatingBrief('demo-guild', 30); console.log(JSON.stringify({ allowed:b?.allowed, score:b?.score, headline:b?.headline, wins:b?.wins.length, risks:b?.risks.length, actions:b?.actions.length }, null, 2)); })();"
DISCORD_BOT_TOKEN= pnpm tsx -e "import { getPrisma } from './src/lib/prisma'; import { sendGuildOperatingBrief } from './src/lib/brief-delivery'; void (async () => { const prisma = getPrisma(); await prisma.discordGuild.upsert({ where: { id: 'brief-smoke-guild' }, create: { id: 'brief-smoke-guild', name: 'Brief Smoke', botJoinedAt: new Date(), config: { create: { plan: 'PRO', insightChannelId: 'brief-smoke-channel', weeklyDigestEnabled: true } } }, update: { botJoinedAt: new Date(), botLeftAt: null, config: { upsert: { create: { plan: 'PRO', insightChannelId: 'brief-smoke-channel', weeklyDigestEnabled: true }, update: { plan: 'PRO', insightChannelId: 'brief-smoke-channel', weeklyDigestEnabled: true } } } } }); const result = await sendGuildOperatingBrief('brief-smoke-guild', { force: true }); await prisma.discordGuild.delete({ where: { id: 'brief-smoke-guild' } }).catch(() => undefined); console.log(JSON.stringify(result, null, 2)); })();"
pnpm briefs:send
```

Expected smoke behavior:

- `getGuildOperatingBrief('demo-guild')` returns an allowed Pro brief with wins/risks/actions.
- `pnpm jobs:run` and `pnpm jobs:maintenance` return JSON reports with top-level job statuses and create `ScheduledJobRun` rows. Local seed data may produce skipped or zero-guild summaries when delivery channels/tokens are absent.
- `OPS_ALERT_WEBHOOK_URL= pnpm ops:alerts` should print JSON alerts and skip delivery with `missing_webhook` in local runs where launch credentials or Discord REST telemetry are absent.
- The effective plan smoke should keep `ACTIVE`, `TRIALING`, and `PAST_DUE` subscription plans, fall back for `CANCELED`/`UNPAID`, and show `unpaidEntitled: false`.
- The Stripe webhook telemetry smoke should create a temporary failed `StripeWebhookLog`, produce a `stripe_webhook_failures` critical alert, then delete the temporary row.
- `pnpm readiness:launch` should include scheduled-job history in the scheduled jobs item after the runners have executed.
- The operational health smoke should return `ok: true` and HTTP 200 in relaxed local mode, then `ok: false` and HTTP 503 in strict local mode while launch credentials remain missing.
- The Discord REST helper retry smoke should make two mocked calls, return `{ id: "ok" }`, and create a `DiscordRestLog` row with `retryCount: 1` and `rateLimited: true`.
- The Discord REST helper pacing smoke should make one mocked outbound call after a short preflight wait, create a completed `DiscordRestLog` row with `pacingDelayMs > 0`, then delete the `SMOKE /pacing` rows.
- Authenticated Web UI smoke for `/guild/demo-guild?days=30#settings` should show `Operating brief delivery`, `Send brief now`, and `Last result`; a temporary `brief_send_requested` event with `missing_bot_token` should render as a skipped result, then be deleted after the smoke.
- The forced delivery smoke with `DISCORD_BOT_TOKEN=` returns `missing_bot_token` and deletes the temporary guild.
- `pnpm briefs:send` should not leave temporary data. In local seed data it may return zero due guilds when no delivery channel is configured.

## Production Gaps

The codebase is implemented locally, but it is not fully production launched until these are completed with real external state:

- Configure real Discord OAuth application, redirect URLs, Bot token, public app URL, and slash command registration.
- Verify Bot gateway with real guilds and privileged intent posture, especially Guild Members Intent.
- Run real Discord guild E2E for install, `/setup`, `/brief`, `/brief deliver:true`, `/digest`, `/monitor`, `/targets`, `/events`, and exports.
- Configure Stripe live/test prices, webhook signing secret, Checkout, Customer Portal, and signed webhook delivery tests.
- Configure MongoDB Atlas for production and apply the Prisma MongoDB schema with `pnpm db:push`; consider ClickHouse/Timescale/warehouse read models for high-volume event and Business Event Explorer workloads.
- Apply the `ScheduledJobRun`, `DiscordRestLog`, and `StripeWebhookLog` collections in production before enabling the grouped scheduler and billing webhooks.
- Schedule `pnpm jobs:run` for frequent due work and `pnpm jobs:maintenance` for rollups/backfill, or schedule the individual job scripts where the platform requires separate tasks.
- Configure `OPS_ALERT_WEBHOOK_URL` or scheduler-level JSON monitoring for `pnpm ops:alerts`.
- Add distributed queue coordination when `DiscordRestLog` shows repeated Discord 429/5xx responses across multiple workers.
- Configure external uptime checks for `/api/health` with `STRICT_HEALTH_CHECK=true`, plus protected operational checks for `/api/launch-readiness`.
- Legal review for `/privacy` and `/terms`.

## Next Recommended Work

1. Run a real Discord sandbox guild E2E after credentials are available.
2. Add Redis or queue-level Discord bucket coordination for multi-worker deployments if `DiscordRestLog` shows repeated route/bucket 429s.
3. Add Railway project/service examples once staging credentials and service IDs are available.
4. Add Web response banners for manual delivery actions if product needs immediate per-click confirmation beyond the persistent last-result card.
