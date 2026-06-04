import type { GuildPlan } from "@prisma/client";
import type { ChannelPoint, DailyPoint } from "@/lib/analytics";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays, safeJson, startOfUtcDay, toDateKey } from "@/lib/utils";

export type DrilldownMessageTypePoint = {
  type: string;
  count: number;
};

export type ChannelDrilldownMember = {
  userId: string;
  displayName: string;
  messages: number;
  voiceSeconds: number;
  lastActiveAt: string | null;
};

export type ChannelDrilldown = {
  guild: DrilldownGuild;
  channel: {
    id: string;
    name: string;
    type: string;
    ignored: boolean;
  };
  allowed: boolean;
  windowDays: number;
  daily: DailyPoint[];
  totals: {
    messages: number;
    activeMembers: number;
    voiceSeconds: number;
    attachmentRate: number;
    mentionRate: number;
    contentSeenRate: number;
  };
  topMembers: ChannelDrilldownMember[];
  messageTypes: DrilldownMessageTypePoint[];
  planLimits: ReturnType<typeof getPlan>["limits"];
};

export type MemberDrilldown = {
  guild: DrilldownGuild;
  member: {
    userId: string;
    displayName: string;
    username: string | null;
    bot: boolean;
    joinedAt: string | null;
    leftAt: string | null;
    firstMessageAt: string | null;
    firstVoiceAt: string | null;
    lastActiveAt: string | null;
    inviteCode: string | null;
    inviterId: string | null;
    roles: Array<{
      id: string;
      name: string;
      color: number;
    }>;
  };
  allowed: boolean;
  windowDays: number;
  daily: DailyPoint[];
  totals: {
    messages: number;
    activeDays: number;
    voiceSeconds: number;
    activeChannels: number;
    attachmentRate: number;
    mentionRate: number;
  };
  channels: ChannelPoint[];
  planLimits: ReturnType<typeof getPlan>["limits"];
};

type DrilldownGuild = {
  id: string;
  name: string;
  icon: string | null;
  plan: GuildPlan;
};

