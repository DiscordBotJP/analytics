import type { GuildAnalytics } from "@/lib/analytics";
import { getGuildAnalytics } from "@/lib/analytics";
import type { CustomMonitorEvaluation } from "@/lib/custom-monitors";
import { evaluateGuildCustomMonitors, formatCustomMonitorValue } from "@/lib/custom-monitors";
import type { ForecastReport } from "@/lib/forecasts";
import { buildForecastReport, formatForecastChange, formatForecastValue } from "@/lib/forecasts";
import { evaluateKpiTargets, formatKpiTargetValue, type KpiTargetResult } from "@/lib/kpi-targets";
import type { GrowthPlaybook } from "@/lib/playbooks";
import { generateGuildPlaybooks, playbookPriorityLabel } from "@/lib/playbooks";
import { getPrisma } from "@/lib/prisma";
import type { RetentionRiskReport } from "@/lib/retention-risks";
import { getGuildRetentionRisks } from "@/lib/retention-risks";
import { compactNumber, formatHours, percent } from "@/lib/utils";

export type OperatingBriefStatus = "good" | "watch" | "critical";

export type OperatingBriefItem = {
  title: string;
  detail: string;
  status: OperatingBriefStatus;
  href?: string;
  command?: string;
};

export type OperatingBrief = {
  guild: GuildAnalytics["guild"];
  allowed: boolean;
  generatedAt: string;
  windowDays: number;
  score: number;
  headline: string;
  summary: string;
  wins: OperatingBriefItem[];
  risks: OperatingBriefItem[];
  actions: OperatingBriefItem[];
};

export function buildOperatingBrief(input: {
  analytics: GuildAnalytics;
  forecast: ForecastReport;
  playbooks: GrowthPlaybook[];
  retentionRisks: RetentionRiskReport | null;
  customMonitorEvaluations: CustomMonitorEvaluation[];
  kpiTargets: KpiTargetResult[];
}): OperatingBrief {
  const allowed = input.analytics.planLimits.operatingBriefs;
  const generatedAt = new Date().toISOString();
  const empty = {
    guild: input.analytics.guild,
    allowed,
    generatedAt,
    windowDays: input.analytics.windowDays,
    score: input.analytics.healthScore,
    headline: "Weekly operating briefs are available on Pro and Business.",
    summary: "Upgrade to combine forecasts, playbooks, retention risks, custom monitors, and KPI targets into one operating review.",
    wins: [],
    risks: [],
    actions: [],
  };

  if (!allowed) return empty;

  const wins = uniqueItems(buildWins(input)).slice(0, 5);
  const risks = uniqueItems(buildRisks(input)).slice(0, 6);
  const actions = uniqueItems(buildActions(input)).slice(0, 6);
  const score = briefScore(input.analytics.healthScore, wins, risks);

  return {
    guild: input.analytics.guild,
    allowed,
    generatedAt,
    windowDays: input.analytics.windowDays,
    score,
    headline: briefHeadline(score, risks, actions),
    summary: briefSummary(input.analytics, risks, actions),
    wins,
    risks,
    actions,
  };
}

export async function getGuildOperatingBrief(guildId: string, requestedDays = 30) {
  const prisma = getPrisma();
  const analytics = await getGuildAnalytics(guildId, requestedDays);
  if (!analytics) return null;

  const [targets, retentionRisks, customMonitorEvaluations] = await Promise.all([
    prisma.guildKpiTarget.findMany({
      where: { guildId, enabled: true },
      orderBy: { metric: "asc" },
      select: { id: true, metric: true, targetValue: true, enabled: true },
    }),
    getGuildRetentionRisks(guildId, 8),
    evaluateGuildCustomMonitors(guildId),
  ]);

  return buildOperatingBrief({
    analytics,
    forecast: buildForecastReport(analytics),
    playbooks: generateGuildPlaybooks(analytics),
    retentionRisks,
    customMonitorEvaluations,
    kpiTargets: evaluateKpiTargets(analytics, targets),
  });
}

