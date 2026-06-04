import { getGuildAnalytics } from "@/lib/analytics";
import { digestCooldownDays, digestFrequencyLabel, normalizeDigestFrequency } from "@/lib/digest-config";
import { postDiscordChannelMessage, type DiscordMessageResponse } from "@/lib/discord-rest";
import { materializeGuildInsights } from "@/lib/insight-engine";
import { effectiveGuildPlan, isPaidPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { absoluteUrl, addUtcDays } from "@/lib/utils";

export type DigestSendStatus = "sent" | "skipped" | "failed";

export type DigestSendResult = {
  guildId: string;
  status: DigestSendStatus;
  reason?: string;
  channelId?: string;
  insightCount: number;
  frequency?: string;
  messageId?: string;
};

const MAX_INSIGHTS_PER_DIGEST = 5;

export async function sendGuildDigest(guildId: string, options: { force?: boolean } = {}): Promise<DigestSendResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return skipped(guildId, "missing_guild", 0);
  if (!guild.botJoinedAt || guild.botLeftAt) return skipped(guildId, "bot_not_connected", 0);
  if (!guild.config?.insightChannelId) return skipped(guildId, "missing_channel", 0);
  const plan = effectiveGuildPlan(guild);
  if (!isPaidPlan(plan)) return skipped(guildId, "paid_plan_required", 0, guild.config.insightChannelId);
  if (!options.force && !guild.config.weeklyDigestEnabled) {
    return skipped(guildId, "digest_disabled", 0, guild.config.insightChannelId);
  }

  const frequency = normalizeDigestFrequency(guild.config.digestFrequency);
  const dueAfter = addUtcDays(new Date(), -digestCooldownDays(frequency));
  if (!options.force && guild.config.lastDigestAt && guild.config.lastDigestAt > dueAfter) {
    return skipped(guildId, "not_due", 0, guild.config.insightChannelId, frequency);
  }

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return skipped(guildId, "missing_bot_token", 0, guild.config.insightChannelId);

  await materializeGuildInsights(guildId);

  const [analytics, insights] = await Promise.all([
    getGuildAnalytics(guildId, 30),
    prisma.insight.findMany({
      where: { guildId, dismissedAt: null },
      orderBy: [{ impactScore: "desc" }, { createdAt: "desc" }],
      take: MAX_INSIGHTS_PER_DIGEST,
    }),
  ]);

  if (!analytics) return skipped(guildId, "missing_analytics", 0, guild.config.insightChannelId);

  const embed = {
    title: `${guild.name} ${digestFrequencyLabel(frequency).toLowerCase()} digest`,
    description: [
      `Health ${analytics.healthScore}/100`,
      `${analytics.totals.messages.toLocaleString("ja-JP")} messages`,
      `${analytics.totals.activeMembers.toLocaleString("ja-JP")} active members`,
      `D7 retention ${analytics.totals.d7Retention}%`,
    ].join(" · "),
    url: absoluteUrl(`/guild/${guildId}`),
    color: digestColor(insights[0]?.severity),
    fields:
      insights.length > 0
        ? [
            weeklyChangeField(analytics),
            ...insights.map((insight) => ({
              name: truncate(`${insight.severity} · ${insight.title}`, 256),
              value: truncate(insight.body, 1024),
              inline: false,
            })),
          ]
        : [
            weeklyChangeField(analytics),
            {
              name: "No urgent insights",
              value: "直近の重大な異常は検出されていません。ダッシュボードで channel mix と onboarding を確認できます。",
              inline: false,
            },
          ],
    timestamp: new Date().toISOString(),
    footer: { text: `DiscordBotJp Analytics · ${digestFrequencyLabel(frequency)} digest` },
  };

  try {
    const response = (await postDiscordChannelMessage(token, guild.config.insightChannelId, {
      embeds: [embed],
      allowed_mentions: { parse: [] },
    })) as DiscordMessageResponse;

    await prisma.guildConfig.update({
      where: { guildId },
      data: { lastDigestAt: new Date() },
    });
    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "digest_sent",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          insightCount: insights.length,
          frequency,
          forced: Boolean(options.force),
          messageId: response.id ?? null,
        }),
      },
    }).catch(() => undefined);

    return {
      guildId,
      status: "sent",
      channelId: guild.config.insightChannelId,
      insightCount: insights.length,
      frequency,
      messageId: response.id,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "digest_failed",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          frequency,
          reason,
        }),
      },
    }).catch(() => undefined);

    return {
      guildId,
      status: "failed",
      reason,
      channelId: guild.config.insightChannelId,
      insightCount: insights.length,
      frequency,
    };
  }
}

export async function sendDueGuildDigests() {
  const guilds = await getPrisma().discordGuild.findMany({
    where: {
      botJoinedAt: { not: null },
      botLeftAt: null,
      config: {
        is: {
          weeklyDigestEnabled: true,
          insightChannelId: { not: null },
        },
      },
    },
    select: { id: true },
  });

  const results: DigestSendResult[] = [];
  for (const guild of guilds) {
    results.push(await sendGuildDigest(guild.id));
  }
  return results;
}

function skipped(
  guildId: string,
  reason: string,
  insightCount: number,
  channelId?: string,
  frequency?: string,
): DigestSendResult {
  return {
    guildId,
    status: "skipped",
    reason,
    channelId,
    insightCount,
    frequency,
  };
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

function weeklyChangeField(analytics: NonNullable<Awaited<ReturnType<typeof getGuildAnalytics>>>) {
  return {
    name: "Weekly change",
    value: [
      `Messages ${analytics.weeklyComparison.messages.current.toLocaleString("ja-JP")} (${formatChange(analytics.weeklyComparison.messages.changePct)})`,
      `Active member-days ${analytics.weeklyComparison.activeMembers.current.toLocaleString("ja-JP")} (${formatChange(analytics.weeklyComparison.activeMembers.changePct)})`,
      `Voice ${analytics.weeklyComparison.voiceHours.current}h (${formatChange(analytics.weeklyComparison.voiceHours.changePct)})`,
      `Moderation ${analytics.weeklyComparison.moderationActions.current.toLocaleString("ja-JP")} (${formatChange(analytics.weeklyComparison.moderationActions.changePct)})`,
    ].join("\n"),
    inline: false,
  };
}

function formatChange(changePct: number | null) {
  if (changePct === null) return "new";
  if (changePct > 0) return `+${changePct}%`;
  return `${changePct}%`;
}

function digestColor(severity?: string) {
  if (severity === "CRITICAL") return 0xf43f5e;
  if (severity === "WATCH") return 0xf59e0b;
  return 0x2dd4bf;
}
