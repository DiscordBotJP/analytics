import { getGuildAnalytics } from "@/lib/analytics";
import { isCounterMetric, renderCounterName } from "@/lib/counters";
import type { CounterMetric } from "@/lib/counters";
import { patchDiscordChannel } from "@/lib/discord-rest";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays } from "@/lib/utils";

export type CounterUpdateResult = {
  guildId: string;
  status: "updated" | "skipped" | "failed";
  reason?: string;
  updated: number;
  skipped: number;
  failed: number;
};

const MAX_COUNTERS_PER_GUILD = 3;
const COUNTER_COOLDOWN_MINUTES = 15;

export async function updateGuildCounters(guildId: string, options: { force?: boolean } = {}): Promise<CounterUpdateResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true, counters: { where: { enabled: true } } },
  });

  if (!guild) return skipped(guildId, "missing_guild");
  if (!guild.botJoinedAt || guild.botLeftAt) return skipped(guildId, "bot_not_connected");
  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.statCounters) return skipped(guildId, "paid_plan_required");
  if (guild.counters.length === 0) return skipped(guildId, "no_counters");

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return skipped(guildId, "missing_bot_token");

  const analytics = await getGuildAnalytics(guildId, 30);
  if (!analytics) return skipped(guildId, "missing_analytics");

  const cooldownAfter = addUtcDays(new Date(), 0);
  cooldownAfter.setMinutes(cooldownAfter.getMinutes() - COUNTER_COOLDOWN_MINUTES);
  let updated = 0;
  let skippedCount = 0;
  let failed = 0;

  for (const counter of guild.counters.slice(0, MAX_COUNTERS_PER_GUILD)) {
    if (!isCounterMetric(counter.metric)) {
      skippedCount += 1;
      continue;
    }

    const value = counterValue(counter.metric, analytics);
    const renderedName = renderCounterName(counter.metric, value, counter.nameTemplate);

    if (!options.force && counter.lastRenderedName === renderedName) {
      skippedCount += 1;
      continue;
    }

    if (!options.force && counter.lastUpdatedAt && counter.lastUpdatedAt > cooldownAfter) {
      skippedCount += 1;
      continue;
    }

    try {
      await patchDiscordChannel(token, counter.channelId, { name: renderedName });
      await prisma.guildCounter.update({
        where: { id: counter.id },
        data: {
          lastValue: value,
          lastRenderedName: renderedName,
          lastUpdatedAt: new Date(),
        },
      });
      updated += 1;
    } catch (error) {
      failed += 1;
      await prisma.guildInstallEvent.create({
        data: {
          guildId,
          eventType: "counter_update_failed",
          metadataJson: JSON.stringify({
            metric: counter.metric,
            channelId: counter.channelId,
            reason: error instanceof Error ? error.message : "unknown",
          }),
        },
      }).catch(() => undefined);
    }
  }

  await prisma.guildInstallEvent.create({
    data: {
      guildId,
      eventType: "counters_updated",
      metadataJson: JSON.stringify({
        updated,
        skipped: skippedCount,
        failed,
        forced: Boolean(options.force),
      }),
    },
  }).catch(() => undefined);

  return {
    guildId,
    status: failed > 0 ? "failed" : updated > 0 ? "updated" : "skipped",
    reason: updated > 0 ? undefined : "no_changes",
    updated,
    skipped: skippedCount,
    failed,
  };
}

export async function updateDueGuildCounters() {
  const guilds = await getPrisma().discordGuild.findMany({
    where: {
      botJoinedAt: { not: null },
      botLeftAt: null,
      counters: { some: { enabled: true } },
    },
    select: { id: true },
  });

  const results: CounterUpdateResult[] = [];
  for (const guild of guilds) {
    results.push(await updateGuildCounters(guild.id));
  }
  return results;
}

function counterValue(metric: CounterMetric, analytics: NonNullable<Awaited<ReturnType<typeof getGuildAnalytics>>>) {
  if (metric === "member_count") return formatInteger(analytics.guild.memberCountEstimate);
  if (metric === "active_members") return formatInteger(analytics.totals.activeMembers);
  if (metric === "health_score") return `${analytics.healthScore}/100`;
  const messages = analytics.daily.slice(-7).reduce((sum, point) => sum + point.messages, 0);
  return formatInteger(messages);
}

function formatInteger(value: number) {
  return new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 }).format(value);
}

function skipped(guildId: string, reason: string): CounterUpdateResult {
  return {
    guildId,
    status: "skipped",
    reason,
    updated: 0,
    skipped: 0,
    failed: 0,
  };
}
