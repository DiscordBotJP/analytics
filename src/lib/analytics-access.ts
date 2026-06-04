import type { ComparisonMetric, DashboardInsight, GuildAnalytics, ModerationAnalytics, WeeklyComparison } from "@/lib/analytics";

export function redactAnalyticsForPlan(analytics: GuildAnalytics): GuildAnalytics {
  const moderationAllowed = analytics.planLimits.moderationOps;

  return {
    ...analytics,
    daily: moderationAllowed
      ? analytics.daily
      : analytics.daily.map((point) => ({
          ...point,
          moderationActions: 0,
        })),
    roles: analytics.planLimits.roleSegments ? analytics.roles : [],
    acquisition: analytics.planLimits.inviteCampaigns
      ? analytics.acquisition
      : analytics.acquisition.map((invite) => ({
          ...invite,
          campaignId: null,
          campaignName: null,
          campaignSource: null,
          campaignOwner: null,
        })),
    moderation: moderationAllowed ? analytics.moderation : emptyModerationAnalytics(),
    weeklyComparison: redactWeeklyComparison(analytics),
    insights: analytics.insights.filter((insight) => isInsightAllowed(insight, analytics.planLimits)),
    totals: {
      ...analytics.totals,
      moderationActions: moderationAllowed ? analytics.totals.moderationActions : 0,
    },
  };
}

function redactWeeklyComparison(analytics: GuildAnalytics): WeeklyComparison {
  if (!analytics.planLimits.weeklyComparison) return emptyWeeklyComparison();
  if (analytics.planLimits.moderationOps) return analytics.weeklyComparison;

  return {
    ...analytics.weeklyComparison,
    moderationActions: emptyComparisonMetric(),
  };
}

function isInsightAllowed(insight: DashboardInsight, limits: GuildAnalytics["planLimits"]) {
  if (!limits.roleSegments && (insight.title.includes("ロール") || insight.body.includes("ロール"))) return false;
  if (
    !limits.moderationOps &&
    (insight.type === "MODERATION" || insight.title.includes("モデレーション") || insight.body.includes("監査ログ"))
  ) {
    return false;
  }
  if (!limits.weeklyComparison && (insight.body.includes("前週比") || insight.body.includes("過去 7 日") || insight.title.includes("直近"))) {
    return false;
  }
  return true;
}

function emptyModerationAnalytics(): ModerationAnalytics {
  return {
    actions: [],
    moderators: [],
    reasonRate: 0,
    uniqueModerators: 0,
    highRiskActions: 0,
  };
}

function emptyWeeklyComparison(): WeeklyComparison {
  return {
    messages: emptyComparisonMetric(),
    activeMembers: emptyComparisonMetric(),
    voiceHours: emptyComparisonMetric(),
    joins: emptyComparisonMetric(),
    moderationActions: emptyComparisonMetric(),
  };
}

function emptyComparisonMetric(): ComparisonMetric {
  return {
    current: 0,
    previous: 0,
    delta: 0,
    changePct: null,
  };
}
