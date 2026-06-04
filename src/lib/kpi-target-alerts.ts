import { getGuildAnalytics } from "@/lib/analytics";
import { postDiscordChannelMessage, type DiscordMessageResponse } from "@/lib/discord-rest";
import {
  evaluateKpiTargets,
  formatKpiTargetValue,
  type KpiTargetRecord,
  type KpiTargetResult,
} from "@/lib/kpi-targets";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { absoluteUrl, addUtcDays, safeJson } from "@/lib/utils";

export type KpiTargetAlertStatus = "sent" | "skipped" | "failed";

export type KpiTargetAlertResult = {
  guildId: string;
  status: KpiTargetAlertStatus;
  reason?: string;
  channelId?: string;
  targetCount: number;
  messageId?: string;
};

const TARGET_ALERT_DEDUPE_DAYS = 1;
const MAX_TARGET_ALERTS_PER_MESSAGE = 5;

export async function sendGuildKpiTargetAlerts(
  guildId: string,
  options: { force?: boolean } = {},
): Promise<KpiTargetAlertResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return skipped(guildId, "missing_guild", 0);
  if (!guild.botJoinedAt || guild.botLeftAt) return skipped(guildId, "bot_not_connected", 0);
  if (!guild.config?.insightChannelId) return skipped(guildId, "missing_channel", 0);

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.kpiTargets) return skipped(guildId, "paid_plan_required", 0, guild.config.insightChannelId);
  if (!options.force && !guild.config.anomalyDetectionEnabled) {
    return skipped(guildId, "alerts_disabled", 0, guild.config.insightChannelId);
  }

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return skipped(guildId, "missing_bot_token", 0, guild.config.insightChannelId);

  const [analytics, targets, sentEvents] = await Promise.all([
    getGuildAnalytics(guildId, 30),
    prisma.guildKpiTarget.findMany({
      where: { guildId, enabled: true },
      orderBy: { metric: "asc" },
    }),
    prisma.guildInstallEvent.findMany({
      where: {
        guildId,
        eventType: "kpi_target_alert_sent",
        createdAt: { gte: addUtcDays(new Date(), -TARGET_ALERT_DEDUPE_DAYS) },
      },
      select: { metadataJson: true },
    }),
  ]);

  if (!analytics) return skipped(guildId, "missing_analytics", 0, guild.config.insightChannelId);
  if (targets.length === 0) return skipped(guildId, "no_targets", 0, guild.config.insightChannelId);

  const sentMetrics = sentEventsToMetricSet(sentEvents);
  const belowTargets = evaluateKpiTargets(analytics, targets as KpiTargetRecord[])
    .filter((result) => !result.met)
    .filter((result) => options.force || !sentMetrics.has(result.metric))
    .slice(0, MAX_TARGET_ALERTS_PER_MESSAGE);

  if (belowTargets.length === 0) {
    return skipped(
      guildId,
      evaluateKpiTargets(analytics, targets as KpiTargetRecord[]).some((result) => !result.met)
        ? "no_new_breaches"
        : "no_breaches",
      0,
      guild.config.insightChannelId,
    );
  }

  const embed = {
    title: `${guild.name} KPI target alerts`,
    description: "設定した運用KPIが目標値を下回っています。チャンネル、オンボーディング、モデレーションの直近変化を確認してください。",
    url: absoluteUrl(`/guild/${guildId}`),
    color: 0xf59e0b,
    fields: belowTargets.map((target) => ({
      name: truncate(`Below · ${target.label}`, 256),
      value: truncate(targetAlertField(target, guildId), 1024),
      inline: false,
    })),
    timestamp: new Date().toISOString(),
    footer: { text: "DiscordBotJp Analytics KPI targets" },
  };

  try {
    const response = (await postDiscordChannelMessage(token, guild.config.insightChannelId, {
      embeds: [embed],
      allowed_mentions: { parse: [] },
    })) as DiscordMessageResponse;

    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "kpi_target_alert_sent",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          metrics: belowTargets.map((target) => target.metric),
          targetIds: belowTargets.map((target) => target.id).filter(Boolean),
          forced: Boolean(options.force),
          messageId: response.id ?? null,
          windowDays: analytics.windowDays,
        }),
      },
    }).catch(() => undefined);

    return {
      guildId,
      status: "sent",
      channelId: guild.config.insightChannelId,
      targetCount: belowTargets.length,
      messageId: response.id,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "kpi_target_alert_failed",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          metrics: belowTargets.map((target) => target.metric),
          reason,
        }),
      },
    }).catch(() => undefined);

    return {
      guildId,
      status: "failed",
      reason,
      channelId: guild.config.insightChannelId,
      targetCount: belowTargets.length,
    };
  }
}

export async function sendDueKpiTargetAlerts() {
  const guilds = await getPrisma().discordGuild.findMany({
    where: {
      botJoinedAt: { not: null },
      botLeftAt: null,
      config: {
        is: {
          anomalyDetectionEnabled: true,
          insightChannelId: { not: null },
        },
      },
      kpiTargets: {
        some: { enabled: true },
      },
    },
    select: { id: true },
  });

  const results: KpiTargetAlertResult[] = [];
  for (const guild of guilds) {
    results.push(await sendGuildKpiTargetAlerts(guild.id));
  }
  return results;
}

function skipped(guildId: string, reason: string, targetCount: number, channelId?: string): KpiTargetAlertResult {
  return {
    guildId,
    status: "skipped",
    reason,
    channelId,
    targetCount,
  };
}

function sentEventsToMetricSet(events: Array<{ metadataJson: string | null }>) {
  const metrics = new Set<string>();
  for (const event of events) {
    const metadata = safeJson<{ metrics?: string[]; metric?: string }>(event.metadataJson, {});
    if (metadata.metric) metrics.add(metadata.metric);
    for (const metric of metadata.metrics ?? []) {
      metrics.add(metric);
    }
  }
  return metrics;
}

function targetAlertField(target: KpiTargetResult, guildId: string) {
  return [
    `Current ${formatKpiTargetValue(target.metric, target.currentValue)}`,
    `Target ${formatKpiTargetValue(target.metric, target.targetValue)}`,
    `Delta ${formatKpiTargetValue(target.metric, target.delta, true)}`,
    "",
    target.description,
    `Open: ${absoluteUrl(`/guild/${guildId}`)}`,
  ].join("\n");
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}
