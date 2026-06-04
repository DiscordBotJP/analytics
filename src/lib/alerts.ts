import { materializeGuildInsights } from "@/lib/insight-engine";
import { postDiscordChannelMessage, type DiscordMessageResponse } from "@/lib/discord-rest";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { absoluteUrl, addUtcDays, safeJson } from "@/lib/utils";

export type AlertSendStatus = "sent" | "skipped" | "failed";

export type AlertSendResult = {
  guildId: string;
  status: AlertSendStatus;
  reason?: string;
  channelId?: string;
  alertCount: number;
  messageId?: string;
};

const ALERT_LOOKBACK_DAYS = 7;
const ALERT_DEDUPE_DAYS = 30;
const MAX_ALERTS_PER_MESSAGE = 5;

export async function sendGuildAnomalyAlerts(guildId: string, options: { force?: boolean } = {}): Promise<AlertSendResult> {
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
  if (!limits.anomalyAlerts) return skipped(guildId, "paid_plan_required", 0, guild.config.insightChannelId);
  if (!guild.config.aiInsightsEnabled) return skipped(guildId, "insights_disabled", 0, guild.config.insightChannelId);
  if (!options.force && !guild.config.anomalyDetectionEnabled) {
    return skipped(guildId, "alerts_disabled", 0, guild.config.insightChannelId);
  }

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return skipped(guildId, "missing_bot_token", 0, guild.config.insightChannelId);

  await materializeGuildInsights(guildId);

  const [insights, sentEvents] = await Promise.all([
    prisma.insight.findMany({
      where: {
        guildId,
        dismissedAt: null,
        severity: { in: ["WATCH", "CRITICAL"] },
        createdAt: { gte: addUtcDays(new Date(), -ALERT_LOOKBACK_DAYS) },
      },
      orderBy: [{ impactScore: "desc" }, { createdAt: "desc" }],
      take: MAX_ALERTS_PER_MESSAGE * 2,
    }),
    prisma.guildInstallEvent.findMany({
      where: {
        guildId,
        eventType: "alert_sent",
        createdAt: { gte: addUtcDays(new Date(), -ALERT_DEDUPE_DAYS) },
      },
      select: { metadataJson: true },
    }),
  ]);

  const sentInsightIds = new Set<string>();
  for (const event of sentEvents) {
    const metadata = safeJson<{ insightIds?: string[]; insightId?: string }>(event.metadataJson, {});
    if (metadata.insightId) sentInsightIds.add(metadata.insightId);
    for (const insightId of metadata.insightIds ?? []) {
      sentInsightIds.add(insightId);
    }
  }

  const candidates = insights.filter((insight) => options.force || !sentInsightIds.has(insight.id)).slice(0, MAX_ALERTS_PER_MESSAGE);
  if (candidates.length === 0) return skipped(guildId, "no_new_alerts", 0, guild.config.insightChannelId);

  const embed = {
    title: `${guild.name} anomaly alerts`,
    description: "直近のDiscord運営指標から、早めに確認すべき変化を検出しました。",
    url: absoluteUrl(`/guild/${guildId}`),
    color: alertColor(candidates[0]?.severity),
    fields: candidates.map((insight) => ({
      name: truncate(`${insight.severity} · ${insight.title}`, 256),
      value: truncate(`${insight.body}\n\nOpen: ${absoluteUrl(`/guild/${guildId}`)}`, 1024),
      inline: false,
    })),
    timestamp: new Date().toISOString(),
    footer: { text: "DiscordBotJp Analytics alerts" },
  };

  try {
    const response = (await postDiscordChannelMessage(token, guild.config.insightChannelId, {
      embeds: [embed],
      allowed_mentions: { parse: [] },
    })) as DiscordMessageResponse;

    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "alert_sent",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          insightIds: candidates.map((insight) => insight.id),
          forced: Boolean(options.force),
          messageId: response.id ?? null,
        }),
      },
    }).catch(() => undefined);

    return {
      guildId,
      status: "sent",
      channelId: guild.config.insightChannelId,
      alertCount: candidates.length,
      messageId: response.id,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "alert_failed",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          insightIds: candidates.map((insight) => insight.id),
          reason,
        }),
      },
    }).catch(() => undefined);

    return {
      guildId,
      status: "failed",
      reason,
      channelId: guild.config.insightChannelId,
      alertCount: candidates.length,
    };
  }
}

export async function sendDueAnomalyAlerts() {
  const guilds = await getPrisma().discordGuild.findMany({
    where: {
      botJoinedAt: { not: null },
      botLeftAt: null,
      config: {
        is: {
          aiInsightsEnabled: true,
          anomalyDetectionEnabled: true,
          insightChannelId: { not: null },
        },
      },
    },
    select: { id: true },
  });

  const results: AlertSendResult[] = [];
  for (const guild of guilds) {
    results.push(await sendGuildAnomalyAlerts(guild.id));
  }
  return results;
}

function skipped(guildId: string, reason: string, alertCount: number, channelId?: string): AlertSendResult {
  return {
    guildId,
    status: "skipped",
    reason,
    channelId,
    alertCount,
  };
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

function alertColor(severity?: string) {
  if (severity === "CRITICAL") return 0xf43f5e;
  return 0xf59e0b;
}
