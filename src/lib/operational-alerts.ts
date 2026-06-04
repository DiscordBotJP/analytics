import { getOperationalHealth } from "@/lib/operational-health";
import { getPrisma } from "@/lib/prisma";

export type OperationalAlertSeverity = "info" | "warning" | "critical";

export type OperationalAlert = {
  id: string;
  severity: OperationalAlertSeverity;
  title: string;
  detail: string;
  action?: string;
};

export type OperationalAlertDelivery = {
  status: "sent" | "skipped" | "failed";
  reason?: string;
  statusCode?: number;
  error?: string;
};

export type OperationalAlertReport = {
  generatedAt: string;
  windowMinutes: number;
  alertCount: number;
  critical: number;
  warning: number;
  info: number;
  delivery: OperationalAlertDelivery;
  alerts: OperationalAlert[];
};

type OperationalAlertInput = {
  windowMinutes?: number;
  discordFailureThreshold?: number;
  discordRateLimitThreshold?: number;
  stripeFailureThreshold?: number;
  slowJobMs?: number;
};

type RecentScheduledJobRun = {
  jobId: string;
  label: string;
  status: string;
  durationMs: number;
  error: string | null;
  createdAt: Date;
};

type RecentDiscordRestLog = {
  routeKey: string;
  status: string;
  statusCode: number;
  rateLimited: boolean;
  retryCount: number;
  bucket: string | null;
  error: string | null;
  createdAt: Date;
};

type RecentStripeWebhookLog = {
  eventType: string;
  status: string;
  statusCode: number;
  error: string | null;
  createdAt: Date;
};

const DEFAULT_WINDOW_MINUTES = 60;
const DEFAULT_DISCORD_FAILURE_THRESHOLD = 3;
const DEFAULT_DISCORD_RATE_LIMIT_THRESHOLD = 5;
const DEFAULT_STRIPE_FAILURE_THRESHOLD = 1;
const DEFAULT_SLOW_JOB_MS = 10 * 60_000;

export async function sendOperationalAlerts(input: OperationalAlertInput = {}): Promise<OperationalAlertReport> {
  const report = await buildOperationalAlertReport(input);
  const delivery = await deliverOperationalAlerts(report);
  return { ...report, delivery };
}

export async function buildOperationalAlertReport(input: OperationalAlertInput = {}): Promise<OperationalAlertReport> {
  const windowMinutes = positiveNumber(input.windowMinutes, "OPS_ALERT_WINDOW_MINUTES", DEFAULT_WINDOW_MINUTES);
  const discordFailureThreshold = positiveNumber(
    input.discordFailureThreshold,
    "OPS_ALERT_DISCORD_FAILURE_THRESHOLD",
    DEFAULT_DISCORD_FAILURE_THRESHOLD,
  );
  const discordRateLimitThreshold = positiveNumber(
    input.discordRateLimitThreshold,
    "OPS_ALERT_DISCORD_RATE_LIMIT_THRESHOLD",
    DEFAULT_DISCORD_RATE_LIMIT_THRESHOLD,
  );
  const stripeFailureThreshold = positiveNumber(
    input.stripeFailureThreshold,
    "OPS_ALERT_STRIPE_FAILURE_THRESHOLD",
    DEFAULT_STRIPE_FAILURE_THRESHOLD,
  );
  const slowJobMs = positiveNumber(input.slowJobMs, "OPS_ALERT_SLOW_JOB_MS", DEFAULT_SLOW_JOB_MS);
  const since = new Date(Date.now() - windowMinutes * 60_000);
  const [health, scheduledJobRuns, discordRestLogs, stripeWebhookLogs] = await Promise.all([
    getOperationalHealth({ strict: true }),
    listRecentScheduledJobRuns(since),
    listRecentDiscordRestLogs(since),
    listRecentStripeWebhookLogs(since),
  ]);
  const alerts: OperationalAlert[] = [];

  for (const check of health.checks) {
    if (check.status === "healthy") continue;
    alerts.push({
      id: `health_${check.id}`,
      severity: check.status === "unhealthy" ? "critical" : "warning",
      title: check.label,
      detail: check.detail,
      action: check.action,
    });
  }

  const failedJobs = scheduledJobRuns.filter((run) => run.status === "failed");
  if (failedJobs.length > 0) {
    const latest = failedJobs[0];
    alerts.push({
      id: "scheduled_job_failures",
      severity: "critical",
      title: "Scheduled job failures",
      detail: `${failedJobs.length} scheduled jobs failed in the last ${windowMinutes} minutes. Latest: ${latest.label} at ${latest.createdAt.toLocaleString("ja-JP")}${latest.error ? ` (${latest.error})` : ""}.`,
      action: "Inspect scheduled worker logs and rerun the failed profile after fixing the cause.",
    });
  }

  const slowJobs = scheduledJobRuns.filter((run) => run.durationMs >= slowJobMs);
  if (slowJobs.length > 0) {
    const latest = slowJobs[0];
    alerts.push({
      id: "scheduled_job_slow_runs",
      severity: "warning",
      title: "Slow scheduled jobs",
      detail: `${slowJobs.length} scheduled jobs exceeded ${Math.round(slowJobMs / 1000)}s in the last ${windowMinutes} minutes. Latest: ${latest.label} took ${latest.durationMs}ms.`,
      action: "Check queue size, database latency, and Discord API delivery latency before increasing customer traffic.",
    });
  }

  const failedDiscordCalls = discordRestLogs.filter((log) => log.status === "failed" || log.statusCode >= 500);
  if (failedDiscordCalls.length >= discordFailureThreshold) {
    const latest = failedDiscordCalls[0];
    alerts.push({
      id: "discord_rest_failures",
      severity: "critical",
      title: "Discord REST failures",
      detail: `${failedDiscordCalls.length} Discord REST failures/5xx responses in the last ${windowMinutes} minutes. Latest: ${latest.routeKey} HTTP ${latest.statusCode} at ${latest.createdAt.toLocaleString("ja-JP")}${latest.error ? ` (${latest.error})` : ""}.`,
      action: "Inspect DiscordRestLog by route, bucket, and target; pause high-volume delivery if failures are concentrated.",
    });
  }

  const rateLimitedDiscordCalls = discordRestLogs.filter((log) => log.rateLimited || log.statusCode === 429);
  if (rateLimitedDiscordCalls.length >= discordRateLimitThreshold) {
    const latest = rateLimitedDiscordCalls[0];
    alerts.push({
      id: "discord_rest_rate_limits",
      severity: "warning",
      title: "Discord REST rate limits",
      detail: `${rateLimitedDiscordCalls.length} Discord REST 429/rate-limit responses in the last ${windowMinutes} minutes. Latest: ${latest.routeKey}${latest.bucket ? ` bucket ${latest.bucket}` : ""} at ${latest.createdAt.toLocaleString("ja-JP")}.`,
      action: "Inspect route/bucket concentration and add Redis or queue-level bucket coordination if multiple workers are active.",
    });
  }

  const failedStripeWebhooks = stripeWebhookLogs.filter((log) => log.status === "failed" || log.statusCode >= 400);
  if (failedStripeWebhooks.length >= stripeFailureThreshold) {
    const latest = failedStripeWebhooks[0];
    alerts.push({
      id: "stripe_webhook_failures",
      severity: "critical",
      title: "Stripe webhook failures",
      detail: `${failedStripeWebhooks.length} Stripe webhook failures in the last ${windowMinutes} minutes. Latest: ${latest.eventType} HTTP ${latest.statusCode} at ${latest.createdAt.toLocaleString("ja-JP")}${latest.error ? ` (${latest.error})` : ""}.`,
      action: "Inspect StripeWebhookLog, Stripe dashboard delivery attempts, endpoint URL, and STRIPE_WEBHOOK_SECRET.",
    });
  }

  const critical = alerts.filter((alert) => alert.severity === "critical").length;
  const warning = alerts.filter((alert) => alert.severity === "warning").length;
  const info = alerts.filter((alert) => alert.severity === "info").length;

  return {
    generatedAt: new Date().toISOString(),
    windowMinutes,
    alertCount: alerts.length,
    critical,
    warning,
    info,
    delivery: { status: "skipped", reason: "not_attempted" },
    alerts,
  };
}

