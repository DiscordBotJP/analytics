import type { GuildAnalytics } from "@/lib/analytics";
import { getGuildAnalytics } from "@/lib/analytics";
import type { AnalyticsFilters } from "@/lib/analytics-filters";
import { hasAnalyticsFilters, normalizeAnalyticsFilters } from "@/lib/analytics-filters";

export type SegmentComparisonMetric = {
  key:
    | "healthScore"
    | "messages"
    | "activeMembers"
    | "voiceHours"
    | "joins"
    | "activationRate"
    | "d7Retention"
    | "moderationActions";
  label: string;
  unit: "score" | "count" | "hours" | "percent";
  segmentValue: number;
  baselineValue: number;
  delta: number;
  changePct: number | null;
  direction: "up" | "down" | "flat";
  goodDirection: "up" | "down";
};

export type GuildSegmentComparison = {
  windowDays: number;
  filters: Required<Record<keyof AnalyticsFilters, string | null>>;
  segmentActiveShare: number;
  metrics: SegmentComparisonMetric[];
  highlights: string[];
};

export async function getGuildSegmentComparison(
  guildId: string,
  requestedDays: number,
  inputFilters: AnalyticsFilters,
) {
  const filters = normalizeAnalyticsFilters(inputFilters);
  if (!hasAnalyticsFilters(filters)) return null;

  const [segment, baseline] = await Promise.all([
    getGuildAnalytics(guildId, requestedDays, filters),
    getGuildAnalytics(guildId, requestedDays),
  ]);
  if (!segment || !baseline || !baseline.planLimits.customSegments) return null;

  return buildSegmentComparison(segment, baseline);
}

export function buildSegmentComparison(segment: GuildAnalytics, baseline: GuildAnalytics): GuildSegmentComparison {
  const metrics: SegmentComparisonMetric[] = [
    compareMetric("healthScore", "Health", "score", segment.healthScore, baseline.healthScore),
    compareMetric("messages", "Messages", "count", segment.totals.messages, baseline.totals.messages),
    compareMetric("activeMembers", "Active members", "count", segment.totals.activeMembers, baseline.totals.activeMembers),
    compareMetric("voiceHours", "Voice hours", "hours", segment.totals.voiceSeconds / 3600, baseline.totals.voiceSeconds / 3600),
    compareMetric("joins", "Joins", "count", segment.totals.joins, baseline.totals.joins),
    compareMetric("activationRate", "Activation", "percent", segment.totals.activationRate, baseline.totals.activationRate),
    compareMetric("d7Retention", "D7 retention", "percent", segment.totals.d7Retention, baseline.totals.d7Retention),
    compareMetric(
      "moderationActions",
      "Moderation actions",
      "count",
      segment.totals.moderationActions,
      baseline.totals.moderationActions,
      "down",
    ),
  ];

  return {
    windowDays: segment.windowDays,
    filters: {
      roleId: segment.filters.roleId,
      channelId: segment.filters.channelId,
      inviteCode: segment.filters.inviteCode,
      campaignId: segment.filters.campaignId,
    },
    segmentActiveShare: ratio(segment.totals.activeMembers, baseline.totals.activeMembers),
    metrics,
    highlights: buildHighlights(metrics),
  };
}

function compareMetric(
  key: SegmentComparisonMetric["key"],
  label: string,
  unit: SegmentComparisonMetric["unit"],
  segmentValue: number,
  baselineValue: number,
  goodDirection: SegmentComparisonMetric["goodDirection"] = "up",
): SegmentComparisonMetric {
  const roundedSegment = roundValue(segmentValue, unit);
  const roundedBaseline = roundValue(baselineValue, unit);
  const delta = roundValue(roundedSegment - roundedBaseline, unit);

  return {
    key,
    label,
    unit,
    segmentValue: roundedSegment,
    baselineValue: roundedBaseline,
    delta,
    changePct: roundedBaseline === 0 ? null : Math.round((delta / roundedBaseline) * 100),
    direction: delta > 0 ? "up" : delta < 0 ? "down" : "flat",
    goodDirection,
  };
}

function buildHighlights(metrics: SegmentComparisonMetric[]) {
  const highlightKeys = new Set<SegmentComparisonMetric["key"]>([
    "healthScore",
    "activationRate",
    "d7Retention",
  ]);
  const important = metrics
    .filter((metric) => highlightKeys.has(metric.key) && Math.abs(metric.delta) > minimumDelta(metric.unit))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 3);

  if (important.length === 0) return ["This segment is tracking close to the guild baseline."];

  return important.map((metric) => {
    const direction = metric.direction === "up" ? "above" : "below";
    return `${metric.label} is ${formatDeltaMagnitude(metric)} ${direction} the guild baseline.`;
  });
}

export function formatSegmentComparisonValue(metric: SegmentComparisonMetric, value: number) {
  if (metric.unit === "percent") return `${value}%`;
  if (metric.unit === "hours") return `${value.toLocaleString("ja-JP")}h`;
  if (metric.unit === "score") return `${value}/100`;
  return value.toLocaleString("ja-JP");
}

export function formatSegmentComparisonDelta(metric: SegmentComparisonMetric) {
  const sign = metric.delta > 0 ? "+" : "";
  if (metric.unit === "percent") return `${sign}${metric.delta}pt`;
  if (metric.unit === "hours") return `${sign}${metric.delta}h`;
  if (metric.unit === "score") return `${sign}${metric.delta}`;
  return `${sign}${metric.delta.toLocaleString("ja-JP")}`;
}

function formatDeltaMagnitude(metric: SegmentComparisonMetric) {
  const value = Math.abs(metric.delta);
  if (metric.unit === "percent") return `${value}pt`;
  if (metric.unit === "hours") return `${value}h`;
  if (metric.unit === "score") return String(value);
  return value.toLocaleString("ja-JP");
}

function roundValue(value: number, unit: SegmentComparisonMetric["unit"]) {
  if (unit === "hours") return Number(value.toFixed(1));
  return Math.round(value);
}

function ratio(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}

function minimumDelta(unit: SegmentComparisonMetric["unit"]) {
  if (unit === "percent") return 1;
  if (unit === "hours") return 0.1;
  return 0;
}
