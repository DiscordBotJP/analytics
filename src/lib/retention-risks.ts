import type { GuildPlan } from "@prisma/client";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays, startOfUtcDay } from "@/lib/utils";

export type RetentionRiskLevel = "critical" | "watch" | "silent_newcomer";

export type RetentionRiskMember = {
  userId: string;
  displayName: string;
  riskLevel: RetentionRiskLevel;
  riskScore: number;
  reason: string;
  recommendedAction: string;
  joinedAt: string | null;
  lastActiveAt: string | null;
  daysSinceJoin: number | null;
  daysSinceLastActive: number | null;
  firstActionType: "message" | "voice" | null;
  inviteCode: string | null;
  campaignId: string | null;
  campaignName: string | null;
  campaignSource: string | null;
  campaignOwner: string | null;
  roles: Array<{ id: string; name: string; color: number }>;
};

export type RetentionRiskRolePoint = {
  id: string;
  name: string;
  color: number;
  members: number;
  riskyMembers: number;
  criticalMembers: number;
  silentNewcomers: number;
  riskRate: number;
};

export type RetentionRiskCampaignPoint = {
  id: string;
  name: string;
  source: string | null;
  owner: string | null;
  members: number;
  riskyMembers: number;
  criticalMembers: number;
  silentNewcomers: number;
  riskRate: number;
};

export type RetentionRiskReport = {
  guild: {
    id: string;
    name: string;
    icon: string | null;
    plan: GuildPlan;
  };
  allowed: boolean;
  generatedAt: string;
  windows: {
    activeDays: number;
    watchAfterDays: number;
    criticalAfterDays: number;
    onboardingWindowDays: number;
  };
  totals: {
    members: number;
    activeLast7: number;
    riskyMembers: number;
    criticalMembers: number;
    watchMembers: number;
    silentNewcomers: number;
    neverActivated: number;
    riskRate: number;
  };
  members: RetentionRiskMember[];
  roleBreakdown: RetentionRiskRolePoint[];
  campaignBreakdown: RetentionRiskCampaignPoint[];
  recommendations: string[];
  planLimits: ReturnType<typeof getPlan>["limits"];
};

type RiskRecord = {
  userId: string;
  username: string | null;
  displayName: string | null;
  joinedAt: Date | null;
  firstMessageAt: Date | null;
  firstVoiceAt: Date | null;
  lastActiveAt: Date | null;
  inviteCode: string | null;
  roleMemberships: Array<{
    role: { id: string; name: string; color: number; position: number };
  }>;
};

type InviteCampaignMeta = {
  id: string;
  name: string;
  source: string | null;
  owner: string | null;
};

const WATCH_AFTER_DAYS = 14;
const CRITICAL_AFTER_DAYS = 30;
const ACTIVE_DAYS = 7;

export async function getGuildRetentionRisks(guildId: string, take = 12): Promise<RetentionRiskReport | null> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return null;

  const plan = effectiveGuildPlan(guild);
  const planLimits = getPlan(plan).limits;
  const onboardingWindowDays = guild.config?.onboardingWindowDays ?? 7;
  const now = new Date();
  const base = {
    guild: {
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      plan,
    },
    allowed: planLimits.retentionRisk,
    generatedAt: now.toISOString(),
    windows: {
      activeDays: ACTIVE_DAYS,
      watchAfterDays: WATCH_AFTER_DAYS,
      criticalAfterDays: CRITICAL_AFTER_DAYS,
      onboardingWindowDays,
    },
    totals: emptyTotals(),
    members: [],
    roleBreakdown: [],
    campaignBreakdown: [],
    recommendations: [],
    planLimits,
  };

  if (!planLimits.retentionRisk) return base;

  const activeSince = addUtcDays(startOfUtcDay(now), -ACTIVE_DAYS + 1);
  const [members, activeRows, invites] = await Promise.all([
    prisma.guildMember.findMany({
      where: { guildId, bot: false, leftAt: null },
      select: {
        userId: true,
        username: true,
        displayName: true,
        joinedAt: true,
        firstMessageAt: true,
        firstVoiceAt: true,
        lastActiveAt: true,
        inviteCode: true,
        roleMemberships: {
          select: {
            role: { select: { id: true, name: true, color: true, position: true } },
          },
        },
      },
      orderBy: [{ lastActiveAt: "asc" }, { joinedAt: "asc" }],
    }),
    prisma.memberDailyMetric.findMany({
      where: { guildId, date: { gte: activeSince }, active: true },
      select: { userId: true },
      distinct: ["userId"],
    }),
    prisma.guildInvite.findMany({
      where: { guildId },
      select: {
        code: true,
        campaign: { select: { id: true, name: true, source: true, owner: true } },
      },
    }),
  ]);

  const activeLast7 = new Set(activeRows.map((row) => row.userId));
  const inviteCampaigns = new Map(
    invites
      .filter((invite): invite is { code: string; campaign: InviteCampaignMeta } => Boolean(invite.campaign))
      .map((invite) => [invite.code, invite.campaign]),
  );
  const riskMembers = members
    .map((member) => buildRiskMember(member, inviteCampaigns.get(member.inviteCode ?? ""), now, onboardingWindowDays))
    .filter((member): member is RetentionRiskMember => Boolean(member))
    .sort((left, right) => right.riskScore - left.riskScore)
    .slice(0, Math.max(1, Math.min(50, take)));

  const allRiskMembers = members
    .map((member) => buildRiskMember(member, inviteCampaigns.get(member.inviteCode ?? ""), now, onboardingWindowDays))
    .filter((member): member is RetentionRiskMember => Boolean(member));
  const totals = {
    members: members.length,
    activeLast7: activeLast7.size,
    riskyMembers: allRiskMembers.length,
    criticalMembers: allRiskMembers.filter((member) => member.riskLevel === "critical").length,
    watchMembers: allRiskMembers.filter((member) => member.riskLevel === "watch").length,
    silentNewcomers: allRiskMembers.filter((member) => member.riskLevel === "silent_newcomer").length,
    neverActivated: members.filter((member) => !member.firstMessageAt && !member.firstVoiceAt).length,
    riskRate: ratio(allRiskMembers.length, members.length),
  };

  return {
    ...base,
    totals,
    members: riskMembers,
    roleBreakdown: buildRoleBreakdown(members, allRiskMembers),
    campaignBreakdown: buildCampaignBreakdown(members, allRiskMembers, inviteCampaigns),
    recommendations: buildRecommendations(totals, allRiskMembers),
  };
}

