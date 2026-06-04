import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizeGuildRequest } from "@/lib/api-auth";
import { apiRateLimitHeaders, checkApiRateLimitForAuth, recordApiUsageForAuth } from "@/lib/api-usage";
import { EVENT_EXPLORER_KINDS, getGuildEventExplorer } from "@/lib/event-explorer";

const querySchema = z.object({
  kind: z.enum(EVENT_EXPLORER_KINDS).default("all"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.string().datetime().optional(),
  userId: z.string().max(120).optional(),
  channelId: z.string().max(120).optional(),
  q: z.string().max(120).optional(),
});

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ guildId: string }> },
) {
  const { guildId } = await params;
  const auth = await authorizeGuildRequest(request, guildId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const query = querySchema.parse({
    kind: request.nextUrl.searchParams.get("kind") ?? undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
    before: request.nextUrl.searchParams.get("before") ?? undefined,
    userId: request.nextUrl.searchParams.get("userId") ?? undefined,
    channelId: request.nextUrl.searchParams.get("channelId") ?? undefined,
    q: request.nextUrl.searchParams.get("q") ?? undefined,
  });
  const rateLimit = await checkApiRateLimitForAuth(auth, guildId);
  if (rateLimit && !rateLimit.allowed) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "events",
      statusCode: 429,
      exportKind: query.kind,
      rateLimited: true,
    });
    return NextResponse.json(
      { error: "API rate limit exceeded" },
      { status: 429, headers: apiRateLimitHeaders(rateLimit) },
    );
  }

  const report = await getGuildEventExplorer(guildId, {
    kind: query.kind,
    limit: query.limit,
    before: query.before ? new Date(query.before) : undefined,
    userId: query.userId,
    channelId: query.channelId,
    q: query.q,
  });

  if (!report) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "events",
      statusCode: 404,
      exportKind: query.kind,
    });
    return NextResponse.json({ error: "Guild not found" }, { status: 404, headers: apiRateLimitHeaders(rateLimit) });
  }

  if (!report.allowed) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "events",
      statusCode: 402,
      exportKind: query.kind,
    });
    return NextResponse.json(
      { error: "Event Explorer requires Business plan" },
      { status: 402, headers: apiRateLimitHeaders(rateLimit) },
    );
  }

  await recordApiUsageForAuth(auth, {
    guildId,
    route: "events",
    statusCode: 200,
    exportKind: query.kind,
  });

  return NextResponse.json(report, { headers: apiRateLimitHeaders(rateLimit) });
}
