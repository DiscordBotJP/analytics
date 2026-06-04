# DiscordBotJp Analytics External Handoff

Updated: 2026-06-04

This handoff is written for a recipient who cannot access the original Codex desktop environment. Treat the project archive as the source of truth. Do not rely on absolute paths from the original machine.

## What Is Included

The project is implemented, not design-only:

- Next.js WebApp in `src/app`
- Discord Bot worker and slash command registration in `src/bot`
- Analytics, plan gates, billing, exports, operational delivery, alerts, and readiness logic in `src/lib`
- Background jobs in `src/jobs`
- Prisma schema and seed in `prisma/schema.prisma` and `prisma/seed.ts`
- Operations and product notes in `docs`
- Reproducible dependency lockfile in `pnpm-lock.yaml`

The handoff archive intentionally excludes:

- `.env`
- `node_modules`
- `.next`
- `prisma/dev.db`
- `tsconfig.tsbuildinfo`
- any generated handoff archives

Use `.env.example` as the environment variable template.

## Current Implementation State

Implemented locally:

- Discord OAuth login and Manage Server / shared-role dashboard access
- Discord Bot ingestion for metadata-only message, voice, member, invite, and audit-log events
- Slash commands for analytics, setup, forecasts, briefs, risks, events, exports, access, counters, targets, monitors, snapshots, views, annotations, campaigns, and backfills
- Web dashboard with plan-aware history windows, insights, playbooks, forecasts, operating briefs, drilldowns, segments, CSV/API export, billing, setup readiness, and operational settings
- Free/Pro/Business feature gates with `effectiveGuildPlan`, which only accepts Stripe subscription plans for entitled statuses: `ACTIVE`, `TRIALING`, and `PAST_DUE`
- Stripe Checkout, Customer Portal, webhook processing, subscription sync, and `StripeWebhookLog`
- Scheduled job profiles: `pnpm jobs:run`, `pnpm jobs:maintenance`, `pnpm jobs:run:all`
- Operational telemetry: `ScheduledJobRun`, `DiscordRestLog`, `StripeWebhookLog`
- Operational health/readiness: `/api/health`, `/api/launch-readiness`, `pnpm readiness:launch`, `pnpm ops:alerts`
- Rate-limit aware Discord REST helper with retry, telemetry, and short preflight pacing from recent 429 logs

Not production-complete until external state is configured:

- Real Discord Developer Portal app, OAuth redirect URL, Bot token, and slash command registration
- Real Discord sandbox guild E2E for install, `/setup`, `/brief`, delivery, monitors, targets, events, and exports
- Stripe test/live keys, Pro/Business price IDs, webhook signing secret, and signed webhook delivery tests
- MongoDB Atlas database via Prisma MongoDB connector, with a future columnar read model for high-volume events
- Production scheduler for frequent jobs, maintenance jobs, and operator alerts
- Production monitoring for `/api/health` with `STRICT_HEALTH_CHECK=true` and protected `/api/launch-readiness`
- Legal review for `/privacy` and `/terms`

## Restore In A New Environment

1. Extract the archive.
2. Install dependencies:

```bash
pnpm install
```

3. Create environment file:

```bash
cp .env.example .env
```

4. Set `DATABASE_URL` to a MongoDB Atlas connection string and initialize data:

```bash
pnpm db:generate
pnpm db:push
pnpm db:seed
```

5. For production/staging, set at minimum:

```bash
DATABASE_URL=
AUTH_SECRET=
NEXT_PUBLIC_APP_URL=
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_BOT_TOKEN=
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
STRIPE_PRICE_PRO=
STRIPE_PRICE_BUSINESS=
LAUNCH_READINESS_TOKEN=
OPS_ALERT_WEBHOOK_URL=
```

6. Generate and apply Prisma client/schema when the schema changes:

```bash
pnpm db:generate
pnpm db:push
```

7. Register Discord commands after Discord credentials are set:

```bash
pnpm bot:commands
```

8. Build and run:

```bash
pnpm build
pnpm start
pnpm bot
```

9. Schedule jobs:

```bash
pnpm jobs:run
pnpm jobs:maintenance
pnpm ops:alerts
```

Suggested production cadence:

- `pnpm jobs:run`: every 5-15 minutes
- `pnpm jobs:maintenance`: hourly or every few hours
- `pnpm ops:alerts`: every 5-15 minutes

## Verification Checklist

Run these in the extracted environment:

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm readiness:launch
OPS_ALERT_WEBHOOK_URL= pnpm ops:alerts
pnpm tsx -e "import { effectiveGuildPlan, hasPaidEntitlement } from './src/lib/plans'; console.log(JSON.stringify({ active: effectiveGuildPlan({ config: { plan: 'FREE' }, subscription: { plan: 'PRO', status: 'ACTIVE' } }), trialing: effectiveGuildPlan({ config: { plan: 'FREE' }, subscription: { plan: 'BUSINESS', status: 'TRIALING' } }), pastDue: effectiveGuildPlan({ config: { plan: 'FREE' }, subscription: { plan: 'PRO', status: 'PAST_DUE' } }), canceledFallsBack: effectiveGuildPlan({ config: { plan: 'FREE' }, subscription: { plan: 'PRO', status: 'CANCELED' } }), manualConfigFallback: effectiveGuildPlan({ config: { plan: 'PRO' }, subscription: { plan: 'BUSINESS', status: 'UNPAID' } }), unpaidEntitled: hasPaidEntitlement({ plan: 'PRO', status: 'UNPAID' }) }, null, 2));"
```

Expected local readiness without real credentials:

- `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass
- `pnpm readiness:launch` reports Missing/Watch for production credentials and external telemetry
- `OPS_ALERT_WEBHOOK_URL= pnpm ops:alerts` prints JSON and skips delivery with `missing_webhook`
- Effective plan smoke keeps `ACTIVE`, `TRIALING`, and `PAST_DUE`; falls back for `CANCELED` and `UNPAID`; `unpaidEntitled` is `false`

## Important Files

- `README.md`: product summary, setup, operations, feature list
- `docs/handoff.md`: current state, completed implementation, verification commands, production gaps
- `docs/operations.md`: runtime processes, schedules, monitoring, launch gates
- `docs/architecture.md`: system architecture and operational surfaces
- `docs/research.md`: competitive and specification research notes
- `src/lib/plans.ts`: plan definitions and Stripe subscription status-aware `effectiveGuildPlan`
- `src/app/api/billing/stripe/webhook/route.ts`: Stripe webhook handling
- `src/lib/stripe-webhooks.ts`: Stripe webhook telemetry recording
- `src/lib/discord-rest.ts`: shared Discord REST retry, telemetry, and pacing
- `src/lib/launch-readiness.ts`: app-level production readiness checks
- `src/lib/operational-health.ts`: `/api/health` status contract
- `src/lib/operational-alerts.ts`: SaaS operator alert generation and Discord webhook delivery
- `src/lib/scheduled-jobs.ts`: grouped frequent/maintenance job runner

## Handoff Warning

The original working directory was not a git repository. If the recipient only receives a Git remote or branch, they may not receive this implementation. Use the archive generated with this handoff, or manually create a repository from the extracted files before continuing development.
