import type { GuildPlan, SubscriptionStatus } from "@prisma/client";

export type PlanDefinition = {
  id: GuildPlan;
  name: string;
  price: string;
  stripePriceEnv?: string;
  limits: {
    historyDays: number;
    trackedChannels: number;
    exports: boolean;
    apiAccess: boolean;
    apiRequestsPerMinute: number;
    eventExplorer: boolean;
    aiInsightsPerWeek: number;
    retentionCohorts: boolean;
    anomalyAlerts: boolean;
    forecasts: boolean;
    operatingBriefs: boolean;
    mediaKit: boolean;
    drilldowns: boolean;
    statCounters: boolean;
    kpiTargets: boolean;
    reportSnapshots: boolean;
    reportSnapshotLimit: number;
    customMonitors: boolean;
    customMonitorLimit: number;
    savedViews: boolean;
    savedViewLimit: number;
    customSegments: boolean;
    annotations: boolean;
    annotationLimit: number;
    inviteCampaigns: boolean;
    inviteCampaignLimit: number;
    playbooks: boolean;
    playbookLimit: number;
    retentionRisk: boolean;
    weeklyComparison: boolean;
    roleSegments: boolean;
    moderationOps: boolean;
  };
};

export const PLANS: Record<GuildPlan, PlanDefinition> = {
  FREE: {
    id: "FREE",
    name: "Free",
    price: "¥0",
    limits: {
      historyDays: 30,
      trackedChannels: 10,
      exports: false,
      apiAccess: false,
      apiRequestsPerMinute: 0,
      eventExplorer: false,
      aiInsightsPerWeek: 3,
      retentionCohorts: true,
      anomalyAlerts: false,
      forecasts: false,
      operatingBriefs: false,
      mediaKit: false,
      drilldowns: false,
      statCounters: false,
      kpiTargets: false,
      reportSnapshots: false,
      reportSnapshotLimit: 0,
      customMonitors: false,
      customMonitorLimit: 0,
      savedViews: false,
      savedViewLimit: 0,
      customSegments: false,
      annotations: false,
      annotationLimit: 0,
      inviteCampaigns: false,
      inviteCampaignLimit: 0,
      playbooks: false,
      playbookLimit: 0,
      retentionRisk: false,
      weeklyComparison: false,
      roleSegments: false,
      moderationOps: false,
    },
  },
  PRO: {
    id: "PRO",
    name: "Pro",
    price: "¥2,400/月",
    stripePriceEnv: "STRIPE_PRICE_PRO",
    limits: {
      historyDays: 365,
      trackedChannels: 100,
      exports: true,
      apiAccess: false,
      apiRequestsPerMinute: 0,
      eventExplorer: false,
      aiInsightsPerWeek: 30,
      retentionCohorts: true,
      anomalyAlerts: true,
      forecasts: true,
      operatingBriefs: true,
      mediaKit: true,
      drilldowns: true,
      statCounters: true,
      kpiTargets: true,
      reportSnapshots: true,
      reportSnapshotLimit: 25,
      customMonitors: true,
      customMonitorLimit: 10,
      savedViews: true,
      savedViewLimit: 25,
      customSegments: true,
      annotations: true,
      annotationLimit: 100,
      inviteCampaigns: true,
      inviteCampaignLimit: 25,
      playbooks: true,
      playbookLimit: 5,
      retentionRisk: true,
      weeklyComparison: true,
      roleSegments: true,
      moderationOps: true,
    },
  },
  BUSINESS: {
    id: "BUSINESS",
    name: "Business",
    price: "¥9,800/月",
    stripePriceEnv: "STRIPE_PRICE_BUSINESS",
    limits: {
      historyDays: 1095,
      trackedChannels: 500,
      exports: true,
      apiAccess: true,
      apiRequestsPerMinute: 120,
      eventExplorer: true,
      aiInsightsPerWeek: 200,
      retentionCohorts: true,
      anomalyAlerts: true,
      forecasts: true,
      operatingBriefs: true,
      mediaKit: true,
      drilldowns: true,
      statCounters: true,
      kpiTargets: true,
      reportSnapshots: true,
      reportSnapshotLimit: 100,
      customMonitors: true,
      customMonitorLimit: 50,
      savedViews: true,
      savedViewLimit: 100,
      customSegments: true,
      annotations: true,
      annotationLimit: 500,
      inviteCampaigns: true,
      inviteCampaignLimit: 100,
      playbooks: true,
      playbookLimit: 10,
      retentionRisk: true,
      weeklyComparison: true,
      roleSegments: true,
      moderationOps: true,
    },
  },
};

export function getPlan(plan?: GuildPlan | null) {
  return PLANS[plan ?? "FREE"];
}

export function isPaidPlan(plan?: GuildPlan | null) {
  return plan === "PRO" || plan === "BUSINESS";
}

export type EffectivePlanSource = {
  config?: { plan?: GuildPlan | null } | null;
  subscription?: EffectiveSubscription;
} | null | undefined;

export type EffectiveSubscription = {
  plan?: GuildPlan | null;
  status?: SubscriptionStatus | null;
} | null | undefined;

const ENTITLED_SUBSCRIPTION_STATUSES = new Set<SubscriptionStatus>(["ACTIVE", "TRIALING", "PAST_DUE"]);

export function hasPaidEntitlement(subscription: EffectiveSubscription) {
  return Boolean(
    subscription &&
      subscription.status &&
      ENTITLED_SUBSCRIPTION_STATUSES.has(subscription.status),
  );
}

export function effectiveGuildPlan(source: EffectivePlanSource): GuildPlan {
  if (source?.subscription?.plan && hasPaidEntitlement(source.subscription)) return source.subscription.plan;
  return source?.config?.plan ?? "FREE";
}

export function canExportKind(plan: GuildPlan | null | undefined, kind: string) {
  const limits = getPlan(plan).limits;
  if (!limits.exports) return false;
  if (kind === "roles") return limits.roleSegments;
  if (kind === "moderation") return limits.moderationOps;
  if (kind === "weekly") return limits.weeklyComparison;
  return true;
}