function buildWins(input: {
  analytics: GuildAnalytics;
  forecast: ForecastReport;
  customMonitorEvaluations: CustomMonitorEvaluation[];
  kpiTargets: KpiTargetResult[];
}) {
  const wins: OperatingBriefItem[] = [];
  const { analytics } = input;

  if (analytics.healthScore >= 75) {
    wins.push({
      title: "Healthy operating baseline",
      detail: `Health score is ${analytics.healthScore}/100 across the current ${analytics.windowDays}d window.`,
      status: "good",
    });
  }

  for (const metric of weeklyWins(analytics)) wins.push(metric);

  if (analytics.totals.d7Retention >= 35) {
    wins.push({
      title: "D7 retention is above baseline",
      detail: `Current D7 retention is ${percent(analytics.totals.d7Retention)} across ${compactNumber(analytics.totals.joins)} joins.`,
      status: "good",
      href: `/guild/${analytics.guild.id}#retention`,
      command: "/cohort start:<YYYY-MM-DD>",
    });
  }

  if (input.forecast.allowed && input.forecast.points.length > 0 && input.forecast.topRisks.length === 0) {
    wins.push({
      title: "Forecasts are stable",
      detail: "No major next-7-day forecast risks were detected for activity, joins, voice, or moderation.",
      status: "good",
      command: "/forecast",
    });
  }

  if (input.customMonitorEvaluations.length > 0 && input.customMonitorEvaluations.every((evaluation) => !evaluation.breached)) {
    wins.push({
      title: "Custom monitors are clear",
      detail: `${input.customMonitorEvaluations.length} admin-defined monitor thresholds are currently OK.`,
      status: "good",
      href: `/guild/${analytics.guild.id}#custom-monitors`,
      command: "/monitor status",
    });
  }

  const configuredTargets = input.kpiTargets.length;
  const metTargets = input.kpiTargets.filter((target) => target.met).length;
  if (configuredTargets > 0 && metTargets === configuredTargets) {
    wins.push({
      title: "KPI targets are met",
      detail: `${metTargets}/${configuredTargets} configured operating targets are at or above goal.`,
      status: "good",
      href: `/guild/${analytics.guild.id}#kpi-targets`,
      command: "/targets status",
    });
  }

  return wins;
}

