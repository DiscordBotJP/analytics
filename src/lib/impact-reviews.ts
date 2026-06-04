import type { OperationalAnnotation } from "@prisma/client";
import type { GuildAnalytics } from "@/lib/analytics";
import { getGuildAnalytics } from "@/lib/analytics";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays, toDateKey } from "@/lib/utils";

const IMPACT_WINDOW_DAYS = 7;

export type ImpactMetric = {
  key: "messages" | "activeMembers" | "voiceHours" | "joins" | "activationRate" | "d7Retention" | "moderationActions";
  label: string;
  unit: "count" | "hours" | "percent";
  before: number;
  after: number;
  delta: number;
  changePct: number | null;
  direction: "up" | "down" | "flat";
  goodDirection: "up" | "down";
};

export type AnnotationImpactReview = {
  annotation: Pick<OperationalAnnotation, "id" | "title" | "category" | "occurredAt" | "body">;
  windowDays: number;
  beforeRange: { from: string; to: string };
  afterRange: { from: string; to: string };
  metrics: ImpactMetric[];
  highlights: string[];
};

export async function getRecentAnnotationImpactReviews(guildId: string, take = 3) {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });
  if (!guild) return { allowed: false, reviews: [] as AnnotationImpactReview[] };

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.annotations || !limits.weeklyComparison) return { allowed: false, reviews: [] as AnnotationImpactReview[] };

  const annotations = await prisma.operationalAnnotation.findMany({
    where: {
      guildId,
      occurredAt: {
        gte: addUtcDays(new Date(), -Math.min(limits.historyDays, 180)),
        lte: addUtcDays(new Date(), -1),
      },
    },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
    take,
  });

  const reviews = (
    await Promise.all(annotations.map((annotation) => getAnnotationImpactReview(guildId, annotation.id)))
  ).filter((review): review is AnnotationImpactReview => Boolean(review));

  return { allowed: true, reviews };
}

export async function getAnnotationImpactReview(guildId: string, annotationId: string) {
  const prisma = getPrisma();
  const annotation = await prisma.operationalAnnotation.findFirst({
    where: { id: annotationId, guildId },
  });
  if (!annotation) return null;

  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });
  if (!guild) return null;

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.annotations || !limits.weeklyComparison) return null;

  const [before, after] = await Promise.all([
    getGuildAnalyticsForWindow(guildId, addUtcDays(annotation.occurredAt, -IMPACT_WINDOW_DAYS), addUtcDays(annotation.occurredAt, -1)),
    getGuildAnalyticsForWindow(guildId, annotation.occurredAt, addUtcDays(annotation.occurredAt, IMPACT_WINDOW_DAYS - 1)),
  ]);
  if (!before || !after) return null;

  const metrics: ImpactMetric[] = [
    compareImpactMetric("messages", "Messages", "count", before.totals.messages, after.totals.messages),
    compareImpactMetric("activeMembers", "Active member-days", "count", before.totals.activeMembers, after.totals.activeMembers),
    compareImpactMetric("voiceHours", "Voice hours", "hours", before.totals.voiceSeconds / 3600, after.totals.voiceSeconds / 3600),
    compareImpactMetric("joins", "Joins", "count", before.totals.joins, after.totals.joins),
    compareImpactMetric("activationRate", "Activation", "percent", before.totals.activationRate, after.totals.activationRate),
    compareImpactMetric("d7Retention", "D7 retention", "percent", before.totals.d7Retention, after.totals.d7Retention),
    compareImpactMetric(
      "moderationActions",
      "Moderation actions",
      "count",
      before.totals.moderationActions,
      after.totals.moderationActions,
      "down",
    ),
  ];

  return {
    annotation: {
      id: annotation.id,
      title: annotation.title,
      category: annotation.category,
      occurredAt: annotation.occurredAt,
      body: annotation.body,
    },
    windowDays: IMPACT_WINDOW_DAYS,
    beforeRange: {
      from: toDateKey(addUtcDays(annotation.occurredAt, -IMPACT_WINDOW_DAYS)),
      to: toDateKey(addUtcDays(annotation.occurredAt, -1)),
    },
    afterRange: {
      from: toDateKey(annotation.occurredAt),
      to: toDateKey(addUtcDays(annotation.occurredAt, IMPACT_WINDOW_DAYS - 1)),
    },
    metrics,
    highlights: buildImpactHighlights(metrics),
  };
}

export function formatImpactValue(metric: ImpactMetric, value: number) {
  if (metric.unit === "percent") return `${value}%`;
  if (metric.unit === "hours") return `${value.toLocaleString("ja-JP")}h`;
  return value.toLocaleString("ja-JP");
}

