import { getPrisma } from "@/lib/prisma";

const DISCORD_API_BASE = "https://discord.com/api/v10";
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_MAX_RETRY_AFTER_MS = 30_000;
const DEFAULT_BACKOFF_MS = 500;
const PACING_LOOKBACK_MS = 5 * 60_000;

export type DiscordMessageResponse = {
  id?: string;
  message?: string;
};

export type DiscordAuditLogPayload = {
  audit_log_entries?: Array<{
    id: string;
    action_type: number;
    user_id?: string | null;
    target_id?: string | null;
    reason?: string | null;
  }>;
};

type DiscordApiRequestOptions = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  query?: URLSearchParams;
  maxRetries?: number;
  maxRetryAfterMs?: number;
  routeKey?: string;
  targetType?: string;
  targetId?: string;
};

type DiscordErrorPayload = {
  message?: string;
  retry_after?: number;
  global?: boolean;
  code?: number;
};

export class DiscordApiError extends Error {
  status: number;
  retryAfterMs?: number;
  global?: boolean;
  code?: number;

  constructor(message: string, input: { status: number; retryAfterMs?: number; global?: boolean; code?: number }) {
    super(message);
    this.name = "DiscordApiError";
    this.status = input.status;
    this.retryAfterMs = input.retryAfterMs;
    this.global = input.global;
    this.code = input.code;
  }
}

