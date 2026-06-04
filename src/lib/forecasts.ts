import type { DailyPoint, GuildAnalytics } from "@/lib/analytics";
import { getGuildAnalytics } from "@/lib/analytics";
import { compactNumber, formatHours, percent } from "@/lib/utils";

export const FORECAST_METRICS = {
  messages: {
    label: "Messages",
    unit: "count",
    riskDirection: "down",
    value: (point: DailyPoint) => point.messages,
    action: "Prepare a lightweight activation prompt, event reminder, or topic seed before activity slips.",
  },
  active_members: {
    label: "Active members",
    unit: "count",
    riskDirection: "down",
    value: (point: DailyPoint) => point.activeMembers,
    action: "Review which channels lost active members and ask role leads to restart small conversations.",
  },
  voice_hours: {
    label: "Voice hours",
    unit: "hours",
    riskDirection: "down",
    value: (point: DailyPoint) => point.voiceHours,
    action: "Schedule a low-friction voice moment and pin it in the busiest text channel.",
  },
  joins: {
    label: "Joins",
    unit: "count",
    riskDirection: "down",
    value: (point: DailyPoint) => point.joins,
    action: "Check invite campaigns and refresh the best-performing invite promise before acquisition slows.",
  },
  moderation_actions: {
    label: "Moderation actions",
    unit: "count",
    riskDirection: "up",
    value: (point: DailyPoint) => point.moderationActions,
    action: "Prepare moderator coverage and inspect recent incident or rule-change annotations.",
  },
} as const;

export const FORECAST_METRIC_IDS = Object.keys(FORECAST_METRICS) as [
  ForecastMetric,
  ...ForecastMetric[],
];

export type ForecastMetric = keyof typeof FORECAST_METRICS;
export type ForecastRiskLevel = "low" | "watch" | "critical";
export type ForecastConfidence = "low" | "medium" | "high";

export type ForecastPoint = {
  metric: ForecastMetric;
  label: string;
  unit: string;
  current7: number;
  previous7: number;
  projected7: number;
  projectedChangePct: number | null;
  weeklyChangePct: number | null;
  slopePerDay: number;
  volatility: number;
  confidence: ForecastConfidence;
  riskLevel: ForecastRiskLevel;
  summary: string;
  recommendation: string;
};

export type ForecastReport = {
  guild: GuildAnalytics["guild"];
  allowed: boolean;
  windowDays: number;
  forecastDays: number;
  generatedAt: string;
  points: ForecastPoint[];
  topRisks: ForecastPoint[];
  summary: string;
};

const FORECAST_DAYS = 7;
const MIN_FORECAST_DAYS = 14;

export async function getGuildForecastReport(guildId: string, requestedDays = 30) {
  const analytics = await getGuildAnalytics(guildId, requestedDays);
  return analytics ? buildForecastReport(analytics) : null;
}

export function buildForecastReport(analytics: GuildAnalytics): ForecastReport {
  const allowed = analytics.planLimits.forecasts;
  const points = allowed
    ? FORECAST_METRIC_IDS.map((metric) => forecastMetric(metric, analytics.daily)).filter((point): point is ForecastPoint => Boolean(point))
    : [];
  const topRisks = points
    .filter((point) => point.riskLevel !== "low")
    .sort((left, right) => riskScore(right) - riskScore(left))
    .slice(0, 3);

  return {
    guild: analytics.guild,
    allowed,
    windowDays: analytics.windowDays,
    forecastDays: FORECAST_DAYS,
    generatedAt: new Date().toISOString(),
    points,
    topRisks,
    summary: forecastSummary(points),
  };
}

export function formatForecastValue(point: Pick<ForecastPoint, "unit">, value: number) {
  if (point.unit === "hours") return formatHours(Math.round(value * 3600));
  return compactNumber(Math.round(value));
}

export function formatForecastChange(value: number | null) {
  if (value === null) return "new";
  if (value > 0) return `+${percent(value)}`;
  return percent(value);
}