function buildRiskMember(
  member: RiskRecord,
  campaign: InviteCampaignMeta | undefined,
  now: Date,
  onboardingWindowDays: number,
): RetentionRiskMember | null {
  const firstActionAt = firstActionDate(member);
  const firstActionType = member.firstMessageAt
    ? member.firstVoiceAt && member.firstVoiceAt < member.firstMessageAt
      ? "voice"
      : "message"
    : member.firstVoiceAt
      ? "voice"
      : null;
  const daysSinceJoin = member.joinedAt ? daysBetween(member.joinedAt, now) : null;
  const daysSinceLastActive = member.lastActiveAt ? daysBetween(member.lastActiveAt, now) : null;
  const neverActivated = !firstActionAt;
  const silentPastOnboarding = neverActivated && (daysSinceJoin ?? 0) >= onboardingWindowDays;
  const inactive = daysSinceLastActive !== null && daysSinceLastActive >= WATCH_AFTER_DAYS;

  if (!silentPastOnboarding && !inactive) return null;

  let riskLevel: RetentionRiskLevel = "watch";
  let reason = "";
  let recommendedAction = "";
  let riskScore = 50;

  if (silentPastOnboarding) {
    riskLevel = "silent_newcomer";
    riskScore = Math.min(92, 55 + Math.max(0, (daysSinceJoin ?? 0) - onboardingWindowDays) * 4);
    reason = `No first message or voice activity ${daysSinceJoin ?? 0} days after joining.`;
    recommendedAction = "Check the invite promise, welcome path, and first-action channel for this newcomer group.";
  }

  if (inactive) {
    const inactiveDays = daysSinceLastActive ?? 0;
    riskLevel = inactiveDays >= CRITICAL_AFTER_DAYS ? "critical" : "watch";
    riskScore = Math.min(100, inactiveDays >= CRITICAL_AFTER_DAYS ? 78 + (inactiveDays - CRITICAL_AFTER_DAYS) : 50 + inactiveDays);
    reason = `No message or completed voice activity for ${inactiveDays} days.`;
    recommendedAction = "Route a role owner toward a lightweight event, check-in prompt, or high-signal channel invitation.";
  }

  return {
    userId: member.userId,
    displayName: member.displayName ?? member.username ?? member.userId,
    riskLevel,
    riskScore,
    reason,
    recommendedAction,
    joinedAt: member.joinedAt?.toISOString() ?? null,
    lastActiveAt: member.lastActiveAt?.toISOString() ?? null,
    daysSinceJoin,
    daysSinceLastActive,
    firstActionType,
    inviteCode: member.inviteCode,
    campaignId: campaign?.id ?? null,
    campaignName: campaign?.name ?? null,
    campaignSource: campaign?.source ?? null,
    campaignOwner: campaign?.owner ?? null,
    roles: member.roleMemberships
      .map((membership) => membership.role)
      .sort((left, right) => right.position - left.position)
      .slice(0, 6)
      .map((role) => ({ id: role.id, name: role.name, color: role.color })),
  };
}