function buildRisks(input: {
  analytics: GuildAnalytics;
  forecast: ForecastReport;
  retentionRisks: RetentionRiskReport | null;
  customMonitorEvaluations: CustomMonitorEvaluation[];
  kpiTargets: KpiTargetResult[];
}) {
  const risks: OperatingBriefItem[] = [];
  const { analytics } = input;

  if (analytics.healthScore < 70) {
    risks.push({
      title: "Health score needs review",
      detail: `Health is ${analytics.healthScore}/100. Start with the largest activity, retention, or moderation movement this week.`,
      status: analytics.healthScore < 50 ? "critical" : "watch",
    });
  }

  const weekly = analytics.weeklyComparison;
  if (weekly.messages.changePct !== null && weekly.messages.changePct <= -25) {
    risks.push({
      title: "Message activity dropped",
      detail: `${compactNumber(weekly.messages.current)} messages this week (${formatSignedPercent(weekly.messages.changePct)} vs previous week).`,
      status: weekly.messages.changePct <= -45 ? "critical" : "watch",
      href: `/guild/${analytics.guild.id}#activity`,
    });
  }
  if (weekly.activeMembers.changePct !== null && weekly.activeMembers.changePct <= -25) {
    risks.push({
      title: "Active member-days dropped",
      detail: `${compactNumber(weekly.activeMembers.current)} active member-days this week (${formatSignedPercent(weekly.activeMembers.changePct)} vs previous week).`,
      status: weekly.activeMembers.changePct <= -45 ? "critical" : "watch",
    });
  }

  for (const point of input.forecast.topRisks) {
    risks.push({
      title: `${point.label} forecast risk`,
      detail: `Projected ${formatForecastValue(point, point.projected7)} next week (${formatForecastChange(point.projectedChangePct)} vs current).`,
      status: point.riskLevel === "critical" ? "critical" : "watch",
      command: "/forecast",
    });
  }

  const retention = input.retentionRisks;
  if (retention?.allowed && retention.totals.members > 0 && retention.totals.riskyMembers > 0) {
    risks.push({
      title: "Member retention risk is elevated",
      detail: `${compactNumber(retention.totals.riskyMembers)} members at risk (${percent(retention.totals.riskRate)}), including ${compactNumber(retention.totals.criticalMembers)} critical.`,
      status: retention.totals.criticalMembers > 0 || retention.totals.riskRate >= 25 ? "critical" : "watch",
      href: `/guild/${analytics.guild.id}#retention-risks`,
      command: "/risks",
    });
  }

  for (const target of input.kpiTargets.filter((target) => !target.met).slice(0, 3)) {
    risks.push({
      title: `${target.label} is below target`,
      detail: `Current ${formatKpiTargetValue(target.metric, target.currentValue)}, target ${formatKpiTargetValue(target.metric, target.targetValue)} (${formatKpiTargetValue(target.metric, target.delta, true)}).`,
      status: target.delta <= -15 ? "critical" : "watch",
      href: `/guild/${analytics.guild.id}#kpi-targets`,
      command: "/targets status",
    });
  }

  for (const evaluation of input.customMonitorEvaluations.filter((evaluation) => evaluation.breached).slice(0, 3)) {
    risks.push({
      title: `Monitor breached: ${evaluation.monitor.name}`,
      detail: `${evaluation.metricLabel} is ${formatCustomMonitorValue(evaluation.metric, evaluation.currentValue)} against ${formatCustomMonitorValue(evaluation.metric, evaluation.threshold)} over ${evaluation.monitor.windowDays}d.`,
      status: "critical",
      href: `/guild/${analytics.guild.id}#custom-monitors`,
      command: "/monitor status",
    });
  }

  return risks;
}

function buildActions(input: {
  analytics: GuildAnalytics;
  forecast: ForecastReport;
  playbooks: GrowthPlaybook[];
  retentionRisks: RetentionRiskReport | null;
  customMonitorEvaluations: CustomMonitorEvaluation[];
  kpiTargets: KpiTargetResult[];
}) {
  const actions: OperatingBriefItem[] = [];
  const guildHref = `/guild/${input.analytics.guild.id}`;

  for (const playbook of input.playbooks.slice(0, 3)) {
    actions.push({
      title: playbook.title,
      detail: `${playbookPriorityLabel(playbook.priority)} priority. ${playbook.impact}`,
      status: playbook.priority === "critical" ? "critical" : playbook.priority === "high" ? "watch" : "good",
      href: playbook.href,
      command: playbook.botCommandHint,
    });
  }

  const firstForecastRisk = input.forecast.topRisks[0];
  if (firstForecastRisk) {
    actions.push({
      title: `Act before ${firstForecastRisk.label.toLowerCase()} moves`,
      detail: firstForecastRisk.recommendation,
      status: firstForecastRisk.riskLevel === "critical" ? "critical" : "watch",
      command: "/forecast",
    });
  }

  for (const recommendation of input.retentionRisks?.recommendations.slice(0, 2) ?? []) {
    actions.push({
      title: "Retention follow-up",
      detail: recommendation,
      status: "watch",
      href: `${guildHref}#retention-risks`,
      command: "/risks",
    });
  }

  const breached = input.customMonitorEvaluations.find((evaluation) => evaluation.breached);
  if (breached) {
    actions.push({
      title: "Inspect custom monitor breach",
      detail: `Review ${breached.monitor.name}, then send an update to the configured Discord operations channel.`,
      status: "critical",
      href: `${guildHref}#custom-monitors`,
      command: "/monitor status",
    });
  }

  const missedTarget = input.kpiTargets.find((target) => !target.met);
  if (missedTarget) {
    actions.push({
      title: `Assign owner for ${missedTarget.label}`,
      detail: `Close a ${formatKpiTargetValue(missedTarget.metric, missedTarget.delta, true)} gap against the configured target.`,
      status: missedTarget.delta <= -15 ? "critical" : "watch",
      href: `${guildHref}#kpi-targets`,
      command: "/targets status",
    });
  }

  if (actions.length === 0) {
    actions.push({
      title: "Save this week's baseline",
      detail: "Create a report snapshot and keep the same operating cadence for the next review.",
      status: "good",
      href: guildHref,
      command: "/snapshot create",
    });
  }

  return actions;
}

