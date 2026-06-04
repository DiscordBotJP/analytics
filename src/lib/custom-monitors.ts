import type { GuildCustomMonitor } from "@prisma/client";
import type { GuildAnalytics } from "@/lib/analytics";
import { getGuildAnalytics } from "@/lib/analytics";
import { postDiscordChannelMessage } from "@/lib/discord-rest";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { absoluteUrl, addUtcDays, formatHours, safeJson } from "@/lib/utils";

export const CUSTOM_MONITOR_METRICS = {
  health_score: {
    label: "Health score",
    description: "Composite community health score.",
    defaultThreshold: 70,
    min: 0,
    max: 100,
    unit: "score",
    value: (analytics: GuildAnalytics) => analytics.healthScore,
  },
  message_count: {
    label: "Messages",
    description: "Total messages in the selected window.",
    defaultThreshold: 500,
    min: 0,
    max: 1_000_000,
    unit: "count",
    value: (analytics: GuildAnalytics) => analytics.totals.messages,
  },
  active_members: {
    label: "Active members",
    description: "Members active in the selected window.",
    defaultThreshold: 80,
    min: 0,
    max: 1_000_000,
    unit: "count",
    value: (analytics: GuildAnalytics) => analytics.totals.activeMembers,
  },
  voice_hours: {
    label: "Voice hours",
    description: "Total voice activity in the selected window.",
    defaultThreshold: 20,
    min: 0,
    max: 100_000,
    unit: "hours",
    value: (analytics: GuildAnalytics) => Math.round((analytics.totals.voiceSeconds / 3600) * 10) / 10,
  },
  joins: {
    label: "Joins",
    description: "New members in the selected window.",
    defaultThreshold: 25,
    min: 0,
    max: 1_000_000,
    unit: "count",
    value: (analytics: GuildAnalytics) => analytics.totals.joins,
  },
  activation_rate: {
    label: "Activation rate",
    description: "New members with a first message or voice action.",
    defaultThreshold: 40,
    min: 0,
    max: 100,
    unit: "percent",
    value: (analytics: GuildAnalytics) => analytics.totals.activationRate,
  },
  d7_retention: {
    label: "D7 retention",
    description: "New members still active around day 7.",
    defaultThreshold: 25,
    min: 0,
    max: 100,
    unit: "percent",
    value: (analytics: GuildAnalytics) => analytics.totals.d7Retention,
  },
  moderation_actions: {
    label: "Moderation actions",
    description: "Audit log moderation actions in the selected window.",
    defaultThreshold: 30,
    min: 0,
    max: 1_000_000,
    unit: "count",
    value: (analytics: GuildAnalytics) => analytics.totals.moderationActions,
  },
  moderation_reason_rate: {
    label: "Moderation reason rate",
    description: "Audit log actions with a recorded reason.",
    defaultThreshold: 70,
    min: 0,
    max: 100,
    unit: "percent",
    value: (analytics: GuildAnalytics) => analytics.moderation.reasonRate,
  },
} as const;

export const CUSTOM_MONITOR_OPERATORS = {
  lte: {
    label: "falls below",
    shortLabel: "Below",
    evaluate: (current: number, threshold: number) => current <= threshold,
  },
  gte: {
    label: "rises above",
    shortLabel: "Above",
    evaluate: (current: number, threshold: number) => current >= threshold,
  },
} as const;

export const CUSTOM_MONITOR_METRIC_IDS = Object.keys(CUSTOM_MONITOR_METRICS) as [
  CustomMonitorMetric,
  ...CustomMonitorMetric[],
];

export const CUSTOM_MONITOR_OPERATOR_IDS = Object.keys(CUSTOM_MONITOR_OPERATORS) as [
  CustomMonitorOperator,
  ...CustomMonitorOperator[],
];

export type CustomMonitorMetric = keyof typeof CUSTOM_MONITOR_METRICS;
export type CustomMonitorOperator = keyof typeof CUSTOM_MONITOR_OPERATORS;

export type CustomMonitorEvaluation = {
  monitor: GuildCustomMonitor;
  metric: CustomMonitorMetric;
  metricLabel: string;
  operator: CustomMonitorOperator;
  operatorLabel: string;
  currentValue: number;
  threshold: number;
  delta: number;
  breached: boolean;
  previousState: string | null;
};

export type CustomMonitorSendResult = {
  guildId: string;
  status: "sent" | "skipped" | "failed";
  reason?: string;
  channelId?: string;
  monitorCount: number;
  messageId?: string;
};

