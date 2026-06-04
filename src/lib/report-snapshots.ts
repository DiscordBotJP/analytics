import type { ReportSnapshot } from "@prisma/client";
import { getGuildAnalytics } from "@/lib/analytics";
import { evaluateKpiTargets, type KpiTargetResult } from "@/lib/kpi-targets";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

export type ReportSnapshotSummary = {
  generatedAt: string;
  guildName: string;
  windowDays: number;
  healthScore: number;
  totals: {
    messages: number;
    activeMembers: number;
    voiceSeconds: number;
    joins: number;
    leaves: number;
    activationRate: number;
    d7Retention: number;
    moderationActions: number;
  };
  weeklyComparison: {
    messages: number | null;
    activeMembers: number | null;
    voiceHours: number | null;
    moderationActions: number | null;
  };
  onboarding: {
    joined: number;
    activated: number;
    silent: number;
    medianTimeToFirstActionHours: number | null;
  };
  topChannels: Array<{
    id: string;
    name: string;
    messages: number;
    activeMembers: number;
    voiceHours: number;
  }>;
  kpiTargets: KpiTargetResult[];
};

export type ReportSnapshotWithSummary = ReportSnapshot & {
  summary: ReportSnapshotSummary;
};

export type CreateReportSnapshotResult =
  | { ok: true; snapshot: ReportSnapshotWithSummary }
  | {
      ok: false;
      reason: "missing_guild" | "paid_plan_required" | "snapshot_limit" | "missing_analytics";
      limit?: number;
    };

const DEFAULT_SNAPSHOT_TITLE = "Operations snapshot";

export async function createGuildReportSnapshot(input: {
  guildId: string;
  createdBy?: string | null;
  title?: string | null;
  windowDays?: number | null;
}): Promise<CreateReportSnapshotResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: input.guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return { ok: false, reason: "missing_guild" };

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.reportSnapshots) return { ok: false, reason: "paid_plan_required" };

  const existingCount = await prisma.reportSnapshot.count({ where: { guildId: input.guildId } });
  if (existingCount >= limits.reportSnapshotLimit) {
    return { ok: false, reason: "snapshot_limit", limit: limits.reportSnapshotLimit };
  }

  const windowDays = clampWindowDays(input.windowDays ?? 30, limits.historyDays);
  const [analytics, targets] = await Promise.all([
    getGuildAnalytics(input.guildId, windowDays),
    prisma.guildKpiTarget.findMany({
      where: { guildId: input.guildId, enabled: true },
      orderBy: { metric: "asc" },
    }),
  ]);

  if (!analytics) return { ok: false, reason: "missing_analytics" };

  const summary = buildReportSnapshotSummary(analytics, targets);
  const snapshot = await prisma.reportSnapshot.create({
    data: {
      guildId: input.guildId,
      createdBy: input.createdBy ?? null,
      title: normalizeSnapshotTitle(input.title),
      windowDays: analytics.windowDays,
      summaryJson: JSON.stringify(summary),
    },
  });

  await prisma.guildInstallEvent.create({
    data: {
      guildId: input.guildId,
      eventType: "report_snapshot_created",
      metadataJson: JSON.stringify({
        snapshotId: snapshot.id,
        title: snapshot.title,
        windowDays: snapshot.windowDays,
        createdBy: input.createdBy ?? null,
      }),
    },
  }).catch(() => undefined);

  return { ok: true, snapshot: withSummary(snapshot) };
}

export async function listGuildReportSnapshots(guildId: string, take = 6) {
  const snapshots = await getPrisma().reportSnapshot.findMany({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    take,
  });
  return snapshots.map(withSummary);
}

export async function deleteGuildReportSnapshot(guildId: string, snapshotId: string) {
  const result = await getPrisma().reportSnapshot.deleteMany({
    where: { id: snapshotId, guildId },
  });

  if (result.count > 0) {
    await getPrisma().guildInstallEvent.create({
      data: {
        guildId,
        eventType: "report_snapshot_deleted",
        metadataJson: JSON.stringify({ snapshotId }),
      },
    }).catch(() => undefined);
  }
}