function weeklyWins(analytics: GuildAnalytics) {
  const wins: OperatingBriefItem[] = [];
  const metrics = [
    {
      title: "Message activity improved",
      metric: analytics.weeklyComparison.messages,
      detail: (change: number) =>
        `${compactNumber(analytics.weeklyComparison.messages.current)} messages this week (${formatSignedPercent(change)} vs previous week).`,
      href: `/guild/${analytics.guild.id}#activity`,
    },
    {
      title: "Active member-days improved",
      metric: analytics.weeklyComparison.activeMembers,
      detail: (change: number) =>
        `${compactNumber(analytics.weeklyComparison.activeMembers.current)} active member-days this week (${formatSignedPercent(change)} vs previous week).`,
    },
    {
      title: "Voice participation improved",
      metric: analytics.weeklyComparison.voiceHours,
      detail: (change: number) =>
        `${formatHours(Math.round(analytics.weeklyComparison.voiceHours.current * 3600))} voice this week (${formatSignedPercent(change)} vs previous week).`,
    },
    {
      title: "Join volume improved",
      metric: analytics.weeklyComparison.joins,
      detail: (change: number) =>
        `${compactNumber(analytics.weeklyComparison.joins.current)} joins this week (${formatSignedPercent(change)} vs previous week).`,
    },
  ];

  for (const item of metrics) {
    if (item.metric.changePct !== null && item.metric.changePct >= 15) {
      wins.push({
        title: item.title,
        detail: item.detail(item.metric.changePct),
        status: "good",
        href: item.href,
      });
    }
  }
  return wins;
}

function briefScore(baseHealth: number, wins: OperatingBriefItem[], risks: OperatingBriefItem[]) {
  const penalty = risks.reduce((total, risk) => total + (risk.status === "critical" ? 14 : 7), 0);
  const bonus = Math.min(8, wins.length * 2);
  return Math.max(0, Math.min(100, Math.round(baseHealth - penalty + bonus)));
}

function briefHeadline(score: number, risks: OperatingBriefItem[], actions: OperatingBriefItem[]) {
  const critical = risks.filter((risk) => risk.status === "critical").length;
  const watch = risks.filter((risk) => risk.status === "watch").length;
  if (critical > 0) return `${critical} critical operating risk${critical === 1 ? "" : "s"} need owner attention this week.`;
  if (watch > 0) return `${watch} watch item${watch === 1 ? "" : "s"} should be reviewed before the next cycle.`;
  if (actions.some((action) => action.status === "good")) return "Operating baseline is steady; preserve cadence and snapshot the week.";
  if (score >= 80) return "Community operations are ready for a steady week.";
  return "No critical risks detected; use the top action to keep momentum.";
}

function briefSummary(analytics: GuildAnalytics, risks: OperatingBriefItem[], actions: OperatingBriefItem[]) {
  const riskText = risks.length > 0 ? `${risks.length} risk${risks.length === 1 ? "" : "s"}` : "no major risks";
  const actionText = actions.length > 0 ? actions[0].title : "save a weekly snapshot";
  return [
    `${compactNumber(analytics.totals.messages)} messages`,
    `${compactNumber(analytics.totals.activeMembers)} active members`,
    `D7 ${percent(analytics.totals.d7Retention)}`,
    `${riskText}`,
    `next: ${actionText}`,
  ].join(" · ");
}

function uniqueItems(items: OperatingBriefItem[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.title}:${item.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function formatSignedPercent(value: number) {
  return value > 0 ? `+${percent(value)}` : percent(value);
}
