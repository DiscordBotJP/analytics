import type { GuildPlan } from "@prisma/client";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays, safeJson, startOfUtcDay, toDateKey } from "@/lib/utils";

export type CohortBreakdownPoint = {
  id: string;
  label: string;
  joined: number;
  activated: number;
  retainedD7: number;
  activationRate: number;
  d7Retention: number;
};

export type CohortChannelPoint = CohortBreakdownPoint & {
  messages: number;
  voiceSeconds: number;
};

export type CohortMemberPoint = {
  userId: string;
  displayName: string;
  joinedAt: string;
  firstActionAt: string | null;
  firstActionType: "message" | "voice" | null;
  hoursToFirstAction: number | null;
  retainedD1: boolean;
  retainedD7: boolean | null;
  lastActiveAt: string | null;
  inviteCode: string | null;
  roles: Array<{ id: string; name: string; color: number }>;
};

export type RetentionCohortDrilldown = {
  guild: {
    id: string;
    name: string;
    icon: string | null;
    plan: GuildPlan;
  };
  allowed: boolean;
  cohort: {
    weekStart: string;
    weekEnd: string;
    label: string;
    matureD7: boolean;
  };
  totals: {
    joined: number;
    activated: number;
    messageActivated: number;
    voiceActivated: number;
    silent: number;
    day1Retained: number;
    day7Eligible: number;
    day7Retained: number;
    activationRate: number;
    day1Retention: number;
    day7Retention: number;
    medianHoursToFirstAction: number | null;
  };
  members: CohortMemberPoint[];
  inviteBreakdown: CohortBreakdownPoint[];
  roleBreakdown: CohortBreakdownPoint[];
  channelBreakdown: CohortChannelPoint[];
  planLimits: ReturnType<typeof getPlan>["limits"];
};

type CohortMemberRecord = {
  userId: string;
  username: string | null;
  displayName: string | null;
  joinedAt: Date | null;
  leftAt: Date | null;
  firstMessageAt: Date | null;
  firstVoiceAt: Date | null;
  lastActiveAt: Date | null;
  inviteCode: string | null;
  bot: boolean;
};

type FirstAction = {
  type: "message" | "voice";
  at: Date;
  channelId: string;
};

