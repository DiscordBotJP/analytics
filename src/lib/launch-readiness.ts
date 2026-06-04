import { getPrisma } from "@/lib/prisma";

export type LaunchReadinessStatus = "ready" | "watch" | "missing";

export type LaunchReadinessCategory = "discord" | "billing" | "legal" | "operations" | "data" | "security";

export type LaunchReadinessItem = {
  id: string;
  label: string;
  category: LaunchReadinessCategory;
  status: LaunchReadinessStatus;
  detail: string;
  action?: string;
};

export type LaunchReadiness = {
  score: number;
  ready: number;
  watch: number;
  missing: number;
  total: number;
  items: LaunchReadinessItem[];
};

export const LAUNCH_READINESS_STATUS_LABELS: Record<LaunchReadinessStatus, string> = {
  ready: "Ready",
  watch: "Watch",
  missing: "Missing",
};

const PUBLIC_URL_KEYS = ["NEXT_PUBLIC_APP_URL", "NEXTAUTH_URL", "AUTH_URL", "VERCEL_URL"] as const;
const PLACEHOLDER_PATTERNS = [/replace/i, /change-?me/i, /placeholder/i, /^your[-_]/i];
const FREQUENT_JOB_FRESH_HOURS = 2;
const MAINTENANCE_JOB_FRESH_HOURS = 30;
const DISCORD_REST_FRESH_HOURS = 24;
const STRIPE_WEBHOOK_FRESH_HOURS = 24;

function hasEnv(name: string) {
  const value = process.env[name]?.trim();
  return Boolean(value && !PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value)));
}

function getPublicAppUrl() {
  const raw = PUBLIC_URL_KEYS.map((key) => process.env[key]?.trim()).find(Boolean);
  if (!raw) return null;
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  return `https://${raw}`;
}

function isLocalUrl(url: string) {
  return /localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/i.test(url);
}

function isMongoDatabaseUrl(url: string) {
  return url.startsWith("mongodb://") || url.startsWith("mongodb+srv://");
}

function isLocalDatabaseUrl(url: string) {
  return url.startsWith("file:") || /localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|dev\.db/i.test(url);
}

function item(
  id: string,
  label: string,
  category: LaunchReadinessCategory,
  status: LaunchReadinessStatus,
  detail: string,
  action?: string,
): LaunchReadinessItem {
  return { id, label, category, status, detail, action };
}

type ScheduledJobRunForReadiness = {
  profile: string;
  jobId: string;
  status: string;
  error: string | null;
  createdAt: Date;
};

type DiscordRestLogForReadiness = {
  routeKey: string;
  status: string;
  statusCode: number;
  rateLimited: boolean;
  retryCount: number;
  error: string | null;
  createdAt: Date;
};

type StripeWebhookLogForReadiness = {
  eventType: string;
  status: string;
  statusCode: number;
  error: string | null;
  createdAt: Date;
};

