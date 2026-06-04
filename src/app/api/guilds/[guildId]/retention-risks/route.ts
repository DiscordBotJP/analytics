import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authorizeGuildRequest } from "@/lib/api-auth";
import { apiRateLimitHeaders, checkApiRateLimitForAuth, recordApiUsageForAuth } from "@/lib/api-usage";
import { getGuildRetentionRisks } from "@/lib/retention-risks";

const querySchema = z.object({
  take: z.coerce.number().int().min(1).max(50).default(12),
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
    take: request.nextUrl.searchParams.get("take") ?? undefined,
  });
  const rateLimit = await checkApiRateLimitForAuth(auth, guildId);
  if (rateLimit && !rateLimit.allowed) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "retention-risks",
      statusCode: 429,
      rateLimited: true,
    });
    return NextResponse.json(
      { error: "API rate limit exceeded" },
      { status: 429, headers: apiRateLimitHeaders(rateLimit) },
    );
  }

  const report = await getGuildRetentionRisks(guildId, query.take);
  if (!report) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "retention-risks",
      statusCode: 404,
    });
    return NextResponse.json({ error: "Guild not found" }, { status: 404, headers: apiRateLimitHeaders(rateLimit) });
  }

  if (!report.allowed) {
    await recordApiUsageForAuth(auth, {
      guildId,
      route: "retention-risks",
      statusCode: 402,
    });
    return NextResponse.json(
      { error: "Retention risk reporting requires Pro or Business plan" },
      { status: 402, headers: apiRateLimitHeaders(rateLimit) },
    );
  }

  await recordApiUsageForAuth(auth, {
    guildId,
    route: "retention-risks",
    statusCode: 200,
  });

  return NextResponse.json(report, { headers: apiRateLimitHeaders(rateLimit) });
}
