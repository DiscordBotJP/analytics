import { getLaunchReadiness, type LaunchReadiness, type LaunchReadinessItem } from "@/lib/launch-readiness";
import { getPrisma } from "@/lib/prisma";

export type OperationalHealthStatus = "healthy" | "degraded" | "unhealthy";

export type OperationalHealthCheck = {
  id: string;
  label: string;
  status: OperationalHealthStatus;
  detail: string;
  action?: string;
};

export type OperationalHealth = {
  ok: boolean;
  service: string;
  status: OperationalHealthStatus;
  database: OperationalHealthStatus;
  latencyMs: number;
  strict: boolean;
  checks: OperationalHealthCheck[];
  launchReadiness?: {
    score: number;
    ready: number;
    watch: number;
    missing: number;
    total: number;
  };
  configured: {
    discordOAuth: boolean;
    discordBot: boolean;
    stripe: boolean;
  };
};

type OperationalHealthOptions = {
  strict?: boolean;
};

const SERVICE_NAME = "discordbotjp-analytics";

export async function getOperationalHealth(options: OperationalHealthOptions = {}): Promise<OperationalHealth> {
  const startedAt = Date.now();
  const strict = options.strict ?? process.env.STRICT_HEALTH_CHECK === "true";

  try {
    await getPrisma().discordGuild.findFirst({ select: { id: true } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown database error";
    return {
      ok: false,
      service: SERVICE_NAME,
      status: "unhealthy",
      database: "unhealthy",
      latencyMs: Date.now() - startedAt,
      strict,
      checks: [
        {
          id: "database",
          label: "Database",
          status: "unhealthy",
          detail: message,
          action: "Restore database connectivity before serving analytics or billing traffic.",
        },
      ],
      configured: configuredServices(),
    };
  }

  const launchReadiness = await getLaunchReadiness();
  const checks = buildHealthChecks(launchReadiness);
  const status = overallStatus(checks);

  return {
    ok: status === "healthy" || (!strict && status === "degraded"),
    service: SERVICE_NAME,
    status,
    database: "healthy",
    latencyMs: Date.now() - startedAt,
    strict,
    checks,
    launchReadiness: {
      score: launchReadiness.score,
      ready: launchReadiness.ready,
      watch: launchReadiness.watch,
      missing: launchReadiness.missing,
      total: launchReadiness.total,
    },
    configured: configuredServices(),
  };
}

export function operationalHealthHttpStatus(health: OperationalHealth) {
  return health.ok ? 200 : 503;
}

function buildHealthChecks(readiness: LaunchReadiness): OperationalHealthCheck[] {
  const scheduledJobs = readiness.items.find((item) => item.id === "scheduled_jobs");
  const discordRest = readiness.items.find((item) => item.id === "discord_rest_telemetry");
  const stripeWebhook = readiness.items.find((item) => item.id === "stripe_webhook_telemetry");

  return [
    {
      id: "database",
      label: "Database",
      status: "healthy",
      detail: "Database connectivity check succeeded.",
    },
    {
      id: "launch_readiness",
      label: "Launch readiness",
      status: readiness.missing > 0 || readiness.watch > 0 ? "degraded" : "healthy",
      detail: `${readiness.ready}/${readiness.total} launch checks ready; ${readiness.watch} watch, ${readiness.missing} missing.`,
      action:
        readiness.missing > 0
          ? "Resolve Missing launch readiness items before paid production launch."
          : readiness.watch > 0
            ? "Review Watch launch readiness items before increasing customer traffic."
            : undefined,
    },
    readinessItemToHealthCheck(scheduledJobs, "scheduled_jobs", "Scheduled jobs"),
    readinessItemToHealthCheck(discordRest, "discord_rest_telemetry", "Discord REST telemetry"),
    readinessItemToHealthCheck(stripeWebhook, "stripe_webhook_telemetry", "Stripe webhook telemetry"),
  ];
}

function readinessItemToHealthCheck(
  item: LaunchReadinessItem | undefined,
  id: string,
  label: string,
): OperationalHealthCheck {
  if (!item) {
    return {
      id,
      label,
      status: "degraded",
      detail: `${label} launch readiness item is unavailable.`,
      action: "Inspect Launch Readiness output.",
    };
  }

  return {
    id: item.id,
    label: item.label,
    status: item.status === "ready" ? "healthy" : item.status === "watch" ? "degraded" : "unhealthy",
    detail: item.detail,
    action: item.action,
  };
}

function overallStatus(checks: OperationalHealthCheck[]): OperationalHealthStatus {
  if (checks.some((check) => check.status === "unhealthy")) return "unhealthy";
  if (checks.some((check) => check.status === "degraded")) return "degraded";
  return "healthy";
}

function configuredServices() {
  return {
    discordOAuth: Boolean(process.env.DISCORD_CLIENT_ID && process.env.DISCORD_CLIENT_SECRET),
    discordBot: Boolean(process.env.DISCORD_BOT_TOKEN),
    stripe: Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET),
  };
}