export function parseReportSnapshotSummary(value: string | null | undefined): ReportSnapshotSummary {
  if (!value) return emptySnapshotSummary();
  try {
    const parsed = JSON.parse(value) as Partial<ReportSnapshotSummary>;
    return {
      ...emptySnapshotSummary(),
      ...parsed,
      totals: { ...emptySnapshotSummary().totals, ...parsed.totals },
      weeklyComparison: { ...emptySnapshotSummary().weeklyComparison, ...parsed.weeklyComparison },
      onboarding: { ...emptySnapshotSummary().onboarding, ...parsed.onboarding },
      topChannels: Array.isArray(parsed.topChannels) ? parsed.topChannels : [],
      kpiTargets: Array.isArray(parsed.kpiTargets) ? parsed.kpiTargets : [],
    };
  } catch {
    return emptySnapshotSummary();
  }
}

export function snapshotResultText(reason?: string, limit?: number) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "paid_plan_required") return "Report snapshots は Pro 以上で利用できます。";
  if (reason === "snapshot_limit") return `Report snapshots の保存上限に達しました${limit ? ` (${limit})` : ""}。`;
  if (reason === "missing_analytics") return "まだ分析データがありません。";
  return reason ?? "unknown";
}

function buildReportSnapshotSummary(
  analytics: NonNullable<Awaited<ReturnType<typeof getGuildAnalytics>>>,
  targets: Array<{ id?: string; metric: string; targetValue: number; enabled: boolean }>,
): ReportSnapshotSummary {
  return {
    generatedAt: new Date().toISOString(),
    guildName: analytics.guild.name,
    windowDays: analytics.windowDays,
    healthScore: analytics.healthScore,
    totals: {
      messages: analytics.totals.messages,
      activeMembers: analytics.totals.activeMembers,
      voiceSeconds: analytics.totals.voiceSeconds,
      joins: analytics.totals.joins,
      leaves: analytics.totals.leaves,
      activationRate: analytics.totals.activationRate,
      d7Retention: analytics.totals.d7Retention,
      moderationActions: analytics.totals.moderationActions,
    },
    weeklyComparison: {
      messages: analytics.weeklyComparison.messages.changePct,
      activeMembers: analytics.weeklyComparison.activeMembers.changePct,
      voiceHours: analytics.weeklyComparison.voiceHours.changePct,
      moderationActions: analytics.weeklyComparison.moderationActions.changePct,
    },
    onboarding: {
      joined: analytics.onboarding.joined,
      activated: analytics.onboarding.activated,
      silent: analytics.onboarding.silent,
      medianTimeToFirstActionHours: analytics.onboarding.medianTimeToFirstActionHours,
    },
    topChannels: analytics.channels.slice(0, 5).map((channel) => ({
      id: channel.id,
      name: channel.name,
      messages: channel.messages,
      activeMembers: channel.activeMembers,
      voiceHours: channel.voiceHours,
    })),
    kpiTargets: evaluateKpiTargets(analytics, targets),
  };
}

function withSummary(snapshot: ReportSnapshot): ReportSnapshotWithSummary {
  return {
    ...snapshot,
    summary: parseReportSnapshotSummary(snapshot.summaryJson),
  };
}

function normalizeSnapshotTitle(value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return DEFAULT_SNAPSHOT_TITLE;
  return trimmed.slice(0, 80);
}

function clampWindowDays(value: number, maxDays: number) {
  if (!Number.isFinite(value)) return Math.min(30, maxDays);
  return Math.max(7, Math.min(maxDays, Math.floor(value)));
}

function emptySnapshotSummary(): ReportSnapshotSummary {
  return {
    generatedAt: new Date(0).toISOString(),
    guildName: "",
    windowDays: 30,
    healthScore: 0,
    totals: {
      messages: 0,
      activeMembers: 0,
      voiceSeconds: 0,
      joins: 0,
      leaves: 0,
      activationRate: 0,
      d7Retention: 0,
      moderationActions: 0,
    },
    weeklyComparison: {
      messages: null,
      activeMembers: null,
      voiceHours: null,
      moderationActions: null,
    },
    onboarding: {
      joined: 0,
      activated: 0,
      silent: 0,
      medianTimeToFirstActionHours: null,
    },
    topChannels: [],
    kpiTargets: [],
  };
}