async function listRecentScheduledJobRuns(since: Date): Promise<RecentScheduledJobRun[]> {
  return getPrisma().scheduledJobRun.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      jobId: true,
      label: true,
      status: true,
      durationMs: true,
      error: true,
      createdAt: true,
    },
  }).catch(() => []);
}

async function listRecentDiscordRestLogs(since: Date): Promise<RecentDiscordRestLog[]> {
  return getPrisma().discordRestLog.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      routeKey: true,
      status: true,
      statusCode: true,
      rateLimited: true,
      retryCount: true,
      bucket: true,
      error: true,
      createdAt: true,
    },
  }).catch(() => []);
}

async function listRecentStripeWebhookLogs(since: Date): Promise<RecentStripeWebhookLog[]> {
  return getPrisma().stripeWebhookLog.findMany({
    where: { createdAt: { gte: since } },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      eventType: true,
      status: true,
      statusCode: true,
      error: true,
      createdAt: true,
    },
  }).catch(() => []);
}

async function deliverOperationalAlerts(report: OperationalAlertReport): Promise<OperationalAlertDelivery> {
  if (report.alertCount === 0) return { status: "skipped", reason: "no_alerts" };
  const webhookUrl = process.env.OPS_ALERT_WEBHOOK_URL?.trim();
  if (!webhookUrl) return { status: "skipped", reason: "missing_webhook" };

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(discordWebhookPayload(report)),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return {
        status: "failed",
        statusCode: response.status,
        error: text ? truncate(text, 200) : `HTTP ${response.status}`,
      };
    }

    return { status: "sent", statusCode: response.status };
  } catch (error) {
    return {
      status: "failed",
      error: error instanceof Error ? error.message : "unknown_delivery_error",
    };
  }
}

function discordWebhookPayload(report: OperationalAlertReport) {
  const color = report.critical > 0 ? 0xe11d48 : report.warning > 0 ? 0xf59e0b : 0x14b8a6;
  const fields = report.alerts.slice(0, 10).map((alert) => ({
    name: truncate(`[${alert.severity.toUpperCase()}] ${alert.title}`, 256),
    value: truncate([alert.detail, alert.action ? `Action: ${alert.action}` : undefined].filter(Boolean).join("\n"), 1024),
    inline: false,
  }));

  if (report.alerts.length > fields.length) {
    fields.push({
      name: "More alerts",
      value: `${report.alerts.length - fields.length} additional alerts are available in the job JSON output.`,
      inline: false,
    });
  }

  return {
    username: "DiscordBotJp Analytics Ops",
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: `${report.alertCount} operational alert${report.alertCount === 1 ? "" : "s"}`,
        description: `Window ${report.windowMinutes}m · critical ${report.critical} · warning ${report.warning} · info ${report.info}`,
        color,
        fields,
        timestamp: report.generatedAt,
      },
    ],
  };
}

function positiveNumber(value: number | undefined, envName: string, fallback: number) {
  const candidate = value ?? Number(process.env[envName]);
  return Number.isFinite(candidate) && candidate > 0 ? candidate : fallback;
}

function truncate(value: string, maxLength: number) {
  return value.length <= maxLength ? value : `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}
