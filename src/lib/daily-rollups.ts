import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays, startOfUtcDay, toDateKey } from "@/lib/utils";

export type DailyRollupStatus = "completed" | "skipped" | "failed";

export type DailyRollupResult = {
  guildId: string;
  status: DailyRollupStatus;
  reason?: string;
  requestedDays: number;
  windowDays: number;
  since?: string;
  channelRows: number;
  memberRows: number;
  inviteRows: number;
  messages: number;
  voiceSessions: number;
  auditRows: number;
  joinedMembers: number;
};

type ChannelRollup = {
  guildId: string;
  channelId: string;
  date: Date;
  messages: number;
  activeMembers: Set<string>;
  voiceSeconds: number;
  voiceMembers: Set<string>;
};

type MemberRollup = {
  guildId: string;
  userId: string;
  date: Date;
  messages: number;
  voiceSeconds: number;
  moderationEvents: number;
};

type InviteRollup = {
  guildId: string;
  inviteCode: string;
  date: Date;
  joins: number;
  activated: number;
  retainedD7: number;
};

type RebuildOptions = {
  days?: number;
};

const MIN_ROLLUP_DAYS = 7;
const MAX_ROLLUP_DAYS = 1095;

export async function rebuildGuildDailyRollups(
  guildId: string,
  options: RebuildOptions = {},
): Promise<DailyRollupResult> {
  const prisma = getPrisma();
  const requestedDays = clampRollupDays(options.days ?? 30);
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) {
    return skipped(guildId, requestedDays, "missing_guild");
  }

  const plan = effectiveGuildPlan(guild);
  const windowDays = Math.min(requestedDays, getPlan(plan).limits.historyDays);
  const now = new Date();
  const since = addUtcDays(startOfUtcDay(now), -windowDays + 1);

  try {
    const [messageEvents, voiceSessions, auditLogEvents, members, invites] = await Promise.all([
      prisma.messageEvent.findMany({
        where: { guildId, createdAt: { gte: since } },
        select: { channelId: true, userId: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.voiceSession.findMany({
        where: { guildId, startedAt: { gte: since }, durationSeconds: { gt: 0 } },
        select: { channelId: true, userId: true, startedAt: true, durationSeconds: true },
        orderBy: { startedAt: "asc" },
      }),
      prisma.auditLogEvent.findMany({
        where: { guildId, createdAt: { gte: since } },
        select: { executorId: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.guildMember.findMany({
        where: { guildId, joinedAt: { gte: since } },
        select: {
          userId: true,
          bot: true,
          joinedAt: true,
          firstMessageAt: true,
          firstVoiceAt: true,
          lastActiveAt: true,
          inviteCode: true,
        },
      }),
      prisma.guildInvite.findMany({
        where: { guildId },
        select: { code: true },
      }),
    ]);

    const inviteCodes = new Set(invites.map((invite) => invite.code));
    const channelRollups = new Map<string, ChannelRollup>();
    const memberRollups = new Map<string, MemberRollup>();
    const inviteRollups = new Map<string, InviteRollup>();

    for (const event of messageEvents) {
      const date = startOfUtcDay(event.createdAt);
      const channel = ensureChannelRollup(channelRollups, guildId, event.channelId, date);
      channel.messages += 1;
      channel.activeMembers.add(event.userId);
      ensureMemberRollup(memberRollups, guildId, event.userId, date).messages += 1;
    }

    for (const session of voiceSessions) {
      const date = startOfUtcDay(session.startedAt);
      const channel = ensureChannelRollup(channelRollups, guildId, session.channelId, date);
      channel.voiceSeconds += session.durationSeconds;
      channel.voiceMembers.add(session.userId);
      channel.activeMembers.add(session.userId);
      ensureMemberRollup(memberRollups, guildId, session.userId, date).voiceSeconds += session.durationSeconds;
    }

    for (const event of auditLogEvents) {
      if (!event.executorId) continue;
      ensureMemberRollup(memberRollups, guildId, event.executorId, startOfUtcDay(event.createdAt)).moderationEvents += 1;
    }

    for (const member of members) {
      if (member.bot || !member.joinedAt || !member.inviteCode || !inviteCodes.has(member.inviteCode)) continue;
      const rollup = ensureInviteRollup(inviteRollups, guildId, member.inviteCode, startOfUtcDay(member.joinedAt));
      rollup.joins += 1;
      if (member.firstMessageAt || member.firstVoiceAt) rollup.activated += 1;
      if (member.lastActiveAt && member.lastActiveAt >= addUtcDays(member.joinedAt, 7) && now >= addUtcDays(member.joinedAt, 7)) {
        rollup.retainedD7 += 1;
      }
    }

    const channelRows = [...channelRollups.values()].map((rollup) => ({
      guildId: rollup.guildId,
      channelId: rollup.channelId,
      date: rollup.date,
      messages: rollup.messages,
      activeMembers: rollup.activeMembers.size,
      voiceSeconds: rollup.voiceSeconds,
      voiceMembers: rollup.voiceMembers.size,
    }));
    const memberRows = [...memberRollups.values()].map((rollup) => ({
      guildId: rollup.guildId,
      userId: rollup.userId,
      date: rollup.date,
      messages: rollup.messages,
      voiceSeconds: rollup.voiceSeconds,
      moderationEvents: rollup.moderationEvents,
      active: rollup.messages > 0 || rollup.voiceSeconds > 0 || rollup.moderationEvents > 0,
    }));
    const inviteRows = [...inviteRollups.values()].map((rollup) => ({
      guildId: rollup.guildId,
      inviteCode: rollup.inviteCode,
      date: rollup.date,
      joins: rollup.joins,
      activated: rollup.activated,
      retainedD7: rollup.retainedD7,
    }));

    await prisma.$transaction([
      prisma.memberDailyMetric.deleteMany({ where: { guildId, date: { gte: since } } }),
      prisma.channelDailyMetric.deleteMany({ where: { guildId, date: { gte: since } } }),
      prisma.inviteDailyMetric.deleteMany({ where: { guildId, date: { gte: since } } }),
      ...(memberRows.length > 0 ? [prisma.memberDailyMetric.createMany({ data: memberRows })] : []),
      ...(channelRows.length > 0 ? [prisma.channelDailyMetric.createMany({ data: channelRows })] : []),
      ...(inviteRows.length > 0 ? [prisma.inviteDailyMetric.createMany({ data: inviteRows })] : []),
    ]);

    const result: DailyRollupResult = {
      guildId,
      status: "completed",
      requestedDays,
      windowDays,
      since: toDateKey(since),
      channelRows: channelRows.length,
      memberRows: memberRows.length,
      inviteRows: inviteRows.length,
      messages: messageEvents.length,
      voiceSessions: voiceSessions.length,
      auditRows: auditLogEvents.length,
      joinedMembers: members.length,
    };
    await recordDailyRollupEvent(result);
    return result;
  } catch (error) {
    const result: DailyRollupResult = {
      guildId,
      status: "failed",
      reason: error instanceof Error ? error.message : "unknown",
      requestedDays,
      windowDays,
      since: toDateKey(since),
      channelRows: 0,
      memberRows: 0,
      inviteRows: 0,
      messages: 0,
      voiceSessions: 0,
      auditRows: 0,
      joinedMembers: 0,
    };
    await recordDailyRollupEvent(result);
    return result;
  }
}

export async function rebuildInstalledGuildDailyRollups(options: RebuildOptions = {}) {
  const prisma = getPrisma();
  const guilds = await prisma.discordGuild.findMany({
    where: { botJoinedAt: { not: null }, botLeftAt: null },
    select: { id: true },
    orderBy: { lastSyncedAt: "desc" },
  });
  const results: DailyRollupResult[] = [];

  for (const guild of guilds) {
    results.push(await rebuildGuildDailyRollups(guild.id, options));
  }

  return results;
}

export function dailyRollupResultText(reason?: string) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。`/setup` 後にもう一度試してください。";
  return reason ?? "unknown";
}

function ensureChannelRollup(
  rollups: Map<string, ChannelRollup>,
  guildId: string,
  channelId: string,
  date: Date,
) {
  const key = `${guildId}:${channelId}:${toDateKey(date)}`;
  const existing = rollups.get(key);
  if (existing) return existing;
  const rollup: ChannelRollup = {
    guildId,
    channelId,
    date,
    messages: 0,
    activeMembers: new Set<string>(),
    voiceSeconds: 0,
    voiceMembers: new Set<string>(),
  };
  rollups.set(key, rollup);
  return rollup;
}

function ensureMemberRollup(rollups: Map<string, MemberRollup>, guildId: string, userId: string, date: Date) {
  const key = `${guildId}:${userId}:${toDateKey(date)}`;
  const existing = rollups.get(key);
  if (existing) return existing;
  const rollup: MemberRollup = {
    guildId,
    userId,
    date,
    messages: 0,
    voiceSeconds: 0,
    moderationEvents: 0,
  };
  rollups.set(key, rollup);
  return rollup;
}

function ensureInviteRollup(
  rollups: Map<string, InviteRollup>,
  guildId: string,
  inviteCode: string,
  date: Date,
) {
  const key = `${guildId}:${inviteCode}:${toDateKey(date)}`;
  const existing = rollups.get(key);
  if (existing) return existing;
  const rollup: InviteRollup = {
    guildId,
    inviteCode,
    date,
    joins: 0,
    activated: 0,
    retainedD7: 0,
  };
  rollups.set(key, rollup);
  return rollup;
}

function clampRollupDays(days: number) {
  if (!Number.isFinite(days)) return 30;
  return Math.min(MAX_ROLLUP_DAYS, Math.max(MIN_ROLLUP_DAYS, Math.round(days)));
}

function skipped(guildId: string, requestedDays: number, reason: string): DailyRollupResult {
  return {
    guildId,
    status: "skipped",
    reason,
    requestedDays,
    windowDays: 0,
    channelRows: 0,
    memberRows: 0,
    inviteRows: 0,
    messages: 0,
    voiceSessions: 0,
    auditRows: 0,
    joinedMembers: 0,
  };
}

async function recordDailyRollupEvent(result: DailyRollupResult) {
  const prisma = getPrisma();
  await prisma.guildInstallEvent.create({
    data: {
      guildId: result.guildId,
      eventType: result.status === "completed" ? "daily_rollup_completed" : "daily_rollup_failed",
      metadataJson: JSON.stringify(result),
    },
  }).catch(() => undefined);
}