export async function discordApiRequest<T>(
  token: string,
  path: string,
  options: DiscordApiRequestOptions = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const maxRetryAfterMs = options.maxRetryAfterMs ?? DEFAULT_MAX_RETRY_AFTER_MS;
  const startedAt = Date.now();
  const pacingDelayMs = await discordRestPacingDelay(options, maxRetryAfterMs);
  if (pacingDelayMs > 0) await sleep(pacingDelayMs);
  let retryCount = 0;
  let rateLimited = false;
  let globalRateLimit = false;
  let lastRetryAfterMs: number | undefined;
  let lastBucket: string | undefined;

  while (true) {
    let response: Response;
    try {
      response = await fetch(discordUrl(path, options.query), {
        method,
        headers: requestHeaders(token, options.body),
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch (error) {
      if (retryCount < maxRetries) {
        await sleep(backoffMs(retryCount));
        retryCount += 1;
        continue;
      }
      const reason = error instanceof Error ? error.message : "network_error";
      await recordDiscordRestLog({
        options,
        method,
        status: "failed",
        statusCode: 0,
        retryCount,
        rateLimited,
        globalRateLimit,
        retryAfterMs: lastRetryAfterMs,
        pacingDelayMs,
        bucket: lastBucket,
        durationMs: Date.now() - startedAt,
        error: reason,
      });
      throw new DiscordApiError(reason, { status: 0 });
    }

    const payload = await parseDiscordPayload(response);
    const bucket = response.headers.get("x-ratelimit-bucket") ?? undefined;
    if (bucket) lastBucket = bucket;

    if (response.ok) {
      await recordDiscordRestLog({
        options,
        method,
        status: "completed",
        statusCode: response.status,
        retryCount,
        rateLimited,
        globalRateLimit,
        retryAfterMs: lastRetryAfterMs,
        pacingDelayMs,
        bucket: lastBucket,
        durationMs: Date.now() - startedAt,
      });
      return payload as T;
    }

    const retryAfterMs = retryAfterFromResponse(response, payload);
    if (response.status === 429) rateLimited = true;
    if (typeof payload.global === "boolean" && payload.global) globalRateLimit = true;
    if (retryAfterMs !== undefined) lastRetryAfterMs = retryAfterMs;
    const retryable = isRetryableDiscordResponse(response.status);
    if (retryable && retryCount < maxRetries) {
      const waitMs = retryAfterMs ?? backoffMs(retryCount);
      if (waitMs <= maxRetryAfterMs) {
        await sleep(waitMs);
        retryCount += 1;
        continue;
      }
    }

    const message = errorMessage(response, payload, retryAfterMs);
    await recordDiscordRestLog({
      options,
      method,
      status: "failed",
      statusCode: response.status,
      retryCount,
      rateLimited,
      globalRateLimit,
      retryAfterMs,
      pacingDelayMs,
      bucket: lastBucket,
      durationMs: Date.now() - startedAt,
      error: message,
    });

    throw new DiscordApiError(message, {
      status: response.status,
      retryAfterMs,
      global: typeof payload.global === "boolean" ? payload.global : undefined,
      code: typeof payload.code === "number" ? payload.code : undefined,
    });
  }
}

export function postDiscordChannelMessage(token: string, channelId: string, body: unknown) {
  return discordApiRequest<DiscordMessageResponse>(token, `/channels/${channelId}/messages`, {
    method: "POST",
    body,
    routeKey: "POST /channels/:channelId/messages",
    targetType: "channel",
    targetId: channelId,
  });
}

export function patchDiscordChannel(token: string, channelId: string, body: unknown) {
  return discordApiRequest<unknown>(token, `/channels/${channelId}`, {
    method: "PATCH",
    body,
    routeKey: "PATCH /channels/:channelId",
    targetType: "channel",
    targetId: channelId,
  });
}

export function getDiscordGuildAuditLog(token: string, guildId: string, query: URLSearchParams) {
  return discordApiRequest<DiscordAuditLogPayload>(token, `/guilds/${guildId}/audit-logs`, {
    method: "GET",
    query,
    routeKey: "GET /guilds/:guildId/audit-logs",
    targetType: "guild",
    targetId: guildId,
  });
}

function discordUrl(path: string, query?: URLSearchParams) {
  const url = new URL(path.startsWith("http") ? path : `${DISCORD_API_BASE}${path.startsWith("/") ? path : `/${path}`}`);
  if (query) {
    for (const [key, value] of query) {
      url.searchParams.set(key, value);
    }
  }
  return url;
}

function requestHeaders(token: string, body: unknown) {
  const headers: Record<string, string> = {
    Authorization: `Bot ${token}`,
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return headers;
}

async function parseDiscordPayload(response: Response): Promise<DiscordErrorPayload & Record<string, unknown>> {
  if (response.status === 204) return {};
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    const text = await response.text().catch(() => "");
    return text ? { message: text } : {};
  }
  return response.json().catch(() => ({}));
}

function isRetryableDiscordResponse(status: number) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function retryAfterFromResponse(response: Response, payload: DiscordErrorPayload) {
  return firstRetryAfterMs(
    secondsHeader(response.headers.get("retry-after")),
    secondsHeader(response.headers.get("x-ratelimit-reset-after")),
    secondsValue(payload.retry_after),
  );
}

function firstRetryAfterMs(...values: Array<number | undefined>) {
  return values.find((value): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0);
}

function secondsHeader(value: string | null) {
  if (!value) return undefined;
  return secondsValue(Number(value));
}

function secondsValue(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? Math.ceil(value * 1000) : undefined;
}

function backoffMs(attempt: number) {
  const jitter = Math.floor(Math.random() * 100);
  return DEFAULT_BACKOFF_MS * 2 ** attempt + jitter;
}

async function recordDiscordRestLog(input: {
  options: DiscordApiRequestOptions;
  method: string;
  status: "completed" | "failed";
  statusCode: number;
  retryCount: number;
  rateLimited: boolean;
  globalRateLimit: boolean;
  retryAfterMs?: number;
  pacingDelayMs: number;
  bucket?: string;
  durationMs: number;
  error?: string;
}) {
  await getPrisma().discordRestLog.create({
    data: {
      routeKey: input.options.routeKey ?? "unknown",
      method: input.method,
      targetType: input.options.targetType,
      targetId: input.options.targetId,
      status: input.status,
      statusCode: input.statusCode,
      retryCount: input.retryCount,
      rateLimited: input.rateLimited,
      globalRateLimit: input.globalRateLimit,
      retryAfterMs: input.retryAfterMs,
      pacingDelayMs: input.pacingDelayMs,
      bucket: input.bucket,
      durationMs: input.durationMs,
      error: input.error,
    },
  }).catch(() => undefined);
}

async function discordRestPacingDelay(options: DiscordApiRequestOptions, maxRetryAfterMs: number) {
  if (process.env.DISCORD_REST_PACING === "false") return 0;
  const routeKey = options.routeKey;
  const targetType = options.targetType;
  const targetId = options.targetId;
  const since = new Date(Date.now() - PACING_LOOKBACK_MS);

  const recent = await getPrisma().discordRestLog.findFirst({
    where: {
      rateLimited: true,
      retryAfterMs: { not: null },
      createdAt: { gte: since },
      OR: [
        { globalRateLimit: true },
        routeKey ? { routeKey } : undefined,
        targetType && targetId ? { targetType, targetId } : undefined,
      ].filter((clause): clause is NonNullable<typeof clause> => Boolean(clause)),
    },
    orderBy: { createdAt: "desc" },
    select: {
      retryAfterMs: true,
      createdAt: true,
    },
  }).catch(() => null);

  if (!recent?.retryAfterMs) return 0;
  const elapsedMs = Date.now() - recent.createdAt.getTime();
  const remainingMs = Math.max(0, recent.retryAfterMs - elapsedMs);
  return remainingMs > maxRetryAfterMs ? 0 : remainingMs;
}

function errorMessage(response: Response, payload: DiscordErrorPayload, retryAfterMs?: number) {
  const base = payload.message ?? `Discord API ${response.status}`;
  const retry = retryAfterMs ? ` retry_after=${retryAfterMs}ms` : "";
  return `${base} (HTTP ${response.status}${retry})`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
