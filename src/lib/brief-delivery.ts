import { digestCooldownDays, digestFrequencyLabel, normalizeDigestFrequency } from "@/lib/digest-config";
import { postDiscordChannelMessage } from "@/lib/discord-rest";
import type { OperatingBrief, OperatingBriefItem, OperatingBriefStatus } from "@/lib/operating-briefs";
import { getGuildOperatingBrief } from "@/lib/operating-briefs";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { absoluteUrl, addUtcDays } from "@/lib/utils";

export type BriefSendStatus = "sent" | "skipped" | "failed";

export type BriefSendResult = {
  guildId: string;
  status: BriefSendStatus;
  reason?: string;
  channelId?: string;
  frequency?: string;
  messageId?: string;
  score?: number;
  risks?: number;
  actions?: number;
};

export async function sendGuildOperatingBrief(
  guildId: string,
  options: { force?: boolean; requestedDays?: number } = {},
): Promise<BriefSendResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return skipped(guildId, "missing_guild");
  if (!guild.botJoinedAt || guild.botLeftAt) return skipped(guildId, "bot_not_connected");
  if (!guild.config?.insightChannelId) return skipped(guildId, "missing_channel");

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.operatingBriefs) return skipped(guildId, "paid_plan_required", guild.config.insightChannelId);
  if (!options.force && !guild.config.weeklyDigestEnabled) {
    return skipped(guildId, "brief_disabled", guild.config.insightChannelId);
  }

  const frequency = normalizeDigestFrequency(guild.config.digestFrequency);
  if (!options.force) {
    const lastSent = await prisma.guildInstallEvent.findFirst({
      where: { guildId, eventType: "brief_sent" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const dueAfter = addUtcDays(new Date(), -digestCooldownDays(frequency));
    if (lastSent?.createdAt && lastSent.createdAt > dueAfter) {
      return skipped(guildId, "not_due", guild.config.insightChannelId, frequency);
    }
  }

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return skipped(guildId, "missing_bot_token", guild.config.insightChannelId, frequency);

  const brief = await getGuildOperatingBrief(guildId, options.requestedDays ?? 30);
  if (!brief) return skipped(guildId, "missing_analytics", guild.config.insightChannelId, frequency);
  if (!brief.allowed) return skipped(guildId, "paid_plan_required", guild.config.insightChannelId, frequency);

  try {
    const response = await postDiscordChannelMessage(token, guild.config.insightChannelId, {
      embeds: [operatingBriefMessageEmbed(brief, frequency)],
      allowed_mentions: { parse: [] },
    });

    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "brief_sent",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          score: brief.score,
          wins: brief.wins.length,
          risks: brief.risks.length,
          actions: brief.actions.length,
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
      frequency,
      messageId: response.id,
      score: brief.score,
      risks: brief.risks.length,
      actions: brief.actions.length,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "brief_failed",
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
      frequency,
      score: brief.score,
      risks: brief.risks.length,
      actions: brief.actions.length,
    };
  }
}

export async function sendDueGuildOperatingBriefs() {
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

  const results: BriefSendResult[] = [];
  for (const guild of guilds) {
    results.push(await sendGuildOperatingBrief(guild.id));
  }
  return results;
}

export function briefResultText(reason?: string) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "bot_not_connected") return "Bot がこのサーバーに接続されていません。";
  if (reason === "missing_channel") return "`/digest set-channel` で送信先を設定してください。";
  if (reason === "paid_plan_required") return "Weekly operating briefs は Pro 以上で利用できます。";
  if (reason === "brief_disabled") return "Digest delivery が無効です。`/digest set-channel` または `/digest set-frequency` で運用チャンネルを設定してください。";
  if (reason === "not_due") return "Brief はまだ次回配信時刻ではありません。";
  if (reason === "missing_bot_token") return "DISCORD_BOT_TOKEN が未設定です。";
  if (reason === "missing_analytics") return "まだ分析データがありません。";
  return reason ?? "unknown";
}

function operatingBriefMessageEmbed(brief: OperatingBrief, frequency: string) {
  const critical = brief.risks.filter((item) => item.status === "critical").length;
  const watch = brief.risks.filter((item) => item.status === "watch").length;

  return {
    title: `${brief.guild.name} ${digestFrequencyLabel(frequency).toLowerCase()} operating brief`,
    description: `${brief.headline}\n${brief.summary}`,
    url: absoluteUrl(`/guild/${brief.guild.id}#overview`),
    color: briefColor(brief),
    fields: [
      {
        name: "Score",
        value: `${brief.score}/100 · ${brief.windowDays}d window · ${critical} critical · ${watch} watch`,
        inline: false,
      },
      {
        name: "Risks",
        value: briefItemList(brief.risks, "No major risks detected."),
        inline: false,
      },
      {
        name: "Actions",
        value: briefItemList(brief.actions, "No actions generated yet."),
        inline: false,
      },
      {
        name: "Wins",
        value: briefItemList(brief.wins, "No clear wins surfaced yet."),
        inline: false,
      },
    ],
    timestamp: new Date().toISOString(),
    footer: { text: `DiscordBotJp Analytics · ${digestFrequencyLabel(frequency)} operating brief` },
  };
}

function briefItemList(items: OperatingBriefItem[], emptyText: string) {
  if (items.length === 0) return emptyText;
  return truncate(
    items
      .slice(0, 4)
      .map((item) => {
        const suffix = item.command ? ` · ${item.command}` : item.href ? ` · ${absoluteUrl(item.href)}` : "";
        return `${briefStatusLabel(item.status)} · ${item.title}\n${item.detail}${suffix}`;
      })
      .join("\n\n"),
    1024,
  );
}

function briefColor(brief: OperatingBrief) {
  if (brief.risks.some((item) => item.status === "critical")) return 0xf43f5e;
  if (brief.risks.some((item) => item.status === "watch")) return 0xf59e0b;
  return 0x2dd4bf;
}

function briefStatusLabel(status: OperatingBriefStatus) {
  if (status === "critical") return "Critical";
  if (status === "watch") return "Watch";
  return "Good";
}

function skipped(guildId: string, reason: string, channelId?: string, frequency?: string): BriefSendResult {
  return {
    guildId,
    status: "skipped",
    reason,
    channelId,
    frequency,
  };
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}