export async function getChannelDrilldown(guildId: string, channelId: string, requestedDays = 30): Promise<ChannelDrilldown | null> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return null;

  const plan = effectiveGuildPlan(guild);
  const planLimits = getPlan(plan).limits;
  const windowDays = Math.min(requestedDays, planLimits.historyDays);
  const ignoredChannelIds = safeJson<string[]>(guild.config?.ignoredChannelIdsJson, []);
  const channel = await prisma.guildChannel.findFirst({
    where: { id: channelId, guildId },
    select: { id: true, name: true, type: true },
  });

  if (!channel) return null;

  const base = {
    guild: drilldownGuild(guild, plan),
    channel: {
      ...channel,
      ignored: ignoredChannelIds.includes(channel.id),
    },
    allowed: planLimits.drilldowns,
    windowDays,
    daily: buildDaily(windowDays),
    totals: {
      messages: 0,
      activeMembers: 0,
      voiceSeconds: 0,
      attachmentRate: 0,
      mentionRate: 0,
      contentSeenRate: 0,
    },
    topMembers: [],
    messageTypes: [],
    planLimits,
  };

  if (!planLimits.drilldowns) return base;

  const now = new Date();
  const since = addUtcDays(startOfUtcDay(now), -windowDays + 1);
  const [messageEvents, voiceSessions, members] = await Promise.all([
    prisma.messageEvent.findMany({
      where: { guildId, channelId, createdAt: { gte: since } },
      select: {
        userId: true,
        createdAt: true,
        messageType: true,
        contentSeen: true,
        hasAttachments: true,
        mentionsCount: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.voiceSession.findMany({
      where: { guildId, channelId, startedAt: { gte: since }, durationSeconds: { gt: 0 } },
      select: { userId: true, startedAt: true, durationSeconds: true },
      orderBy: { startedAt: "asc" },
    }),
    prisma.guildMember.findMany({
      where: { guildId },
      select: { userId: true, username: true, displayName: true },
    }),
  ]);

  const memberLabels = new Map(members.map((member) => [member.userId, member.displayName ?? member.username ?? member.userId]));
  const daily = buildDaily(windowDays, since);
  const dailyMap = new Map(daily.map((point) => [point.date, point]));
  const activeByDay = new Map<string, Set<string>>();
  const activeMembers = new Set<string>();
  const memberStats = new Map<string, { messages: number; voiceSeconds: number; lastActiveAt: Date | null }>();
  const typeCounts = new Map<string, number>();

  for (const event of messageEvents) {
    const dateKey = toDateKey(event.createdAt);
    const point = dailyMap.get(dateKey);
    if (point) point.messages += 1;
    ensureSet(activeByDay, dateKey).add(event.userId);
    activeMembers.add(event.userId);
    const stats = ensureMemberStats(memberStats, event.userId);
    stats.messages += 1;
    stats.lastActiveAt = maxDate(stats.lastActiveAt, event.createdAt);
    typeCounts.set(event.messageType, (typeCounts.get(event.messageType) ?? 0) + 1);
  }

  for (const session of voiceSessions) {
    const dateKey = toDateKey(session.startedAt);
    const point = dailyMap.get(dateKey);
    if (point) point.voiceHours += Number((session.durationSeconds / 3600).toFixed(2));
    ensureSet(activeByDay, dateKey).add(session.userId);
    activeMembers.add(session.userId);
    const stats = ensureMemberStats(memberStats, session.userId);
    stats.voiceSeconds += session.durationSeconds;
    stats.lastActiveAt = maxDate(stats.lastActiveAt, session.startedAt);
  }

  for (const [dateKey, users] of activeByDay.entries()) {
    const point = dailyMap.get(dateKey);
    if (point) point.activeMembers = users.size;
  }

  return {
    ...base,
    daily,
    totals: {
      messages: messageEvents.length,
      activeMembers: activeMembers.size,
      voiceSeconds: voiceSessions.reduce((sum, session) => sum + session.durationSeconds, 0),
      attachmentRate: ratio(messageEvents.filter((event) => event.hasAttachments).length, messageEvents.length),
      mentionRate: ratio(messageEvents.filter((event) => event.mentionsCount > 0).length, messageEvents.length),
      contentSeenRate: ratio(messageEvents.filter((event) => event.contentSeen).length, messageEvents.length),
    },
    topMembers: [...memberStats.entries()]
      .map(([userId, stats]) => ({
        userId,
        displayName: memberLabels.get(userId) ?? userId,
        messages: stats.messages,
        voiceSeconds: stats.voiceSeconds,
        lastActiveAt: stats.lastActiveAt?.toISOString() ?? null,
      }))
      .sort((a, b) => b.messages + b.voiceSeconds / 300 - (a.messages + a.voiceSeconds / 300))
      .slice(0, 12),
    messageTypes: [...typeCounts.entries()]
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count),
  };
}

export async function getMemberDrilldown(guildId: string, userId: string, requestedDays = 30): Promise<MemberDrilldown | null> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return null;

  const plan = effectiveGuildPlan(guild);
  const planLimits = getPlan(plan).limits;
  const windowDays = Math.min(requestedDays, planLimits.historyDays);
  const [member, roles] = await Promise.all([
    prisma.guildMember.findUnique({
      where: { guildId_userId: { guildId, userId } },
      select: {
        userId: true,
        username: true,
        displayName: true,
        bot: true,
        joinedAt: true,
        leftAt: true,
        firstMessageAt: true,
        firstVoiceAt: true,
        lastActiveAt: true,
        inviteCode: true,
        inviterId: true,
      },
    }),
    prisma.guildMemberRole.findMany({
      where: { guildId, member: { userId } },
      select: { role: { select: { id: true, name: true, color: true, position: true } } },
      orderBy: { role: { position: "desc" } },
    }),
  ]);

  if (!member) return null;

  const base = {
    guild: drilldownGuild(guild, plan),
    member: {
      userId: member.userId,
      displayName: member.displayName ?? member.username ?? member.userId,
      username: member.username,
      bot: member.bot,
      joinedAt: member.joinedAt?.toISOString() ?? null,
      leftAt: member.leftAt?.toISOString() ?? null,
      firstMessageAt: member.firstMessageAt?.toISOString() ?? null,
      firstVoiceAt: member.firstVoiceAt?.toISOString() ?? null,
      lastActiveAt: member.lastActiveAt?.toISOString() ?? null,
      inviteCode: member.inviteCode,
      inviterId: member.inviterId,
      roles: roles.map(({ role }) => ({ id: role.id, name: role.name, color: role.color })),
    },
    allowed: planLimits.drilldowns,
    windowDays,
    daily: buildDaily(windowDays),
    totals: {
      messages: 0,
      activeDays: 0,
      voiceSeconds: 0,
      activeChannels: 0,
      attachmentRate: 0,
      mentionRate: 0,
    },
    channels: [],
    planLimits,
  };

  if (!planLimits.drilldowns) return base;

  const now = new Date();
  const since = addUtcDays(startOfUtcDay(now), -windowDays + 1);
  const ignoredChannelIds = safeJson<string[]>(guild.config?.ignoredChannelIdsJson, []);
  const channelWhere = ignoredChannelIds.length > 0 ? { notIn: ignoredChannelIds } : undefined;
  const [messageEvents, voiceSessions, channels] = await Promise.all([
    prisma.messageEvent.findMany({
      where: { guildId, userId, createdAt: { gte: since }, channelId: channelWhere },
      select: { channelId: true, createdAt: true, hasAttachments: true, mentionsCount: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.voiceSession.findMany({
      where: { guildId, userId, startedAt: { gte: since }, durationSeconds: { gt: 0 }, channelId: channelWhere },
      select: { channelId: true, startedAt: true, durationSeconds: true },
      orderBy: { startedAt: "asc" },
    }),
    prisma.guildChannel.findMany({
      where: { guildId },
      select: { id: true, name: true },
    }),
  ]);

  const daily = buildDaily(windowDays, since);
  const dailyMap = new Map(daily.map((point) => [point.date, point]));
  const channelLabels = new Map(channels.map((channel) => [channel.id, channel.name]));
  const activeDays = new Set<string>();
  const channelStats = new Map<string, { messages: number; voiceSeconds: number }>();

  for (const event of messageEvents) {
    const dateKey = toDateKey(event.createdAt);
    const point = dailyMap.get(dateKey);
    if (point) point.messages += 1;
    if (point) point.activeMembers = 1;
    activeDays.add(dateKey);
    ensureChannelStats(channelStats, event.channelId).messages += 1;
  }

  for (const session of voiceSessions) {
    const dateKey = toDateKey(session.startedAt);
    const point = dailyMap.get(dateKey);
    if (point) point.voiceHours += Number((session.durationSeconds / 3600).toFixed(2));
    if (point) point.activeMembers = 1;
    activeDays.add(dateKey);
    ensureChannelStats(channelStats, session.channelId).voiceSeconds += session.durationSeconds;
  }

  return {
    ...base,
    daily,
    totals: {
      messages: messageEvents.length,
      activeDays: activeDays.size,
      voiceSeconds: voiceSessions.reduce((sum, session) => sum + session.durationSeconds, 0),
      activeChannels: channelStats.size,
      attachmentRate: ratio(messageEvents.filter((event) => event.hasAttachments).length, messageEvents.length),
      mentionRate: ratio(messageEvents.filter((event) => event.mentionsCount > 0).length, messageEvents.length),
    },
    channels: [...channelStats.entries()]
      .map(([id, stats]) => ({
        id,
        name: channelLabels.get(id) ?? `#${id.slice(-6)}`,
        messages: stats.messages,
        activeMembers: 1,
        voiceHours: Number((stats.voiceSeconds / 3600).toFixed(1)),
      }))
      .sort((a, b) => b.messages + b.voiceHours * 5 - (a.messages + a.voiceHours * 5))
      .slice(0, 12),
  };
}

function drilldownGuild(guild: { id: string; name: string; icon: string | null }, plan: GuildPlan): DrilldownGuild {
  return {
    id: guild.id,
    name: guild.name,
    icon: guild.icon,
    plan,
  };
}

function buildDaily(days: number, since = addUtcDays(startOfUtcDay(new Date()), -days + 1)): DailyPoint[] {
  return Array.from({ length: days }, (_, index) => ({
    date: toDateKey(addUtcDays(since, index)),
    messages: 0,
    activeMembers: 0,
    voiceHours: 0,
    joins: 0,
    leaves: 0,
    moderationActions: 0,
  }));
}

function ensureSet(map: Map<string, Set<string>>, key: string) {
  const existing = map.get(key);
  if (existing) return existing;
  const next = new Set<string>();
  map.set(key, next);
  return next;
}

function ensureMemberStats(map: Map<string, { messages: number; voiceSeconds: number; lastActiveAt: Date | null }>, userId: string) {
  const existing = map.get(userId);
  if (existing) return existing;
  const next = { messages: 0, voiceSeconds: 0, lastActiveAt: null };
  map.set(userId, next);
  return next;
}

function ensureChannelStats(map: Map<string, { messages: number; voiceSeconds: number }>, channelId: string) {
  const existing = map.get(channelId);
  if (existing) return existing;
  const next = { messages: 0, voiceSeconds: 0 };
  map.set(channelId, next);
  return next;
}

function maxDate(left: Date | null, right: Date) {
  if (!left || right > left) return right;
  return left;
}

function ratio(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}