export function formatImpactDelta(metric: ImpactMetric) {
  const sign = metric.delta > 0 ? "+" : "";
  if (metric.unit === "percent") return `${sign}${metric.delta}pt`;
  if (metric.unit === "hours") return `${sign}${metric.delta}h`;
  return `${sign}${metric.delta.toLocaleString("ja-JP")}`;
}

async function getGuildAnalyticsForWindow(guildId: string, from: Date, to: Date): Promise<GuildAnalytics | null> {
  const now = new Date();
  const toDay = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate()));
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const distanceToWindowEnd = Math.max(0, Math.ceil((today.getTime() - toDay.getTime()) / 86_400_000));
  const requestedDays = distanceToWindowEnd + IMPACT_WINDOW_DAYS;
  const [analytics, quality] = await Promise.all([
    getGuildAnalytics(guildId, requestedDays),
    getWindowQualityMetrics(guildId, from, to),
  ]);
  if (!analytics) return null;

  const fromKey = toDateKey(from);
  const toKey = toDateKey(to);
  const daily = analytics.daily.filter((point) => point.date >= fromKey && point.date <= toKey);

  return {
    ...analytics,
    windowDays: daily.length,
    daily,
    totals: {
      ...analytics.totals,
      messages: daily.reduce((sum, point) => sum + point.messages, 0),
      activeMembers: daily.reduce((sum, point) => sum + point.activeMembers, 0),
      voiceSeconds: Math.round(daily.reduce((sum, point) => sum + point.voiceHours, 0) * 3600),
      joins: daily.reduce((sum, point) => sum + point.joins, 0),
      leaves: daily.reduce((sum, point) => sum + point.leaves, 0),
      moderationActions: daily.reduce((sum, point) => sum + point.moderationActions, 0),
      activationRate: quality.activationRate,
      d7Retention: quality.d7Retention,
    },
  };
}

async function getWindowQualityMetrics(guildId: string, from: Date, to: Date) {
  const prisma = getPrisma();
  const windowEndExclusive = addUtcDays(to, 1);
  const members = await prisma.guildMember.findMany({
    where: {
      guildId,
      bot: false,
      joinedAt: {
        gte: from,
        lt: windowEndExclusive,
      },
    },
    select: {
      joinedAt: true,
      firstMessageAt: true,
      firstVoiceAt: true,
      lastActiveAt: true,
    },
  });

  const activated = members.filter((member) => member.firstMessageAt || member.firstVoiceAt).length;
  const now = new Date();
  const matureMembers = members.filter((member) => member.joinedAt && now >= addUtcDays(member.joinedAt, 7));
  const retainedD7 = matureMembers.filter(
    (member) => member.joinedAt && member.lastActiveAt && member.lastActiveAt >= addUtcDays(member.joinedAt, 7),
  ).length;

  return {
    activationRate: ratio(activated, members.length),
    d7Retention: ratio(retainedD7, matureMembers.length),
  };
}

function compareImpactMetric(
  key: ImpactMetric["key"],
  label: string,
  unit: ImpactMetric["unit"],
  before: number,
  after: number,
  goodDirection: ImpactMetric["goodDirection"] = "up",
): ImpactMetric {
  const roundedBefore = roundValue(before, unit);
  const roundedAfter = roundValue(after, unit);
  const delta = roundValue(roundedAfter - roundedBefore, unit);

  return {
    key,
    label,
    unit,
    before: roundedBefore,
    after: roundedAfter,
    delta,
    changePct: roundedBefore === 0 ? null : Math.round((delta / roundedBefore) * 100),
    direction: delta > 0 ? "up" : delta < 0 ? "down" : "flat",
    goodDirection,
  };
}

function buildImpactHighlights(metrics: ImpactMetric[]) {
  const highlightKeys = new Set<ImpactMetric["key"]>(["messages", "activeMembers", "activationRate", "d7Retention"]);
  const important = metrics
    .filter((metric) => highlightKeys.has(metric.key) && Math.abs(metric.delta) > minimumDelta(metric.unit))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3);

  if (important.length === 0) return ["No major movement versus the previous 7 days yet."];

  return important.map((metric) => {
    const direction = metric.direction === "up" ? "increased" : "decreased";
    return `${metric.label} ${direction} by ${formatImpactMagnitude(metric)} after the annotation.`;
  });
}

function formatImpactMagnitude(metric: ImpactMetric) {
  const value = Math.abs(metric.delta);
  if (metric.unit === "percent") return `${value}pt`;
  if (metric.unit === "hours") return `${value}h`;
  return value.toLocaleString("ja-JP");
}

function roundValue(value: number, unit: ImpactMetric["unit"]) {
  if (unit === "hours") return Number(value.toFixed(1));
  return Math.round(value);
}

function ratio(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}

function minimumDelta(unit: ImpactMetric["unit"]) {
  if (unit === "percent") return 1;
  if (unit === "hours") return 0.1;
  return 0;
}