export async function getLaunchReadiness(): Promise<LaunchReadiness> {
  const publicUrl = getPublicAppUrl();
  const oauthConfigured = hasEnv("DISCORD_CLIENT_ID") && hasEnv("DISCORD_CLIENT_SECRET");
  const appSecretConfigured = hasEnv("AUTH_SECRET") || hasEnv("NEXTAUTH_SECRET");
  const stripeCoreConfigured = hasEnv("STRIPE_SECRET_KEY") && hasEnv("STRIPE_WEBHOOK_SECRET");
  const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
  const stripeUsesLiveKey = Boolean(stripeSecret?.startsWith("sk_live_"));
  const stripePricesConfigured = hasEnv("STRIPE_PRICE_PRO") && hasEnv("STRIPE_PRICE_BUSINESS");
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const databaseConfigured = hasEnv("DATABASE_URL");
  const usesMongoDatabase = Boolean(databaseUrl && isMongoDatabaseUrl(databaseUrl));
  const usesLocalDatabase = Boolean(databaseUrl && isLocalDatabaseUrl(databaseUrl));
  const membersIntentEnabled = process.env.DISCORD_ENABLE_GUILD_MEMBERS === "true";
  const messageContentDisabled = process.env.DISCORD_ENABLE_MESSAGE_CONTENT !== "true";
  const [scheduledJobRuns, discordRestLogs, stripeWebhookLogs] = await Promise.all([
    listRecentScheduledJobRuns(),
    listRecentDiscordRestLogs(),
    listRecentStripeWebhookLogs(),
  ]);
  const jobHistory = scheduledJobHistoryStatus(scheduledJobRuns);
  const discordRestHistory = discordRestHistoryStatus(discordRestLogs);
  const stripeWebhookHistory = stripeWebhookHistoryStatus(stripeWebhookLogs);

  const items: LaunchReadinessItem[] = [
    item(
      "public_app_url",
      "Public app URL",
      "operations",
      publicUrl ? (isLocalUrl(publicUrl) ? "watch" : "ready") : "missing",
      publicUrl
        ? isLocalUrl(publicUrl)
          ? `${publicUrl} is a local URL and must be replaced before Discord and Stripe production callbacks.`
          : `${publicUrl} is available for OAuth, policy, and webhook URLs.`
        : "No public app URL is configured.",
      publicUrl && !isLocalUrl(publicUrl) ? undefined : "Set NEXT_PUBLIC_APP_URL or NEXTAUTH_URL to the production HTTPS origin.",
    ),
    item(
      "auth_secret",
      "Session secret",
      "security",
      appSecretConfigured ? "ready" : "missing",
      appSecretConfigured ? "Auth.js session encryption is configured." : "AUTH_SECRET or NEXTAUTH_SECRET is not configured.",
      appSecretConfigured ? undefined : "Generate a strong secret before accepting Discord logins.",
    ),
    item(
      "database_url",
      "Database URL",
      "data",
      databaseConfigured ? (usesMongoDatabase && !usesLocalDatabase ? "ready" : "watch") : "missing",
      databaseConfigured
        ? usesMongoDatabase
          ? usesLocalDatabase
            ? "DATABASE_URL points at a local MongoDB database."
            : "DATABASE_URL is configured for MongoDB Atlas."
          : "DATABASE_URL is configured, but it is not a MongoDB connection string."
        : "DATABASE_URL is missing.",
      databaseConfigured && usesMongoDatabase && !usesLocalDatabase
        ? undefined
        : "Configure a MongoDB Atlas DATABASE_URL before launch.",
    ),
    item(
      "discord_oauth",
      "Discord OAuth",
      "discord",
      oauthConfigured ? "ready" : "missing",
      oauthConfigured
        ? "Discord login can request identify, email, and guilds scopes."
        : "Discord client ID and client secret are incomplete.",
      oauthConfigured ? undefined : "Set DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET from the Discord Developer Portal.",
    ),
    item(
      "discord_bot_token",
      "Discord bot token",
      "discord",
      hasEnv("DISCORD_BOT_TOKEN") ? "ready" : "missing",
      hasEnv("DISCORD_BOT_TOKEN") ? "Bot runtime token is configured." : "DISCORD_BOT_TOKEN is missing.",
      hasEnv("DISCORD_BOT_TOKEN") ? undefined : "Set DISCORD_BOT_TOKEN and run the bot worker.",
    ),
    item(
      "discord_install",
      "Bot install URL",
      "discord",
      hasEnv("DISCORD_CLIENT_ID") ? "ready" : "missing",
      hasEnv("DISCORD_CLIENT_ID")
        ? "Bot invites can be generated with bot and applications.commands scopes."
        : "Bot invite URLs cannot be generated without a Discord client ID.",
      hasEnv("DISCORD_CLIENT_ID") ? undefined : "Set DISCORD_CLIENT_ID so server admins can install the bot from the dashboard.",
    ),
    item(
      "guild_members_intent",
      "Guild Members intent",
      "discord",
      membersIntentEnabled ? "ready" : "watch",
      membersIntentEnabled
        ? "Member joins, leaves, roles, activation, and retention can be enriched."
        : "Retention, role segments, and invite attribution are limited until the privileged intent is enabled.",
      membersIntentEnabled ? undefined : "Enable Guild Members intent after Discord approval and set DISCORD_ENABLE_GUILD_MEMBERS=true.",
    ),
    item(
      "message_content_posture",
      "Message content posture",
      "security",
      messageContentDisabled ? "ready" : "watch",
      messageContentDisabled
        ? "Message Content intent is disabled, matching the metadata-first privacy posture."
        : "Message Content intent is enabled; this needs an explicit opt-in product and privacy review.",
      messageContentDisabled ? undefined : "Keep DISCORD_ENABLE_MESSAGE_CONTENT=false unless content analysis is intentionally launched.",
    ),
    item(
      "stripe_core",
      "Stripe billing",
      "billing",
      stripeCoreConfigured ? (stripeUsesLiveKey ? "ready" : "watch") : "missing",
      stripeCoreConfigured
        ? stripeUsesLiveKey
          ? "Stripe live API key and webhook secret are configured."
          : "Stripe credentials exist, but the secret key does not look like a live key."
        : "Stripe key or webhook secret is missing.",
      stripeCoreConfigured && stripeUsesLiveKey
        ? undefined
        : "Set live STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET before selling paid plans.",
    ),
    item(
      "stripe_prices",
      "Paid plan prices",
      "billing",
      stripePricesConfigured ? "ready" : "missing",
      stripePricesConfigured ? "Pro and Business Stripe price IDs are configured." : "Pro or Business Stripe price IDs are missing.",
      stripePricesConfigured ? undefined : "Set STRIPE_PRICE_PRO and STRIPE_PRICE_BUSINESS.",
    ),
    item(
      "stripe_webhook_telemetry",
      "Stripe webhook telemetry",
      "billing",
      stripeWebhookHistory.status,
      stripeWebhookHistory.detail,
      stripeWebhookHistory.action,
    ),
    item(
      "policy_urls",
      "Privacy and terms URLs",
      "legal",
      publicUrl ? (isLocalUrl(publicUrl) ? "watch" : "ready") : "missing",
      publicUrl
        ? `Policy routes should be registered in Discord as ${publicUrl}/privacy and ${publicUrl}/terms.`
        : "Privacy and Terms pages exist, but no public origin is configured.",
      publicUrl && !isLocalUrl(publicUrl) ? undefined : "Configure production policy URLs in Discord Developer Portal.",
    ),
    item(
      "slash_commands",
      "Slash command registration",
      "operations",
      hasEnv("DISCORD_CLIENT_ID") && hasEnv("DISCORD_BOT_TOKEN") ? "watch" : "missing",
      hasEnv("DISCORD_CLIENT_ID") && hasEnv("DISCORD_BOT_TOKEN")
        ? "Credentials are present; command registration must be run for the production application."
        : "Slash commands cannot be registered without Discord credentials.",
      "Run pnpm bot:commands after setting production Discord credentials.",
    ),
    item(
      "scheduled_jobs",
      "Scheduled jobs",
      "operations",
      jobHistory.status,
      jobHistory.detail,
      jobHistory.action,
    ),
    item(
      "discord_rest_telemetry",
      "Discord REST telemetry",
      "operations",
      discordRestHistory.status,
      discordRestHistory.detail,
      discordRestHistory.action,
    ),
    item(
      "health_monitoring",
      "Health monitoring",
      "operations",
      publicUrl ? (isLocalUrl(publicUrl) ? "watch" : "ready") : "watch",
      publicUrl && !isLocalUrl(publicUrl)
        ? `Production monitors can poll ${publicUrl}/api/health and /api/launch-readiness.`
        : "Health endpoints exist, but production monitoring target is not finalized.",
      "Configure uptime checks for /api/health with STRICT_HEALTH_CHECK=true and protected operational checks for /api/launch-readiness.",
    ),
  ];

  const ready = items.filter((entry) => entry.status === "ready").length;
  const watch = items.filter((entry) => entry.status === "watch").length;
  const missing = items.filter((entry) => entry.status === "missing").length;
  const weightedScore = items.reduce((sum, entry) => {
    if (entry.status === "ready") return sum + 1;
    if (entry.status === "watch") return sum + 0.5;
    return sum;
  }, 0);

  return {
    score: Math.round((weightedScore / items.length) * 100),
    ready,
    watch,
    missing,
    total: items.length,
    items,
  };
}

