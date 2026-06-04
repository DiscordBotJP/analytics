import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizeGuildRequest } from "@/lib/api-auth";
import { getGuildAnalytics } from "@/lib/analytics";
import { parseAnalyticsFilters } from "@/lib/analytics-filters";
import { apiRateLimitHeaders, checkApiRateLimitForAuth, recordApiUsageForAuth } from "@/lib/api-usage";
import { analyticsToCsv, EXPORT_KINDS, exportRowCount } from "@/lib/csv";
import { recordDataExportJob } from "@/lib/export-history";
import { canExportKind, effectiveGuildPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

const exportQuerySchema = z.object({
  days: z.coerce.number().int().min(7).max(1095).default(30),
  kind: z.enum(EXPORT_KINDS).default("daily"),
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

  const query = exportQuerySchema.parse({
    days: request.nextUrl.searchParams.get("days") ?? undefined,
    kind: request.nextUrl.searchParams.get("kind") ?? undefined,
    roleId: request.nextUrl.searchParams.get("roleId") ?? undefined,
    channelId: request.nextUrl.searchParams.get("channelId") ?? undefined,
    inviteCode: request.nextUrl.searchParams.get("inviteCode") ?? undefined,
    campaignId: request.nextUrl.searchParams.get("campaignId") ?? undefined,
  });
  const rateLimit = await checkApiRateLimitForAuth(auth, guildId);
  if (rateLimit && !rateLimit.allowed) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "export",
      statusCode: 429,
      windowDays: query.days,
      exportKind: query.kind,
      rateLimited: true,
    });
    return NextResponse.json(
      { error: "API rate limit exceeded" },
      { status: 429, headers: apiRateLimitHeaders(rateLimit) },
    );
  }

  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  const plan = effectiveGuildPlan(guild);
  if (!canExportKind(plan, query.kind)) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "export",
      statusCode: 402,
      windowDays: query.days,
      exportKind: query.kind,
    });
    return NextResponse.json(
      { error: `${query.kind} CSV export requires a paid plan with this feature.` },
      { status: 402, headers: apiRateLimitHeaders(rateLimit) },
    );
  }

  const analytics = await getGuildAnalytics(guildId, query.days, parseAnalyticsFilters({
    roleId: query.roleId,
    channelId: query.channelId,
    inviteCode: query.inviteCode,
    campaignId: query.campaignId,
  }));
  if (!analytics) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "export",
      statusCode: 404,
      windowDays: query.days,
      exportKind: query.kind,
    });
    return NextResponse.json({ error: "Guild not found" }, { status: 404, headers: apiRateLimitHeaders(rateLimit) });
  }

  const actualDays = analytics.windowDays;
  const csv = analyticsToCsv(analytics, query.kind);
  const fileName = `discordbotjp-${guildId}-${query.kind}-${actualDays}d.csv`;

  await recordDataExportJob({
    guildId,
    requester: auth.actor === "session"
      ? { type: "session", id: auth.userId }
      : { type: "api_token", id: auth.tokenId },
    kind: query.kind,
    windowDays: actualDays,
    rowCount: exportRowCount(analytics, query.kind),
    fileName,
  });
  await recordApiUsageForAuth(auth, {
    guildId,
    route: "export",
    statusCode: 200,
    windowDays: actualDays,
    exportKind: query.kind,
  });

  return new NextResponse(csv, {
    headers: {
      ...apiRateLimitHeaders(rateLimit),
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${fileName}"`,
    },
  });
}
