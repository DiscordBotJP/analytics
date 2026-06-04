import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizeGuildRequest } from "@/lib/api-auth";
import { redactAnalyticsForPlan } from "@/lib/analytics-access";
import { getGuildAnalytics } from "@/lib/analytics";
import { hasAnalyticsFilters, parseAnalyticsFilters } from "@/lib/analytics-filters";
import { apiRateLimitHeaders, checkApiRateLimitForAuth, recordApiUsageForAuth } from "@/lib/api-usage";
import { buildSegmentComparison } from "@/lib/segment-comparisons";

const querySchema = z.object({
  days: z.coerce.number().int().min(7).max(1095).default(30),
  compare: z.enum(["baseline"]).optional(),
  roleId: z.string().max(100).optional(),
  channelId: z.string().max(100).optional(),
  inviteCode: z.string().max(64).optional(),
  campaignId: z.string().max(100).optional(),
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
    days: request.nextUrl.searchParams.get("days") ?? undefined,
    compare: request.nextUrl.searchParams.get("compare") ?? undefined,
    roleId: request.nextUrl.searchParams.get("roleId") ?? undefined,
    channelId: request.nextUrl.searchParams.get("channelId") ?? undefined,
    inviteCode: request.nextUrl.searchParams.get("inviteCode") ?? undefined,
    campaignId: request.nextUrl.searchParams.get("campaignId") ?? undefined,
  });
  const rateLimit = await checkApiRateLimitForAuth(auth, guildId);
  if (rateLimit && !rateLimit.allowed) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "metrics",
      statusCode: 429,
      windowDays: query.days,
      rateLimited: true,
    });
    return NextResponse.json(
      { error: "API rate limit exceeded" },
      { status: 429, headers: apiRateLimitHeaders(rateLimit) },
    );
  }

  const filters = parseAnalyticsFilters({
    roleId: query.roleId,
    channelId: query.channelId,
    inviteCode: query.inviteCode,
    campaignId: query.campaignId,
  });
  const analytics = await getGuildAnalytics(guildId, query.days, filters);

  if (!analytics) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "metrics",
      statusCode: 404,
      windowDays: query.days,
    });
    return NextResponse.json({ error: "Guild not found" }, { status: 404, headers: apiRateLimitHeaders(rateLimit) });
  }

  await recordApiUsageForAuth(auth, {
    guildId,
    route: "metrics",
    statusCode: 200,
    windowDays: analytics.windowDays,
  });
  if (query.compare === "baseline" && hasAnalyticsFilters(filters) && analytics.planLimits.customSegments) {
    const baseline = await getGuildAnalytics(guildId, query.days);
    return NextResponse.json(
      {
        analytics: redactAnalyticsForPlan(analytics),
        comparison: baseline ? buildSegmentComparison(analytics, baseline) : null,
      },
      { headers: apiRateLimitHeaders(rateLimit) },
    );
  }

  return NextResponse.json(redactAnalyticsForPlan(analytics), { headers: apiRateLimitHeaders(rateLimit) });
}
