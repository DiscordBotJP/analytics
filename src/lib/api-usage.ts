import type { ApiUsageLog } from "@prisma/client";
import type { ApiAuthResult } from "@/lib/api-auth";
import { getPrisma } from "@/lib/prisma";

export const API_RATE_LIMIT_WINDOW_SECONDS = 60;

export type ApiUsageRoute = "metrics" | "export" | "retention-risks" | "events";

export type ApiUsageLogWithToken = ApiUsageLog & {
  token: { name: string; tokenPrefix: string } | null;
};

export type ApiRateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
  retryAfterSeconds: number;
};

export async function checkApiRateLimitForAuth(auth: ApiAuthResult, guildId: string): Promise<ApiRateLimitDecision | null> {
  if (!auth.ok || auth.actor !== "token") return null;

  const prisma = getPrisma();
  const limit = auth.apiRequestsPerMinute;
  const now = new Date();
  const windowStart = new Date(now.getTime() - API_RATE_LIMIT_WINDOW_SECONDS * 1000);

  if (limit <= 0) {
    return {
      allowed: false,
      limit,
      remaining: 0,
      resetAt: new Date(now.getTime() + API_RATE_LIMIT_WINDOW_SECONDS * 1000),
      retryAfterSeconds: API_RATE_LIMIT_WINDOW_SECONDS,
    };
  }

  const where = {
    guildId,
    tokenId: auth.tokenId,
    rateLimited: false,
    createdAt: { gte: windowStart },
  };
  const [used, oldest] = await Promise.all([
    prisma.apiUsageLog.count({ where }),
    prisma.apiUsageLog.findFirst({
      where,
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
  ]);
  const resetAt = oldest
    ? new Date(oldest.createdAt.getTime() + API_RATE_LIMIT_WINDOW_SECONDS * 1000)
    : new Date(now.getTime() + API_RATE_LIMIT_WINDOW_SECONDS * 1000);
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000));
  const remaining = Math.max(0, limit - used - 1);

  if (used >= limit) {
    return { allowed: false, limit, remaining: 0, resetAt, retryAfterSeconds };
  }

  return { allowed: true, limit, remaining, resetAt, retryAfterSeconds };
}

export async function recordApiUsageForAuth(
  auth: ApiAuthResult,
  input: {
    guildId: string;
    route: ApiUsageRoute;
    method?: string;
    statusCode: number;
    windowDays?: number;
    exportKind?: string;
    rateLimited?: boolean;
  },
) {
  if (!auth.ok || auth.actor !== "token") return;

  const prisma = getPrisma();
  await prisma.apiUsageLog.create({
    data: {
      guildId: input.guildId,
      tokenId: auth.tokenId,
      route: input.route,
      method: input.method ?? "GET",
      statusCode: input.statusCode,
      windowDays: input.windowDays,
      exportKind: input.exportKind,
      rateLimited: input.rateLimited ?? false,
    },
  });
}

export async function listGuildApiUsageLogs(guildId: string, take = 8) {
  const prisma = getPrisma();
  return prisma.apiUsageLog.findMany({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    take,
    include: {
      token: {
        select: {
          name: true,
          tokenPrefix: true,
        },
      },
    },
  });
}

export function apiRateLimitHeaders(decision: ApiRateLimitDecision | null): Record<string, string> {
  if (!decision) return {};
  const headers: Record<string, string> = {
    "x-ratelimit-limit": String(decision.limit),
    "x-ratelimit-remaining": String(decision.remaining),
    "x-ratelimit-reset": String(Math.ceil(decision.resetAt.getTime() / 1000)),
  };

  if (!decision.allowed) {
    headers["retry-after"] = String(decision.retryAfterSeconds);
  }

  return headers;
}

export function summarizeApiUsageLog(log: ApiUsageLogWithToken) {
  return {
    routeLabel: routeLabel(log.route),
    tokenLabel: log.token ? `${log.token.name} (${maskToken(log.token.tokenPrefix)})` : "Deleted token",
    statusLabel: log.rateLimited ? "Rate limited" : `HTTP ${log.statusCode}`,
    detailLabel: detailLabel(log),
  };
}

function routeLabel(route: string) {
  if (route === "metrics") return "Metrics API";
  if (route === "export") return "CSV export API";
  if (route === "retention-risks") return "Retention risks API";
  if (route === "events") return "Event Explorer API";
  return route;
}

function detailLabel(log: Pick<ApiUsageLog, "windowDays" | "exportKind">) {
  const parts = [];
  if (log.windowDays) parts.push(`${log.windowDays}d`);
  if (log.exportKind) parts.push(log.exportKind);
  return parts.length > 0 ? parts.join(" · ") : "default window";
}

function maskToken(prefix: string) {
  return `djpa_${prefix}_...`;
}