async function listRecentScheduledJobRuns(): Promise<ScheduledJobRunForReadiness[]> {
  return getPrisma().scheduledJobRun.findMany({
    orderBy: { createdAt: "desc" },
    take: 60,
    select: {
      profile: true,
      jobId: true,
      status: true,
      error: true,
      createdAt: true,
    },
  }).catch(() => []);
}

async function listRecentDiscordRestLogs(): Promise<DiscordRestLogForReadiness[]> {
  const since = new Date(Date.now() - DISCORD_REST_FRESH_HOURS * 60 * 60 * 1000);
  return getPrisma().discordRestLog.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 80,
    select: {
      routeKey: true,
      status: true,
      statusCode: true,
      rateLimited: true,
      retryCount: true,
      error: true,
      createdAt: true,
    },
  }).catch(() => []);
}

async function listRecentStripeWebhookLogs(): Promise<StripeWebhookLogForReadiness[]> {
  const since = new Date(Date.now() - STRIPE_WEBHOOK_FRESH_HOURS * 60 * 60 * 1000);
  return getPrisma().stripeWebhookLog.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 80,
    select: {
      eventType: true,
      status: true,
      statusCode: true,
      error: true,
      createdAt: true,
    },
  }).catch(() => []);
}

function discordRestHistoryStatus(logs: DiscordRestLogForReadiness[]): {
  status: LaunchReadinessStatus;
  detail: string;
  action?: string;
} {
  if (logs.length === 0) {
    return {
      status: "watch",
      detail: "No Discord REST telemetry has been recorded in the last 24 hours.",
      action: "Run production delivery, counter, or Audit Log jobs and monitor DiscordRestLog records.",
    };
  }

  const failures = logs.filter((log) => log.status === "failed");
  const rateLimited = logs.filter((log) => log.rateLimited);
  const retried = logs.filter((log) => log.retryCount > 0);
  if (failures.length > 0 || rateLimited.length > 0) {
    const latest = failures[0] ?? rateLimited[0];
    return {
      status: "watch",
      detail: `${logs.length} Discord REST calls logged in 24h; ${failures.length} failed, ${rateLimited.length} rate-limited, ${retried.length} retried. Latest issue: ${latest.routeKey} HTTP ${latest.statusCode} at ${latest.createdAt.toLocaleString("ja-JP")}.`,
      action: "Inspect DiscordRestLog for repeated buckets/routes and add queue pacing if rate limits persist.",
    };
  }

  return {
    status: "ready",
    detail: `${logs.length} Discord REST calls logged in 24h; 0 failed, 0 rate-limited, ${retried.length} retried.`,
  };
}

