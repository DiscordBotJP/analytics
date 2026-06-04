import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

export const COUNTER_METRIC_IDS = ["member_count", "active_members", "health_score", "messages_7d"] as const;
export type CounterMetric = (typeof COUNTER_METRIC_IDS)[number];

export const COUNTER_METRICS: Record<CounterMetric, { label: string; defaultTemplate: string }> = {
  member_count: { label: "Members", defaultTemplate: "Members: {value}" },
  active_members: { label: "Active", defaultTemplate: "Active: {value}" },
  health_score: { label: "Health", defaultTemplate: "Health: {value}" },
  messages_7d: { label: "7d messages", defaultTemplate: "7d msgs: {value}" },
};

export type CounterConfigResult =
  | { ok: true; metric: CounterMetric; channelId: string }
  | { ok: false; reason: string };

const MAX_COUNTERS_PER_GUILD = 3;

export function isCounterMetric(value: string): value is CounterMetric {
  return COUNTER_METRIC_IDS.includes(value as CounterMetric);
}

export async function configureGuildCounter(input: {
  guildId: string;
  metric: CounterMetric;
  channelId: string;
  nameTemplate?: string | null;
}): Promise<CounterConfigResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: input.guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return { ok: false, reason: "missing_guild" };
  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.statCounters) return { ok: false, reason: "paid_plan_required" };

  const channel = await prisma.guildChannel.findFirst({
    where: { guildId: input.guildId, id: input.channelId },
    select: { id: true },
  });
  if (!channel) return { ok: false, reason: "missing_channel" };

  const existingCounters = await prisma.guildCounter.findMany({
    where: { guildId: input.guildId, enabled: true },
    select: { metric: true },
  });
  const alreadyConfigured = existingCounters.some((counter) => counter.metric === input.metric);
  if (!alreadyConfigured && existingCounters.length >= MAX_COUNTERS_PER_GUILD) {
    return { ok: false, reason: "counter_limit" };
  }

  const template = normalizeTemplate(input.nameTemplate, COUNTER_METRICS[input.metric].defaultTemplate);
  await prisma.guildCounter.upsert({
    where: { guildId_metric: { guildId: input.guildId, metric: input.metric } },
    create: {
      guildId: input.guildId,
      metric: input.metric,
      channelId: input.channelId,
      nameTemplate: template,
      enabled: true,
    },
    update: {
      channelId: input.channelId,
      nameTemplate: template,
      enabled: true,
    },
  });

  await prisma.guildInstallEvent.create({
    data: {
      guildId: input.guildId,
      eventType: "counter_configured",
      metadataJson: JSON.stringify({ metric: input.metric, channelId: input.channelId }),
    },
  }).catch(() => undefined);

  return { ok: true, metric: input.metric, channelId: input.channelId };
}

export async function disableGuildCounter(guildId: string, metric: CounterMetric): Promise<CounterConfigResult> {
  await getPrisma().guildCounter.updateMany({
    where: { guildId, metric },
    data: { enabled: false },
  });
  await getPrisma().guildInstallEvent.create({
    data: {
      guildId,
      eventType: "counter_disabled",
      metadataJson: JSON.stringify({ metric }),
    },
  }).catch(() => undefined);
  return { ok: true, metric, channelId: "" };
}

export function renderCounterName(metric: CounterMetric, value: string, template?: string | null) {
  const definition = COUNTER_METRICS[metric];
  return normalizeTemplate(template, definition.defaultTemplate)
    .replaceAll("{label}", definition.label)
    .replaceAll("{value}", value)
    .slice(0, 96);
}

function normalizeTemplate(value: string | null | undefined, fallback: string) {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  return trimmed.includes("{value}") ? trimmed.slice(0, 96) : fallback;
}