export type CreateCustomMonitorResult =
  | { ok: true; monitor: GuildCustomMonitor }
  | { ok: false; reason: "missing_guild" | "paid_plan_required" | "monitor_limit"; limit?: number };

const MONITOR_DEDUPE_DAYS = 1;
const MAX_MONITORS_PER_MESSAGE = 5;

export function isCustomMonitorMetric(value: string | null | undefined): value is CustomMonitorMetric {
  return CUSTOM_MONITOR_METRIC_IDS.some((metric) => metric === value);
}

export function isCustomMonitorOperator(value: string | null | undefined): value is CustomMonitorOperator {
  return CUSTOM_MONITOR_OPERATOR_IDS.some((operator) => operator === value);
}

export async function listGuildCustomMonitors(guildId: string, take = 12) {
  return getPrisma().guildCustomMonitor.findMany({
    where: { guildId, enabled: true },
    orderBy: { createdAt: "desc" },
    take,
  });
}

export async function createGuildCustomMonitor(input: {
  guildId: string;
  createdBy?: string | null;
  name?: string | null;
  metric: CustomMonitorMetric;
  operator: CustomMonitorOperator;
  threshold: number;
  windowDays?: number | null;
}): Promise<CreateCustomMonitorResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: input.guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return { ok: false, reason: "missing_guild" };

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.customMonitors) return { ok: false, reason: "paid_plan_required" };

  const count = await prisma.guildCustomMonitor.count({
    where: { guildId: input.guildId, enabled: true },
  });
  if (count >= limits.customMonitorLimit) {
    return { ok: false, reason: "monitor_limit", limit: limits.customMonitorLimit };
  }

  const threshold = clampCustomMonitorThreshold(input.metric, input.threshold);
  const windowDays = clampCustomMonitorWindow(input.windowDays ?? 7, limits.historyDays);
  const monitor = await prisma.guildCustomMonitor.create({
    data: {
      guildId: input.guildId,
      createdBy: input.createdBy ?? null,
      name: normalizeMonitorName(input.name, input.metric, input.operator, threshold),
      metric: input.metric,
      operator: input.operator,
      threshold,
      windowDays,
      enabled: true,
    },
  });

  await prisma.guildInstallEvent.create({
    data: {
      guildId: input.guildId,
      eventType: "custom_monitor_created",
      metadataJson: JSON.stringify({
        monitorId: monitor.id,
        metric: input.metric,
        operator: input.operator,
        threshold,
        windowDays,
        createdBy: input.createdBy ?? null,
      }),
    },
  }).catch(() => undefined);

  return { ok: true, monitor };
}

export async function disableGuildCustomMonitor(guildId: string, monitorId: string) {
  const result = await getPrisma().guildCustomMonitor.updateMany({
    where: { id: monitorId, guildId },
    data: { enabled: false },
  });

  if (result.count > 0) {
    await getPrisma().guildInstallEvent.create({
      data: {
        guildId,
        eventType: "custom_monitor_disabled",
        metadataJson: JSON.stringify({ monitorId }),
      },
    }).catch(() => undefined);
  }
}

export async function evaluateGuildCustomMonitors(guildId: string): Promise<CustomMonitorEvaluation[]> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });
  if (!guild) return [];

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.customMonitors) return [];

  const monitors = await prisma.guildCustomMonitor.findMany({
    where: { guildId, enabled: true },
    orderBy: { createdAt: "desc" },
    take: limits.customMonitorLimit,
  });
  if (monitors.length === 0) return [];

  const analyticsByWindow = new Map<number, GuildAnalytics>();
  const evaluations: CustomMonitorEvaluation[] = [];
  for (const monitor of monitors) {
    if (!isCustomMonitorMetric(monitor.metric) || !isCustomMonitorOperator(monitor.operator)) continue;
    const metric = monitor.metric;
    const operator = monitor.operator;
    const windowDays = clampCustomMonitorWindow(monitor.windowDays, limits.historyDays);
    let analytics = analyticsByWindow.get(windowDays);
    if (!analytics) {
      const snapshot = await getGuildAnalytics(guildId, windowDays);
      if (!snapshot) continue;
      analytics = snapshot;
      analyticsByWindow.set(windowDays, analytics);
    }

    const definition = CUSTOM_MONITOR_METRICS[metric];
    const currentValue = definition.value(analytics);
    const threshold = clampCustomMonitorThreshold(metric, monitor.threshold);
    const breached = CUSTOM_MONITOR_OPERATORS[operator].evaluate(currentValue, threshold);
    evaluations.push({
      monitor,
      metric,
      metricLabel: definition.label,
      operator,
      operatorLabel: CUSTOM_MONITOR_OPERATORS[operator].shortLabel,
      currentValue,
      threshold,
      delta: currentValue - threshold,
      breached,
      previousState: monitor.lastState,
    });
  }

  return evaluations;
}