function forecastMetric(metric: ForecastMetric, daily: DailyPoint[]): ForecastPoint | null {
  if (daily.length < MIN_FORECAST_DAYS) return null;

  const definition = FORECAST_METRICS[metric];
  const values = daily.map((point) => definition.value(point));
  const current = values.slice(-7);
  const previous = values.slice(-14, -7);
  const current7 = sum(current);
  const previous7 = sum(previous);
  const regression = linearRegression(values);
  const projectedValues = Array.from({ length: FORECAST_DAYS }, (_, offset) =>
    Math.max(0, regression.intercept + regression.slope * (values.length + offset)),
  );
  const projected7 = round(sum(projectedValues));
  const projectedChangePct = ratioChange(projected7, current7);
  const weeklyChangePct = ratioChange(current7, previous7);
  const volatility = dailyVolatility(values);
  const confidence = forecastConfidence(values.length, current7, volatility);
  const riskLevel = forecastRiskLevel(metric, projectedChangePct, weeklyChangePct, current7, projected7);

  return {
    metric,
    label: definition.label,
    unit: definition.unit,
    current7: round(current7),
    previous7: round(previous7),
    projected7,
    projectedChangePct,
    weeklyChangePct,
    slopePerDay: round(regression.slope),
    volatility: round(volatility),
    confidence,
    riskLevel,
    summary: forecastPointSummary(definition.label, definition.riskDirection, projectedChangePct, weeklyChangePct),
    recommendation: definition.action,
  };
}

function linearRegression(values: number[]) {
  const n = values.length;
  const xMean = (n - 1) / 2;
  const yMean = sum(values) / n;
  let numerator = 0;
  let denominator = 0;

  for (let index = 0; index < values.length; index += 1) {
    numerator += (index - xMean) * (values[index] - yMean);
    denominator += (index - xMean) ** 2;
  }

  const slope = denominator === 0 ? 0 : numerator / denominator;
  return {
    slope,
    intercept: yMean - slope * xMean,
  };
}

function dailyVolatility(values: number[]) {
  if (values.length < 2) return 0;
  const mean = sum(values) / values.length;
  const variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function forecastConfidence(length: number, current7: number, volatility: number): ForecastConfidence {
  if (length >= 28 && current7 > 0 && volatility / Math.max(1, current7 / 7) < 1.2) return "high";
  if (length >= 21 && current7 > 0) return "medium";
  return "low";
}

function forecastRiskLevel(
  metric: ForecastMetric,
  projectedChangePct: number | null,
  weeklyChangePct: number | null,
  current7: number,
  projected7: number,
): ForecastRiskLevel {
  const definition = FORECAST_METRICS[metric];
  if (projectedChangePct === null) return "low";

  if (definition.riskDirection === "up") {
    if (projectedChangePct >= 50 && projected7 >= Math.max(10, current7 + 5)) return "critical";
    if (projectedChangePct >= 20 || (weeklyChangePct ?? 0) >= 30) return "watch";
    return "low";
  }

  if (projectedChangePct <= -35) return "critical";
  if (projectedChangePct <= -15 || (weeklyChangePct ?? 0) <= -25) return "watch";
  return "low";
}

function forecastPointSummary(
  label: string,
  riskDirection: "up" | "down",
  projectedChangePct: number | null,
  weeklyChangePct: number | null,
) {
  const projected = formatForecastChange(projectedChangePct);
  const weekly = formatForecastChange(weeklyChangePct);
  if (riskDirection === "up") {
    return `${label} is projected ${projected} vs current week; current week was ${weekly} vs previous week.`;
  }
  return `${label} is projected ${projected} vs current week; current week was ${weekly} vs previous week.`;
}

function forecastSummary(points: ForecastPoint[]) {
  if (points.length === 0) return "Forecasts need at least 14 days of activity history.";
  const critical = points.filter((point) => point.riskLevel === "critical").length;
  const watch = points.filter((point) => point.riskLevel === "watch").length;
  if (critical > 0) return `${critical} critical forecast risks need review before the next 7 days.`;
  if (watch > 0) return `${watch} forecast risks should be watched before the next operating cycle.`;
  return "No major forecast risks detected for the next 7 days.";
}

function riskScore(point: ForecastPoint) {
  if (point.riskLevel === "critical") return 100 + Math.abs(point.projectedChangePct ?? 0);
  if (point.riskLevel === "watch") return 50 + Math.abs(point.projectedChangePct ?? 0);
  return 0;
}

function ratioChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 100);
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function round(value: number) {
  return Number(value.toFixed(1));
}