function buildRoleBreakdown(members: RiskRecord[], riskMembers: RetentionRiskMember[]): RetentionRiskRolePoint[] {
  const riskByUserId = new Map(riskMembers.map((member) => [member.userId, member]));
  const buckets = new Map<string, RetentionRiskRolePoint>();

  for (const member of members) {
    for (const membership of member.roleMemberships) {
      const role = membership.role;
      const bucket = buckets.get(role.id) ?? {
        id: role.id,
        name: role.name,
        color: role.color,
        members: 0,
        riskyMembers: 0,
        criticalMembers: 0,
        silentNewcomers: 0,
        riskRate: 0,
      };
      bucket.members += 1;
      const risk = riskByUserId.get(member.userId);
      if (risk) {
        bucket.riskyMembers += 1;
        if (risk.riskLevel === "critical") bucket.criticalMembers += 1;
        if (risk.riskLevel === "silent_newcomer") bucket.silentNewcomers += 1;
      }
      buckets.set(role.id, bucket);
    }
  }

  return [...buckets.values()]
    .map((bucket) => ({ ...bucket, riskRate: ratio(bucket.riskyMembers, bucket.members) }))
    .filter((bucket) => bucket.members >= 2 || bucket.riskyMembers > 0)
    .sort((left, right) => right.riskyMembers + right.riskRate / 10 - (left.riskyMembers + left.riskRate / 10))
    .slice(0, 8);
}

function buildCampaignBreakdown(
  members: RiskRecord[],
  riskMembers: RetentionRiskMember[],
  inviteCampaigns: Map<string, InviteCampaignMeta>,
): RetentionRiskCampaignPoint[] {
  const riskByUserId = new Map(riskMembers.map((member) => [member.userId, member]));
  const buckets = new Map<string, RetentionRiskCampaignPoint>();

  for (const member of members) {
    const campaign = inviteCampaigns.get(member.inviteCode ?? "");
    if (!campaign) continue;

    const bucket = buckets.get(campaign.id) ?? {
      id: campaign.id,
      name: campaign.name,
      source: campaign.source,
      owner: campaign.owner,
      members: 0,
      riskyMembers: 0,
      criticalMembers: 0,
      silentNewcomers: 0,
      riskRate: 0,
    };
    bucket.members += 1;
    const risk = riskByUserId.get(member.userId);
    if (risk) {
      bucket.riskyMembers += 1;
      if (risk.riskLevel === "critical") bucket.criticalMembers += 1;
      if (risk.riskLevel === "silent_newcomer") bucket.silentNewcomers += 1;
    }
    buckets.set(campaign.id, bucket);
  }

  return [...buckets.values()]
    .map((bucket) => ({ ...bucket, riskRate: ratio(bucket.riskyMembers, bucket.members) }))
    .filter((bucket) => bucket.members >= 2 || bucket.riskyMembers > 0)
    .sort((left, right) => right.riskyMembers + right.riskRate / 10 - (left.riskyMembers + left.riskRate / 10))
    .slice(0, 8);
}

function buildRecommendations(totals: RetentionRiskReport["totals"], riskMembers: RetentionRiskMember[]) {
  const recommendations = [];
  if (totals.silentNewcomers > 0) {
    recommendations.push("Review welcome prompts and first-action channels for silent newcomers before the next cohort matures.");
  }
  if (totals.criticalMembers > 0) {
    recommendations.push("Ask role owners to run a low-pressure reactivation touchpoint for critical inactive members.");
  }
  if (riskMembers.some((member) => member.campaignName)) {
    recommendations.push("Compare risky members by invite campaign and reuse the strongest acquisition promise for follow-up copy.");
  }
  if (totals.riskRate >= 25) {
    recommendations.push("Create a weekly retention review around role segments with elevated risk instead of broad server-wide pings.");
  }
  if (recommendations.length === 0) {
    recommendations.push("Keep monitoring inactive streaks and save a report snapshot before the next campaign or event.");
  }
  return recommendations.slice(0, 4);
}

function firstActionDate(member: Pick<RiskRecord, "firstMessageAt" | "firstVoiceAt">) {
  if (member.firstMessageAt && member.firstVoiceAt) {
    return member.firstMessageAt < member.firstVoiceAt ? member.firstMessageAt : member.firstVoiceAt;
  }
  return member.firstMessageAt ?? member.firstVoiceAt;
}

function daysBetween(from: Date, to: Date) {
  return Math.max(0, Math.floor((startOfUtcDay(to).getTime() - startOfUtcDay(from).getTime()) / 86_400_000));
}

function ratio(numerator: number, denominator: number) {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 100);
}

function emptyTotals(): RetentionRiskReport["totals"] {
  return {
    members: 0,
    activeLast7: 0,
    riskyMembers: 0,
    criticalMembers: 0,
    watchMembers: 0,
    silentNewcomers: 0,
    neverActivated: 0,
    riskRate: 0,
  };
}