export async function sendGuildCustomMonitorAlerts(
  guildId: string,
  options: { force?: boolean } = {},
): Promise<CustomMonitorSendResult> {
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
  if (!limits.customMonitors) return skipped(guildId, "paid_plan_required", 0, guild.config.insightChannelId);
  if (!options.force && !guild.config.anomalyDetectionEnabled) {
    return skipped(guildId, "alerts_disabled", 0, guild.config.insightChannelId);
  }

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return skipped(guildId, "missing_bot_token", 0, guild.config.insightChannelId);

  const [evaluations, sentEvents] = await Promise.all([
    evaluateGuildCustomMonitors(guildId),
    prisma.guildInstallEvent.findMany({
      where: {
        guildId,
        eventType: "custom_monitor_alert_sent",
        createdAt: { gte: addUtcDays(new Date(), -MONITOR_DEDUPE_DAYS) },
      },
      select: { metadataJson: true },
    }),
  ]);

  if (evaluations.length === 0) return skipped(guildId, "no_monitors", 0, guild.config.insightChannelId);

  const recentlySent = sentEventsToMonitorSet(sentEvents);
  const now = new Date();
  await Promise.all(
    evaluations.map((evaluation) =>
      prisma.guildCustomMonitor.update({
        where: { id: evaluation.monitor.id },
        data: {
          lastState: evaluation.breached ? "breached" : "ok",
          lastEvaluatedAt: now,
        },
      }).catch(() => undefined),
    ),
  );

  const breached = evaluations
    .filter((evaluation) => evaluation.breached)
    .filter((evaluation) => options.force || evaluation.previousState !== "breached" || !recentlySent.has(evaluation.monitor.id))
    .slice(0, MAX_MONITORS_PER_MESSAGE);

  if (breached.length === 0) {
    return skipped(
      guildId,
      evaluations.some((evaluation) => evaluation.breached) ? "no_new_breaches" : "no_breaches",
      0,
      guild.config.insightChannelId,
    );
  }

  const embed = {
    title: `${guild.name} custom monitor alerts`,
    description: "設定したDiscord運営モニターがしきい値に到達しました。原因チャンネル、施策、最近の運営変更を確認してください。",
    url: absoluteUrl(`/guild/${guildId}#custom-monitors`),
    color: 0xf59e0b,
    fields: breached.map((evaluation) => ({
      name: truncate(`${evaluation.operatorLabel} · ${evaluation.monitor.name}`, 256),
      value: truncate(customMonitorAlertField(evaluation, guildId), 1024),
      inline: false,
    })),
    timestamp: now.toISOString(),
    footer: { text: "DiscordBotJp Analytics monitors" },
  };

  try {
    const response = await postDiscordChannelMessage(token, guild.config.insightChannelId, {
      embeds: [embed],
      allowed_mentions: { parse: [] },
    });

    await Promise.all(
      breached.map((evaluation) =>
        prisma.guildCustomMonitor.update({
          where: { id: evaluation.monitor.id },
          data: { lastNotifiedAt: now },
        }).catch(() => undefined),
      ),
    );

    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "custom_monitor_alert_sent",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          monitorIds: breached.map((evaluation) => evaluation.monitor.id),
          forced: Boolean(options.force),
          messageId: response.id ?? null,
        }),
      },
    }).catch(() => undefined);

    return {
      guildId,
      status: "sent",
      channelId: guild.config.insightChannelId,
      monitorCount: breached.length,
      messageId: response.id,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    await prisma.guildInstallEvent.create({
      data: {
        guildId,
        eventType: "custom_monitor_alert_failed",
        metadataJson: JSON.stringify({
          channelId: guild.config.insightChannelId,
          monitorIds: breached.map((evaluation) => evaluation.monitor.id),
          reason,
        }),
      },
    }).catch(() => undefined);

    return {
      guildId,
      status: "failed",
      reason,
      channelId: guild.config.insightChannelId,
      monitorCount: breached.length,
    };
  }
}