export async function getRetentionCohortDrilldown(
  guildId: string,
  cohortStartKey: string,
): Promise<RetentionCohortDrilldown | null> {
  const cohortStart = parseCohortStart(cohortStartKey);
  if (!cohortStart) return null;

  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return null;

  const plan = effectiveGuildPlan(guild);
  const planLimits = getPlan(plan).limits;
  const cohortEnd = addUtcDays(cohortStart, 7);
  const now = new Date();
  const base = {
    guild: {
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      plan,
    },
    allowed: planLimits.drilldowns,
    cohort: {
      weekStart: toDateKey(cohortStart),
      weekEnd: toDateKey(addUtcDays(cohortEnd, -1)),
      label: `${cohortStart.toISOString().slice(5, 10)}週`,
      matureD7: now >= addUtcDays(cohortEnd, 7),
    },
    totals: emptyTotals(),
    members: [],
    inviteBreakdown: [],
    roleBreakdown: [],
    channelBreakdown: [],
    planLimits,
  };

  if (!planLimits.drilldowns) return base;

  const members = await prisma.guildMember.findMany({
    where: {
      guildId,
      bot: false,
      joinedAt: {
        gte: cohortStart,
        lt: cohortEnd,
      },
    },
    select: {
      userId: true,
      username: true,
      displayName: true,
      joinedAt: true,
      leftAt: true,
      firstMessageAt: true,
      firstVoiceAt: true,
      lastActiveAt: true,
      inviteCode: true,
      bot: true,
    },
    orderBy: { joinedAt: "asc" },
  });

  if (members.length === 0) return base;

  const userIds = members.map((member) => member.userId);
  const ignoredChannelIds = safeJson<string[]>(guild.config?.ignoredChannelIdsJson, []);
  const channelWhere = ignoredChannelIds.length > 0 ? { notIn: ignoredChannelIds } : undefined;
  const eventWindowEnd = addUtcDays(cohortEnd, 7);

  const [messageEvents, voiceSessions, channels, roleMemberships] = await Promise.all([
    prisma.messageEvent.findMany({
      where: {
        guildId,
        userId: { in: userIds },
        createdAt: { gte: cohortStart, lt: eventWindowEnd },
        channelId: channelWhere,
      },
      select: { userId: true, channelId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.voiceSession.findMany({
      where: {
        guildId,
        userId: { in: userIds },
        startedAt: { gte: cohortStart, lt: eventWindowEnd },
        durationSeconds: { gt: 0 },
        channelId: channelWhere,
      },
      select: { userId: true, channelId: true, startedAt: true, durationSeconds: true },
      orderBy: { startedAt: "asc" },
    }),
    prisma.guildChannel.findMany({
      where: { guildId },
      select: { id: true, name: true },
    }),
    prisma.guildMemberRole.findMany({
      where: {
        guildId,
        member: { userId: { in: userIds } },
      },
      select: {
        member: { select: { userId: true } },
        role: { select: { id: true, name: true, color: true, position: true } },
      },
      orderBy: { role: { position: "desc" } },
    }),
  ]);

  const memberByUserId = new Map(members.map((member) => [member.userId, member]));
  const rolesByUserId = groupRolesByUser(roleMemberships);
  const channelLabels = new Map(channels.map((channel) => [channel.id, channel.name]));
  const firstActionByUser = new Map<string, FirstAction>();
  const channelStats = new Map<string, { messages: number; voiceSeconds: number; firstActions: number; memberIds: Set<string> }>();

  for (const event of messageEvents) {
    const member = memberByUserId.get(event.userId);
    if (!member?.joinedAt || !isWithinActivationWindow(event.createdAt, member.joinedAt)) continue;
    setFirstAction(firstActionByUser, event.userId, {
      type: "message",
      at: event.createdAt,
      channelId: event.channelId,
    });
    const stats = ensureChannelStats(channelStats, event.channelId);
    stats.messages += 1;
    stats.memberIds.add(event.userId);
  }

  for (const session of voiceSessions) {
    const member = memberByUserId.get(session.userId);
    if (!member?.joinedAt || !isWithinActivationWindow(session.startedAt, member.joinedAt)) continue;
    setFirstAction(firstActionByUser, session.userId, {
      type: "voice",
      at: session.startedAt,
      channelId: session.channelId,
    });
    const stats = ensureChannelStats(channelStats, session.channelId);
    stats.voiceSeconds += session.durationSeconds;
    stats.memberIds.add(session.userId);
  }

  for (const action of firstActionByUser.values()) {
    ensureChannelStats(channelStats, action.channelId).firstActions += 1;
  }

  const memberPoints = members.map((member) => buildMemberPoint(member, rolesByUserId.get(member.userId) ?? [], firstActionByUser.get(member.userId), now));
  const totals = buildTotals(memberPoints);
  const inviteBreakdown = buildInviteBreakdown(memberPoints);
  const roleBreakdown = buildRoleBreakdown(memberPoints);
  const channelBreakdown = [...channelStats.entries()]
    .map(([channelId, stats]) => ({
      id: channelId,
      label: channelLabels.get(channelId) ?? `#${channelId.slice(-6)}`,
      joined: stats.memberIds.size,
      activated: stats.firstActions,
      retainedD7: memberPoints.filter((member) => member.retainedD7 && firstActionByUser.get(member.userId)?.channelId === channelId).length,
      activationRate: ratio(stats.firstActions, stats.memberIds.size),
      d7Retention: ratio(
        memberPoints.filter((member) => member.retainedD7 && firstActionByUser.get(member.userId)?.channelId === channelId).length,
        stats.memberIds.size,
      ),
      messages: stats.messages,
      voiceSeconds: stats.voiceSeconds,
    }))
    .sort((left, right) => right.activated + right.messages / 10 + right.voiceSeconds / 600 - (left.activated + left.messages / 10 + left.voiceSeconds / 600))
    .slice(0, 12);

  return {
    ...base,
    totals,
    members: memberPoints
      .sort((left, right) => Number(Boolean(right.firstActionAt)) - Number(Boolean(left.firstActionAt)) || Number(new Date(left.joinedAt)) - Number(new Date(right.joinedAt)))
      .slice(0, 50),
    inviteBreakdown,
    roleBreakdown,
    channelBreakdown,
  };
}

function buildMemberPoint(
  member: CohortMemberRecord,
  roles: CohortMemberPoint["roles"],
  firstAction: FirstAction | undefined,
  now: Date,
): CohortMemberPoint {
  const joinedAt = member.joinedAt ?? new Date(0);
  const retainedD7 = now >= addUtcDays(joinedAt, 7) ? Boolean(member.lastActiveAt && member.lastActiveAt >= addUtcDays(joinedAt, 7)) : null;

  return {
    userId: member.userId,
    displayName: member.displayName ?? member.username ?? member.userId,
    joinedAt: joinedAt.toISOString(),
    firstActionAt: firstAction?.at.toISOString() ?? null,
    firstActionType: firstAction?.type ?? null,
    hoursToFirstAction: firstAction ? Number(((firstAction.at.getTime() - joinedAt.getTime()) / 3_600_000).toFixed(1)) : null,
    retainedD1: Boolean(member.lastActiveAt && member.lastActiveAt >= addUtcDays(joinedAt, 1)),
    retainedD7,
    lastActiveAt: member.lastActiveAt?.toISOString() ?? null,
    inviteCode: member.inviteCode,
    roles,
  };
}

function buildTotals(members: CohortMemberPoint[]): RetentionCohortDrilldown["totals"] {
  const hours = members.map((member) => member.hoursToFirstAction).filter((value): value is number => value !== null);
  const day7Eligible = members.filter((member) => member.retainedD7 !== null).length;
  const day7Retained = members.filter((member) => member.retainedD7).length;

  return {
    joined: members.length,
    activated: members.filter((member) => member.firstActionAt).length,
    messageActivated: members.filter((member) => member.firstActionType === "message").length,
    voiceActivated: members.filter((member) => member.firstActionType === "voice").length,
    silent: members.filter((member) => !member.firstActionAt).length,
    day1Retained: members.filter((member) => member.retainedD1).length,
    day7Eligible,
    day7Retained,
    activationRate: ratio(members.filter((member) => member.firstActionAt).length, members.length),
    day1Retention: ratio(members.filter((member) => member.retainedD1).length, members.length),
    day7Retention: ratio(day7Retained, day7Eligible),
    medianHoursToFirstAction: median(hours),
  };
}

function buildInviteBreakdown(members: CohortMemberPoint[]) {
  const buckets = new Map<string, CohortBreakdownPoint>();
  for (const member of members) {
    const key = member.inviteCode ?? "unknown";
    const bucket = buckets.get(key) ?? emptyBreakdown(key, key);
    updateBreakdown(bucket, member);
    buckets.set(key, bucket);
  }
  return finalizeBreakdowns(buckets);
}

function buildRoleBreakdown(members: CohortMemberPoint[]) {
  const buckets = new Map<string, CohortBreakdownPoint>();
  for (const member of members) {
    const roles = member.roles.length > 0 ? member.roles : [{ id: "no-role", name: "No synced role", color: 0 }];
    for (const role of roles) {
      const bucket = buckets.get(role.id) ?? emptyBreakdown(role.id, role.name);
      updateBreakdown(bucket, member);
      buckets.set(role.id, bucket);
    }
  }
  return finalizeBreakdowns(buckets);
}

function updateBreakdown(bucket: CohortBreakdownPoint, member: CohortMemberPoint) {
  bucket.joined += 1;
  if (member.firstActionAt) bucket.activated += 1;
  if (member.retainedD7) bucket.retainedD7 += 1;
}

function finalizeBreakdowns(buckets: Map<string, CohortBreakdownPoint>) {
  return [...buckets.values()]
    .map((bucket) => ({
      ...bucket,
      activationRate: ratio(bucket.activated, bucket.joined),
      d7Retention: ratio(bucket.retainedD7, bucket.joined),
    }))
    .sort((left, right) => right.joined - left.joined)
    .slice(0, 12);
}

function emptyBreakdown(id: string, label: string): CohortBreakdownPoint {
  return {
    id,
    label,
    joined: 0,
    activated: 0,
    retainedD7: 0,
    activationRate: 0,
    d7Retention: 0,
  };
}

function emptyTotals(): RetentionCohortDrilldown["totals"] {
  return {
    joined: 0,
    activated: 0,
    messageActivated: 0,
    voiceActivated: 0,
    silent: 0,
    day1Retained: 0,
    day7Eligible: 0,
    day7Retained: 0,
    activationRate: 0,
    day1Retention: 0,
    day7Retention: 0,
    medianHoursToFirstAction: null,
  };
}

function groupRolesByUser(
  roleMemberships: Array<{
    member: { userId: string };
    role: { id: string; name: string; color: number; position: number };
  }>,
) {
  const map = new Map<string, CohortMemberPoint["roles"]>();
  for (const membership of roleMemberships) {
    const roles = map.get(membership.member.userId) ?? [];
    roles.push({
      id: membership.role.id,
      name: membership.role.name,
      color: membership.role.color,
    });
    map.set(membership.member.userId, roles);
  }
  return map;
}

function ensureChannelStats(map: Map<string, { messages: number; voiceSeconds: number; firstActions: number; memberIds: Set<string> }>, channelId: string) {
  const existing = map.get(channelId);
  if (existing) return existing;
  const next = { messages: 0, voiceSeconds: 0, firstActions: 0, memberIds: new Set<string>() };
  map.set(channelId, next);
  return next;
}

function setFirstAction(map: Map<string, FirstAction>, userId: string, action: FirstAction) {
  const existing = map.get(userId);
  if (!existing || action.at < existing.at) {
    map.set(userId, action);
  }
}

function isWithinActivationWindow(value: Date, joinedAt: Date) {
  return value >= joinedAt && value <= addUtcDays(joinedAt, 7);
}

function parseCohortStart(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = startOfUtcDay(new Date(`${value}T00:00:00.000Z`));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function ratio(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
  return Number(value.toFixed(1));
}
