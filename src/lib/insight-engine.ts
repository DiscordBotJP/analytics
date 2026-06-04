import type { InsightSeverity, InsightType } from "@prisma/client";
import { getGuildAnalytics, type DashboardInsight } from "@/lib/analytics";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays } from "@/lib/utils";

export type InsightGenerationResult = {
  guildId: string;
  created: number;
  skipped: number;
  allowed: number;
};

export async function materializeGuildInsights(guildId: string): Promise<InsightGenerationResult> {
  const prisma = getPrisma();
  const [analytics, guild] = await Promise.all([
    getGuildAnalytics(guildId, 30),
    prisma.discordGuild.findUnique({
      where: { id: guildId },
      include: { config: true, subscription: true },
    }),
  ]);

  if (!analytics || !guild) {
    return { guildId, created: 0, skipped: 0, allowed: 0 };
  }

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  const config = guild.config;

  if (config && !config.aiInsightsEnabled) {
    return { guildId, created: 0, skipped: analytics.insights.length, allowed: 0 };
  }

  const weekStart = addUtcDays(new Date(), -7);
  const recentCount = await prisma.insight.count({
    where: { guildId, createdAt: { gte: weekStart } },
  });
  const remaining = Math.max(0, limits.aiInsightsPerWeek - recentCount);

  const candidates = analytics.insights.filter((insight) =>
    isInsightAllowed(insight, {
      anomalyDetectionEnabled: config?.anomalyDetectionEnabled ?? true,
      anomalyAlerts: limits.anomalyAlerts,
    }),
  );

  let created = 0;
  let skipped = analytics.insights.length - candidates.length;

  for (const insight of candidates.slice(0, remaining)) {
    const duplicate = await prisma.insight.findFirst({
      where: {
        guildId,
        title: insight.title,
        type: toInsightType(insight.type),
        dismissedAt: null,
        createdAt: { gte: addUtcDays(new Date(), -1) },
      },
      select: { id: true },
    });

    if (duplicate) {
      skipped += 1;
      continue;
    }

    await prisma.insight.create({
      data: {
        guildId,
        type: toInsightType(insight.type),
        severity: insight.severity,
        title: insight.title,
        body: insight.body,
        impactScore: insight.impactScore,
        source: "rule",
      },
    });
    created += 1;
  }

  skipped += Math.max(0, candidates.length - remaining);

  return {
    guildId,
    created,
    skipped,
    allowed: candidates.length,
  };
}

export async function materializeAllGuildInsights() {
  const guilds = await getPrisma().discordGuild.findMany({
    where: { botJoinedAt: { not: null }, botLeftAt: null },
    select: { id: true },
  });

  const results: InsightGenerationResult[] = [];
  for (const guild of guilds) {
    results.push(await materializeGuildInsights(guild.id));
  }
  return results;
}

function isInsightAllowed(
  insight: DashboardInsight,
  settings: { anomalyDetectionEnabled: boolean; anomalyAlerts: boolean },
) {
  if (insight.type === "BILLING") return true;
  if (insight.severity === "INFO") return true;
  return settings.anomalyDetectionEnabled && settings.anomalyAlerts;
}

function toInsightType(type: string): InsightType {
  const allowed: InsightType[] = ["GROWTH", "RETENTION", "ENGAGEMENT", "MODERATION", "CHANNEL", "VOICE", "BILLING"];
  return allowed.includes(type as InsightType) ? (type as InsightType) : "ENGAGEMENT";
}

export function insightSeverityColor(severity: InsightSeverity) {
  if (severity === "CRITICAL") return 0xf43f5e;
  if (severity === "WATCH") return 0xf59e0b;
  return 0x2dd4bf;
}