export async function sendDueCustomMonitorAlerts() {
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
      customMonitors: {
        some: { enabled: true },
      },
    },
    select: { id: true },
  });

  const results: CustomMonitorSendResult[] = [];
  for (const guild of guilds) {
    results.push(await sendGuildCustomMonitorAlerts(guild.id));
  }
  return results;
}

export function customMonitorResultText(reason?: string, limit?: number) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "paid_plan_required") return "Custom monitors は Pro 以上で利用できます。";
  if (reason === "monitor_limit") return `Custom monitors の保存上限に達しました${limit ? ` (${limit})` : ""}。`;
  return reason ?? "unknown";
}

export function customMonitorAlertResultText(reason?: string) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "bot_not_connected") return "Bot が接続されていません。";
  if (reason === "missing_channel") return "通知先チャンネルが未設定です。Settings または /digest set-channel で設定してください。";
  if (reason === "paid_plan_required") return "Custom monitors は Pro 以上で利用できます。";
  if (reason === "alerts_disabled") return "アラート配信が無効です。";
  if (reason === "missing_bot_token") return "DISCORD_BOT_TOKEN が未設定です。";
  if (reason === "no_monitors") return "有効な custom monitor がありません。";
  if (reason === "no_new_breaches") return "新しく通知すべき monitor breach はありません。";
  if (reason === "no_breaches") return "しきい値に到達した monitor はありません。";
  return reason ?? "unknown";
}

export function clampCustomMonitorThreshold(metric: CustomMonitorMetric, value: number) {
  const definition = CUSTOM_MONITOR_METRICS[metric];
  if (!Number.isFinite(value)) return definition.defaultThreshold;
  return Math.max(definition.min, Math.min(definition.max, Math.round(value * 10) / 10));
}

export function clampCustomMonitorWindow(value: number, maxDays: number) {
  if (!Number.isFinite(value)) return Math.min(7, maxDays);
  return Math.max(1, Math.min(maxDays, Math.floor(value)));
}

export function formatCustomMonitorValue(metric: CustomMonitorMetric, value: number, signed = false) {
  const definition = CUSTOM_MONITOR_METRICS[metric];
  const prefix = signed && value > 0 ? "+" : "";
  if (definition.unit === "percent") return `${prefix}${Math.round(value)}%`;
  if (definition.unit === "hours") return `${prefix}${formatHours(Math.round(value * 3600))}`;
  if (definition.unit === "score") return `${prefix}${Math.round(value)}/100`;
  return `${prefix}${Math.round(value).toLocaleString("ja-JP")}`;
}

function normalizeMonitorName(
  value: string | null | undefined,
  metric: CustomMonitorMetric,
  operator: CustomMonitorOperator,
  threshold: number,
) {
  const trimmed = value?.trim();
  if (trimmed) return trimmed.slice(0, 80);
  return `${CUSTOM_MONITOR_METRICS[metric].label} ${CUSTOM_MONITOR_OPERATORS[operator].label} ${formatCustomMonitorValue(metric, threshold)}`;
}

function sentEventsToMonitorSet(events: Array<{ metadataJson: string | null }>) {
  const monitorIds = new Set<string>();
  for (const event of events) {
    const metadata = safeJson<{ monitorIds?: string[]; monitorId?: string }>(event.metadataJson, {});
    if (metadata.monitorId) monitorIds.add(metadata.monitorId);
    for (const monitorId of metadata.monitorIds ?? []) {
      monitorIds.add(monitorId);
    }
  }
  return monitorIds;
}

function customMonitorAlertField(evaluation: CustomMonitorEvaluation, guildId: string) {
  return [
    `Current ${formatCustomMonitorValue(evaluation.metric, evaluation.currentValue)}`,
    `Threshold ${CUSTOM_MONITOR_OPERATORS[evaluation.operator].label} ${formatCustomMonitorValue(evaluation.metric, evaluation.threshold)}`,
    `Window ${evaluation.monitor.windowDays}d`,
    `Delta ${formatCustomMonitorValue(evaluation.metric, evaluation.delta, true)}`,
    "",
    CUSTOM_MONITOR_METRICS[evaluation.metric].description,
    `Open: ${absoluteUrl(`/guild/${guildId}#custom-monitors`)}`,
  ].join("\n");
}

function skipped(guildId: string, reason: string, monitorCount: number, channelId?: string): CustomMonitorSendResult {
  return {
    guildId,
    status: "skipped",
    reason,
    channelId,
    monitorCount,
  };
}

function truncate(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}
