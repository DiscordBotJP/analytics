import type { GuildAnalytics } from "@/lib/analytics";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

export const KPI_TARGET_METRICS = {
  health_score: {
    label: "Health score",
    description: "Composite community health target.",
    defaultTarget: 75,
    min: 0,
    max: 100,
    value: (analytics: GuildAnalytics) => analytics.healthScore,
  },
  activation_rate: {
    label: "Activation rate",
    description: "New members with a first message or voice action.",
    defaultTarget: 45,
    min: 0,
    max: 100,
    value: (analytics: GuildAnalytics) => analytics.totals.activationRate,
  },
  d7_retention: {
    label: "D7 retention",
    description: "New members still active around day 7.",
    defaultTarget: 30,
    min: 0,
    max: 100,
    value: (analytics: GuildAnalytics) => analytics.totals.d7Retention,
  },
  moderation_reason_rate: {
    label: "Moderation reason rate",
    description: "Audit log actions with a recorded reason.",
    defaultTarget: 70,
    min: 0,
    max: 100,
    value: (analytics: GuildAnalytics) => analytics.moderation.reasonRate,
  },
} as const;

export const KPI_TARGET_METRIC_IDS = Object.keys(KPI_TARGET_METRICS) as [
  KpiTargetMetric,
  ...KpiTargetMetric[],
];

export type KpiTargetMetric = keyof typeof KPI_TARGET_METRICS;

export type ConfigureKpiTargetResult =
  | { ok: true; targetValue: number }
  | { ok: false; reason: "missing_guild" | "paid_plan_required" };

export type KpiTargetRecord = {
  id?: string;
  metric: string;
  targetValue: number;
  enabled: boolean;
};

export type KpiTargetResult = {
  id?: string;
  metric: KpiTargetMetric;
  label: string;
  description: string;
  currentValue: number;
  targetValue: number;
  delta: number;
  met: boolean;
};

export function isKpiTargetMetric(value: string | null | undefined): value is KpiTargetMetric {
  return KPI_TARGET_METRIC_IDS.some((metric) => metric === value);
}

export function evaluateKpiTargets(analytics: GuildAnalytics, targets: KpiTargetRecord[]) {
  return targets
    .filter((target) => target.enabled && isKpiTargetMetric(target.metric))
    .map((target): KpiTargetResult => {
      const metric = target.metric as KpiTargetMetric;
      const definition = KPI_TARGET_METRICS[metric];
      const currentValue = definition.value(analytics);
      const targetValue = clampTargetValue(metric, target.targetValue);

      return {
        id: target.id,
        metric,
        label: definition.label,
        description: definition.description,
        currentValue,
        targetValue,
        delta: currentValue - targetValue,
        met: currentValue >= targetValue,
      };
    });
}

export async function configureGuildKpiTarget(input: {
  guildId: string;
  metric: KpiTargetMetric;
  targetValue: number;
}): Promise<ConfigureKpiTargetResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: input.guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return { ok: false, reason: "missing_guild" };
  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.kpiTargets) return { ok: false, reason: "paid_plan_required" };

  const targetValue = clampTargetValue(input.metric, input.targetValue);
  await prisma.guildKpiTarget.upsert({
    where: { guildId_metric: { guildId: input.guildId, metric: input.metric } },
    create: {
      guildId: input.guildId,
      metric: input.metric,
      targetValue,
      enabled: true,
    },
    update: {
      targetValue,
      enabled: true,
    },
  });

  await prisma.guildInstallEvent.create({
    data: {
      guildId: input.guildId,
      eventType: "kpi_target_configured",
      metadataJson: JSON.stringify({ metric: input.metric, targetValue }),
    },
  }).catch(() => undefined);

  return { ok: true, targetValue };
}

export async function disableGuildKpiTarget(guildId: string, metric: KpiTargetMetric) {
  await getPrisma().guildKpiTarget.updateMany({
    where: { guildId, metric },
    data: { enabled: false },
  });

  await getPrisma().guildInstallEvent.create({
    data: {
      guildId,
      eventType: "kpi_target_disabled",
      metadataJson: JSON.stringify({ metric }),
    },
  }).catch(() => undefined);
}

export function clampTargetValue(metric: KpiTargetMetric, value: number) {
  const definition = KPI_TARGET_METRICS[metric];
  if (!Number.isFinite(value)) return definition.defaultTarget;
  return Math.max(definition.min, Math.min(definition.max, Math.round(value)));
}

export function formatKpiTargetValue(metric: KpiTargetMetric, value: number, signed = false) {
  const rounded = Math.round(value);
  const prefix = signed && rounded > 0 ? "+" : "";
  if (metric === "health_score") return `${prefix}${rounded}/100`;
  return `${prefix}${rounded}%`;
}