function stripeWebhookHistoryStatus(logs: StripeWebhookLogForReadiness[]): {
  status: LaunchReadinessStatus;
  detail: string;
  action?: string;
} {
  if (logs.length === 0) {
    return {
      status: "watch",
      detail: "No Stripe webhook telemetry has been recorded in the last 24 hours.",
      action: "Complete a Stripe checkout or send a signed Stripe webhook test event, then monitor StripeWebhookLog records.",
    };
  }

  const failures = logs.filter((log) => log.status === "failed" || log.statusCode >= 400);
  const processed = logs.filter((log) => log.status === "processed");
  if (failures.length > 0) {
    const latest = failures[0];
    return {
      status: "watch",
      detail: `${logs.length} Stripe webhook events logged in 24h; ${processed.length} processed, ${failures.length} failed. Latest issue: ${latest.eventType} HTTP ${latest.statusCode} at ${latest.createdAt.toLocaleString("ja-JP")}${latest.error ? ` (${latest.error})` : ""}.`,
      action: "Inspect StripeWebhookLog, Stripe dashboard delivery attempts, and webhook signing secret configuration.",
    };
  }

  return {
    status: "ready",
    detail: `${logs.length} Stripe webhook events logged in 24h; ${processed.length} processed, 0 failed.`,
  };
}

function scheduledJobHistoryStatus(runs: ScheduledJobRunForReadiness[]): {
  status: LaunchReadinessStatus;
  detail: string;
  action?: string;
} {
  const frequent = latestRunForProfiles(runs, ["frequent", "all"]);
  const maintenance = latestRunForProfiles(runs, ["maintenance", "all"]);
  const latestFailed = latestRunsByJob(runs).find((run) => run.status === "failed");
  const frequentFresh = isFresh(frequent, FREQUENT_JOB_FRESH_HOURS);
  const maintenanceFresh = isFresh(maintenance, MAINTENANCE_JOB_FRESH_HOURS);

  if (!frequent && !maintenance) {
    return {
      status: "watch",
      detail: "No scheduled job run history has been recorded yet.",
      action: "Schedule pnpm jobs:run for frequent work and pnpm jobs:maintenance for rollups/audit backfill.",
    };
  }

  if (latestFailed) {
    return {
      status: "watch",
      detail: `Latest scheduled job failure: ${latestFailed.jobId} at ${latestFailed.createdAt.toLocaleString("ja-JP")}${latestFailed.error ? ` (${latestFailed.error})` : ""}.`,
      action: "Inspect scheduled job logs and rerun the failed job profile.",
    };
  }

  if (frequentFresh && maintenanceFresh) {
    return {
      status: "ready",
      detail: `Frequent jobs last ran ${frequent!.createdAt.toLocaleString("ja-JP")}; maintenance last ran ${maintenance!.createdAt.toLocaleString("ja-JP")}.`,
    };
  }

  return {
    status: "watch",
    detail: [
      frequent ? `Frequent last ran ${frequent.createdAt.toLocaleString("ja-JP")}` : "Frequent jobs have not run",
      maintenance ? `maintenance last ran ${maintenance.createdAt.toLocaleString("ja-JP")}` : "maintenance jobs have not run",
    ].join("; "),
    action: "Schedule pnpm jobs:run every 5-15 minutes and pnpm jobs:maintenance hourly or every few hours.",
  };
}

function latestRunForProfiles(runs: ScheduledJobRunForReadiness[], profiles: string[]) {
  return runs.find((run) => profiles.includes(run.profile));
}

function latestRunsByJob(runs: ScheduledJobRunForReadiness[]) {
  const seen = new Set<string>();
  const latest: ScheduledJobRunForReadiness[] = [];
  for (const run of runs) {
    if (seen.has(run.jobId)) continue;
    seen.add(run.jobId);
    latest.push(run);
  }
  return latest;
}

function isFresh(run: ScheduledJobRunForReadiness | undefined, maxAgeHours: number) {
  if (!run) return false;
  return run.createdAt.getTime() >= Date.now() - maxAgeHours * 60 * 60 * 1000;
}
