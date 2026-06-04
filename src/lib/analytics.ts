import type { GuildPlan } from "@prisma/client";
import { addUtcDays, startOfUtcDay, toDateKey } from "@/lib/utils";
import type { AnalyticsFilters } from "@/lib/analytics-filters";
import { hasAnalyticsFilters, normalizeAnalyticsFilters } from "@/lib/analytics-filters";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

export type DailyPoint = {
  date: string;
  messages: number;
  activeMembers: number;
  voiceHours: number;
  joins: number;
  leaves: number;
  moderationActions: number;
};

export type ChannelPoint = {
  id: string;
  name: string;
  messages: number;
  activeMembers: number;
  voiceHours: number;
};

export type RetentionPoint = {
  label: string;
  weekStart: string;
  joined: number;
  day1: number;
  day7: number;
  activated: number;
};

export type HeatmapCell = {
  day: string;
  dayIndex: number;
  hour: number;
  messages: number;
  activeMembers: number;
};

export type OnboardingFunnel = {
  joined: number;
  activated: number;
  messageActivated: number;
  voiceActivated: number;
  silent: number;
  activationRate: number;
  medianTimeToFirstActionHours: number | null;
};

export type InviteAcquisitionPoint = {
  code: string;
  campaignId: string | null;
  campaignName: string | null;
  campaignSource: string | null;
  campaignOwner: string | null;
  inviterId: string | null;
  channelId: string | null;
  joins: number;
  activated: number;
  retainedD7: number;
  activationRate: number;
  d7Retention: number;
  currentUses: number;
};

export type RoleSegmentPoint = {
  id: string;
  name: string;
  color: number;
  members: number;
  activeMembers: number;
  messages: number;
  voiceHours: number;
  activationRate: number;
  d7Retention: number;
};

export type ModerationActionPoint = {
  actionType: string;
  count: number;
  reasoned: number;
  reasonRate: number;
  latestAt: string;
};

export type ModeratorPoint = {
  executorId: string;
  actions: number;
  reasoned: number;
  reasonRate: number;
};

export type ModerationAnalytics = {
  actions: ModerationActionPoint[];
  moderators: ModeratorPoint[];
  reasonRate: number;
  uniqueModerators: number;
  highRiskActions: number;
};

export type ComparisonMetric = {
  current: number;
  previous: number;
  delta: number;
  changePct: number | null;
};

export type WeeklyComparison = {
  messages: ComparisonMetric;
  activeMembers: ComparisonMetric;
  voiceHours: ComparisonMetric;
  joins: ComparisonMetric;
  moderationActions: ComparisonMetric;
};

export type DashboardInsight = {
  title: string;
  body: string;
  severity: "INFO" | "WATCH" | "CRITICAL";
  type: string;
  impactScore: number;
};

export type GuildAnalytics = {
  guild: {
    id: string;
    name: string;
    icon: string | null;
    memberCountEstimate: number;
    plan: GuildPlan;
    botJoinedAt: Date | null;
  };
  windowDays: number;
  healthScore: number;
  totals: {
    messages: number;
    activeMembers: number;
    voiceSeconds: number;
    joins: number;
    leaves: number;
    moderationActions: number;
    activationRate: number;
    d1Retention: number;
    d7Retention: number;
  };
  daily: DailyPoint[];
  channels: ChannelPoint[];
  retention: RetentionPoint[];
  heatmap: HeatmapCell[];
  onboarding: OnboardingFunnel;
  acquisition: InviteAcquisitionPoint[];
  roles: RoleSegmentPoint[];
  moderation: ModerationAnalytics;
  weeklyComparison: WeeklyComparison;
  insights: DashboardInsight[];
  planLimits: ReturnType<typeof getPlan>["limits"];
  filters: {
    ignoredChannelIds: string[];
    roleId: string | null;
    channelId: string | null;
    inviteCode: string | null;
    campaignId: string | null;
  };
};

export async function getGuildAnalytics(
  guildId: string,
  requestedDays = 30,
  inputFilters: AnalyticsFilters = {},
): Promise<GuildAnalytics | null> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: {
      config: true,
      subscription: true,
      channels: true,
    },
  });

  if (!guild) return null;

  const plan = effectiveGuildPlan(guild);
  const planLimits = getPlan(plan).limits;
  const filters: AnalyticsFilters = planLimits.customSegments ? normalizeAnalyticsFilters(inputFilters) : {};
  const hasCustomSegment = hasAnalyticsFilters(filters);
  const windowDays = Math.min(requestedDays, planLimits.historyDays);
  const timezone = guild.config?.timezone ?? "Asia/Tokyo";
  const ignoredChannelIds = parseJsonStringArray(guild.config?.ignoredChannelIdsJson ?? "[]");
  const ignoredChannelIdSet = new Set(ignoredChannelIds);
  const now = new Date();
  const since = addUtcDays(startOfUtcDay(now), -windowDays + 1);
  const channelWhere = ignoredChannelIds.length > 0 ? { notIn: ignoredChannelIds } : undefined;

  const [messageEvents, memberMetrics, voiceSessions, members, auditLogEvents, invites, roles, roleMemberships] =
    await Promise.all([
      prisma.messageEvent.findMany({
        where: { guildId, createdAt: { gte: since }, channelId: channelWhere },
        select: { channelId: true, userId: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      }),
      prisma.memberDailyMetric.findMany({
        where: { guildId, date: { gte: since } },
        select: { userId: true, date: true, messages: true, voiceSeconds: true, moderationEvents: true },
      }),
      prisma.voiceSession.findMany({
        where: {
          guildId,
          startedAt: { gte: since },
          durationSeconds: { gt: 0 },
          channelId: channelWhere,
        },
        select: { channelId: true, userId: true, startedAt: true, durationSeconds: true },
      }),
      prisma.guildMember.findMany({
        where: { guildId },
        select: {
          userId: true,
          joinedAt: true,
          leftAt: true,
          firstMessageAt: true,
          firstVoiceAt: true,
          lastActiveAt: true,
          inviteCode: true,
          inviterId: true,
          bot: true,
        },
      }),
      prisma.auditLogEvent.findMany({
        where: { guildId, createdAt: { gte: since } },
        select: { actionType: true, executorId: true, targetId: true, reasonPresent: true, createdAt: true },
      }),
      prisma.guildInvite.findMany({
        where: { guildId },
        select: {
          code: true,
          inviterId: true,
          channelId: true,
          uses: true,
          campaign: {
            select: {
              id: true,
              name: true,
              source: true,
              owner: true,
            },
          },
        },
      }),
      prisma.guildRole.findMany({
        where: { guildId, managed: false },
        select: { id: true, name: true, color: true, position: true },
        orderBy: { position: "desc" },
      }),
      prisma.guildMemberRole.findMany({
        where: { guildId },
        select: {
          roleId: true,
          member: {
            select: {
              userId: true,
              bot: true,
              joinedAt: true,
            },
          },
        },
      }),
    ]);

  const campaignInviteCodes = filters.campaignId
    ? new Set(invites.filter((invite) => invite.campaign?.id === filters.campaignId).map((invite) => invite.code))
    : null;
  const roleMemberIds = filters.roleId
    ? new Set(
        roleMemberships
          .filter((membership) => membership.roleId === filters.roleId && !membership.member.bot)
          .map((membership) => membership.member.userId),
      )
    : null;
  const memberScopedUserIds = filtersNeedMemberScope(filters)
    ? new Set(
        members
          .filter((member) => matchesMemberSegment(member, filters, roleMemberIds, campaignInviteCodes))
          .map((member) => member.userId),
      )
    : null;
  const channelActiveUserIds = filters.channelId ? new Set<string>() : null;
  if (channelActiveUserIds) {
    for (const event of messageEvents) {
      if (event.channelId === filters.channelId) channelActiveUserIds.add(event.userId);
    }
    for (const session of voiceSessions) {
      if (session.channelId === filters.channelId) channelActiveUserIds.add(session.userId);
    }
  }

  const segmentUserIds = intersectUserScopes(memberScopedUserIds, channelActiveUserIds);
  const scopedMessageEvents = messageEvents.filter(
    (event) =>
      (!filters.channelId || event.channelId === filters.channelId) &&
      (!segmentUserIds || segmentUserIds.has(event.userId)),
  );
  const scopedVoiceSessions = voiceSessions.filter(
    (session) =>
      (!filters.channelId || session.channelId === filters.channelId) &&
      (!segmentUserIds || segmentUserIds.has(session.userId)),
  );
  const scopedMemberMetrics = memberMetrics.filter((metric) => !segmentUserIds || segmentUserIds.has(metric.userId));
  const scopedMembers = segmentUserIds ? members.filter((member) => segmentUserIds.has(member.userId)) : members;
  const scopedRoleMemberships = segmentUserIds
    ? roleMemberships.filter((membership) => segmentUserIds.has(membership.member.userId))
    : roleMemberships;
  const scopedAuditLogEvents = hasCustomSegment
    ? auditLogEvents.filter((event) => matchesAuditLogSegment(event, filters, segmentUserIds))
    : auditLogEvents;
  const canUseMemberDailyMetrics = ignoredChannelIdSet.size === 0 && !filters.channelId;

  const daily = buildDaily(windowDays, since);
  const dailyMap = new Map(daily.map((point) => [point.date, point]));
  const activeByDay = new Map<string, Set<string>>();
  const heatmapCounts = new Map<string, { messages: number; activeMembers: Set<string> }>();
  const channelMessages = new Map<string, { messages: number; members: Set<string>; voiceSeconds: number }>();
  const filteredFirstMessageByUser = new Map<string, Date>();
  const filteredFirstVoiceByUser = new Map<string, Date>();
  const filteredLastActiveByUser = new Map<string, Date>();

  for (const event of scopedMessageEvents) {
    const key = toDateKey(event.createdAt);
    const zoned = getZonedWeekdayHour(event.createdAt, timezone);
    const heatmapKey = `${zoned.dayIndex}:${zoned.hour}`;
    const point = dailyMap.get(key);
    if (point) point.messages += 1;
    ensureSet(activeByDay, key).add(event.userId);
    ensureHeatmap(heatmapCounts, heatmapKey).messages += 1;
    ensureHeatmap(heatmapCounts, heatmapKey).activeMembers.add(event.userId);
    ensureChannel(channelMessages, event.channelId).messages += 1;
    ensureChannel(channelMessages, event.channelId).members.add(event.userId);
    setEarliest(filteredFirstMessageByUser, event.userId, event.createdAt);
    setLatest(filteredLastActiveByUser, event.userId, event.createdAt);
  }

  if (canUseMemberDailyMetrics) {
    for (const metric of scopedMemberMetrics) {
      const key = toDateKey(metric.date);
      if (metric.messages > 0 || metric.voiceSeconds > 0 || metric.moderationEvents > 0) {
        ensureSet(activeByDay, key).add(metric.userId);
      }
    }
  }

  for (const session of scopedVoiceSessions) {
    const key = toDateKey(session.startedAt);
    const point = dailyMap.get(key);
    const hours = session.durationSeconds / 3600;
    if (point) point.voiceHours += hours;
    ensureSet(activeByDay, key).add(session.userId);
    ensureChannel(channelMessages, session.channelId).voiceSeconds += session.durationSeconds;
    ensureChannel(channelMessages, session.channelId).members.add(session.userId);
    setEarliest(filteredFirstVoiceByUser, session.userId, session.startedAt);
    setLatest(filteredLastActiveByUser, session.userId, session.startedAt);
  }

  for (const member of scopedMembers) {
    if (member.bot) continue;
    if (member.joinedAt && member.joinedAt >= since) {
      const point = dailyMap.get(toDateKey(member.joinedAt));
      if (point) point.joins += 1;
    }
    if (member.leftAt && member.leftAt >= since) {
      const point = dailyMap.get(toDateKey(member.leftAt));
      if (point) point.leaves += 1;
    }
  }

  for (const event of scopedAuditLogEvents) {
    const point = dailyMap.get(toDateKey(event.createdAt));
    if (point) point.moderationActions += 1;
  }

  for (const [key, membersForDay] of activeByDay.entries()) {
    const point = dailyMap.get(key);
    if (point) point.activeMembers = membersForDay.size;
  }

  const channelsById = new Map(guild.channels.map((channel) => [channel.id, channel]));
  const channels = [...channelMessages.entries()]
    .map(([id, value]) => ({
      id,
      name: channelsById.get(id)?.name ?? `#${id.slice(-6)}`,
      messages: value.messages,
      activeMembers: value.members.size,
      voiceHours: Number((value.voiceSeconds / 3600).toFixed(1)),
    }))
    .sort((a, b) => b.messages + b.voiceHours * 5 - (a.messages + a.voiceHours * 5))
    .slice(0, 12);

  const behavioralMembers =
    ignoredChannelIdSet.size > 0 || hasCustomSegment
      ? scopedMembers.map((member) => ({
          ...member,
          firstMessageAt: filteredFirstMessageByUser.get(member.userId) ?? null,
          firstVoiceAt: filteredFirstVoiceByUser.get(member.userId) ?? null,
          lastActiveAt: filteredLastActiveByUser.get(member.userId) ?? null,
        }))
      : scopedMembers;

  const retention = buildRetention(behavioralMembers, since, now);
  const heatmap = buildHeatmap(heatmapCounts);
  const onboarding = buildOnboarding(behavioralMembers, since, guild.config?.onboardingWindowDays ?? 7);
  const acquisition = buildAcquisition(behavioralMembers, invites, since, now);
  const moderation = buildModeration(scopedAuditLogEvents);
  const weeklyComparison = buildWeeklyComparison(daily);
  const activeUserIds = new Set<string>();
  for (const event of scopedMessageEvents) activeUserIds.add(event.userId);
  for (const session of scopedVoiceSessions) activeUserIds.add(session.userId);
  if (canUseMemberDailyMetrics) {
    for (const metric of scopedMemberMetrics) {
      if (metric.messages > 0 || metric.voiceSeconds > 0 || metric.moderationEvents > 0) {
        activeUserIds.add(metric.userId);
      }
    }
  }
  const roleSegments = buildRoleSegments({
    roles,
    roleMemberships: scopedRoleMemberships,
    members: behavioralMembers,
    messageEvents: scopedMessageEvents,
    voiceSessions: scopedVoiceSessions,
    activeUserIds,
    since,
    now,
  });
  const totals = {
    messages: daily.reduce((sum, point) => sum + point.messages, 0),
    activeMembers: activeUserIds.size,
    voiceSeconds: scopedVoiceSessions.reduce((sum, session) => sum + session.durationSeconds, 0),
    joins: daily.reduce((sum, point) => sum + point.joins, 0),
    leaves: daily.reduce((sum, point) => sum + point.leaves, 0),
    moderationActions: scopedAuditLogEvents.length,
    activationRate: activationRate(behavioralMembers, since),
    d1Retention: averageRetention(retention, "day1"),
    d7Retention: averageRetention(retention, "day7"),
  };

  const healthScore = calculateHealthScore({
    activeMembers: totals.activeMembers,
    memberCountEstimate: guild.memberCountEstimate,
    activationRate: totals.activationRate,
    d7Retention: totals.d7Retention,
    messages: totals.messages,
    moderationActions: totals.moderationActions,
    leaves: totals.leaves,
    joins: totals.joins,
  });

  const insights = buildInsights({
    daily,
    channels,
    onboarding,
    acquisition,
    roles: roleSegments,
    moderation,
    weeklyComparison,
    totals,
    healthScore,
    hasBot: Boolean(guild.botJoinedAt && !guild.botLeftAt),
    plan,
  });

  return {
    guild: {
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      memberCountEstimate: guild.memberCountEstimate,
      plan,
      botJoinedAt: guild.botJoinedAt,
    },
    windowDays,
    healthScore,
    totals,
    daily,
    channels,
    retention,
    heatmap,
    onboarding,
    acquisition,
    roles: roleSegments,
    moderation,
    weeklyComparison,
    insights,
    planLimits,
    filters: {
      ignoredChannelIds,
      roleId: filters.roleId ?? null,
      channelId: filters.channelId ?? null,
      inviteCode: filters.inviteCode ?? null,
      campaignId: filters.campaignId ?? null,
    },
  };
}

function filtersNeedMemberScope(filters: AnalyticsFilters) {
  return Boolean(filters.roleId || filters.inviteCode || filters.campaignId);
}

function matchesMemberSegment(
  member: {
    userId: string;
    bot: boolean;
    inviteCode: string | null;
  },
  filters: AnalyticsFilters,
  roleMemberIds: Set<string> | null,
  campaignInviteCodes: Set<string> | null,
) {
  if (member.bot) return false;
  if (filters.roleId && !roleMemberIds?.has(member.userId)) return false;
  if (filters.inviteCode && member.inviteCode !== filters.inviteCode) return false;
  if (filters.campaignId && (!member.inviteCode || !campaignInviteCodes?.has(member.inviteCode))) return false;
  return true;
}

function intersectUserScopes(...scopes: Array<Set<string> | null>) {
  const activeScopes = scopes.filter((scope): scope is Set<string> => Boolean(scope));
  if (activeScopes.length === 0) return null;
  const [smallest, ...rest] = activeScopes.sort((a, b) => a.size - b.size);
  return new Set([...smallest].filter((userId) => rest.every((scope) => scope.has(userId))));
}

function matchesAuditLogSegment(
  event: {
    executorId: string | null;
    targetId: string | null;
  },
  filters: AnalyticsFilters,
  segmentUserIds: Set<string> | null,
) {
  if (filters.channelId && event.targetId !== filters.channelId) return false;
  if (filters.roleId && event.targetId !== filters.roleId && (!event.targetId || !segmentUserIds?.has(event.targetId))) {
    return false;
  }
  if ((filters.inviteCode || filters.campaignId) && (!event.targetId || !segmentUserIds?.has(event.targetId))) {
    return false;
  }
  return true;
}

function buildDaily(days: number, since: Date) {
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

function buildWeeklyComparison(daily: DailyPoint[]): WeeklyComparison {
  const current = daily.slice(-7);
  const previous = daily.slice(-14, -7);

  return {
    messages: compareWeekly(current, previous, (point) => point.messages),
    activeMembers: compareWeekly(current, previous, (point) => point.activeMembers),
    voiceHours: compareWeekly(current, previous, (point) => point.voiceHours),
    joins: compareWeekly(current, previous, (point) => point.joins),
    moderationActions: compareWeekly(current, previous, (point) => point.moderationActions),
  };
}

function compareWeekly(
  current: DailyPoint[],
  previous: DailyPoint[],
  getValue: (point: DailyPoint) => number,
): ComparisonMetric {
  const currentValue = roundMetric(current.reduce((sum, point) => sum + getValue(point), 0));
  const previousValue = roundMetric(previous.reduce((sum, point) => sum + getValue(point), 0));
  const delta = roundMetric(currentValue - previousValue);

  return {
    current: currentValue,
    previous: previousValue,
    delta,
    changePct: previousValue === 0 ? (currentValue === 0 ? 0 : null) : Math.round((delta / previousValue) * 100),
  };
}

function roundMetric(value: number) {
  return Number(value.toFixed(1));
}

function ensureSet(map: Map<string, Set<string>>, key: string) {
  const current = map.get(key);
  if (current) return current;
  const next = new Set<string>();
  map.set(key, next);
  return next;
}

function ensureChannel(
  map: Map<string, { messages: number; members: Set<string>; voiceSeconds: number }>,
  key: string,
) {
  const current = map.get(key);
  if (current) return current;
  const next = { messages: 0, members: new Set<string>(), voiceSeconds: 0 };
  map.set(key, next);
  return next;
}

function ensureHeatmap(map: Map<string, { messages: number; activeMembers: Set<string> }>, key: string) {
  const current = map.get(key);
  if (current) return current;
  const next = { messages: 0, activeMembers: new Set<string>() };
  map.set(key, next);
  return next;
}

function setEarliest(map: Map<string, Date>, key: string, value: Date) {
  const current = map.get(key);
  if (!current || value < current) map.set(key, value);
}

function setLatest(map: Map<string, Date>, key: string, value: Date) {
  const current = map.get(key);
  if (!current || value > current) map.set(key, value);
}

function parseJsonStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((item): item is string => typeof item === "string" && item.length > 0))];
  } catch {
    return [];
  }
}

function buildHeatmap(map: Map<string, { messages: number; activeMembers: Set<string> }>) {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const cells: HeatmapCell[] = [];

  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      const value = map.get(`${dayIndex}:${hour}`);
      cells.push({
        day: days[dayIndex],
        dayIndex,
        hour,
        messages: value?.messages ?? 0,
        activeMembers: value?.activeMembers.size ?? 0,
      });
    }
  }

  return cells;
}

function getZonedWeekdayHour(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const day = parts.find((part) => part.type === "weekday")?.value ?? "Sun";
  const hourValue = parts.find((part) => part.type === "hour")?.value ?? "0";
  const dayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(day);

  return {
    dayIndex: dayIndex >= 0 ? dayIndex : 0,
    hour: Number(hourValue) % 24,
  };
}

function buildRetention(
  members: Array<{
    userId: string;
    joinedAt: Date | null;
    firstMessageAt: Date | null;
    firstVoiceAt: Date | null;
    lastActiveAt: Date | null;
    bot: boolean;
  }>,
  since: Date,
  now: Date,
) {
  const cohorts = new Map<string, { label: string; weekStart: string; joined: number; day1: number; day7: number; activated: number }>();
  const weekMs = 7 * 24 * 60 * 60 * 1000;

  for (const member of members) {
    if (member.bot || !member.joinedAt || member.joinedAt < since) continue;
    const cohortStart = startOfUtcDay(member.joinedAt);
    const weekStart = addUtcDays(cohortStart, -cohortStart.getUTCDay());
    const weekStartKey = toDateKey(weekStart);
    const key = weekStartKey;
    const cohort =
      cohorts.get(key) ?? {
        label: `${weekStart.toISOString().slice(5, 10)}週`,
        weekStart: weekStartKey,
        joined: 0,
        day1: 0,
        day7: 0,
        activated: 0,
      };
    cohort.joined += 1;

    const firstActiveAt = earliestDate(member.firstMessageAt, member.firstVoiceAt, member.lastActiveAt);
    if (firstActiveAt && firstActiveAt.getTime() - member.joinedAt.getTime() <= weekMs) {
      cohort.activated += 1;
    }
    if (member.lastActiveAt && member.lastActiveAt >= addUtcDays(member.joinedAt, 1)) {
      cohort.day1 += 1;
    }
    if (member.lastActiveAt && member.lastActiveAt >= addUtcDays(member.joinedAt, 7) && now >= addUtcDays(member.joinedAt, 7)) {
      cohort.day7 += 1;
    }

    cohorts.set(key, cohort);
  }

  return [...cohorts.values()].map((value) => ({
    label: value.label,
    weekStart: value.weekStart,
    joined: value.joined,
    day1: ratio(value.day1, value.joined),
    day7: ratio(value.day7, value.joined),
    activated: ratio(value.activated, value.joined),
  }));
}

function earliestDate(...dates: Array<Date | null>) {
  return dates.filter(Boolean).sort((a, b) => Number(a) - Number(b))[0] ?? null;
}

function activationRate(
  members: Array<{ joinedAt: Date | null; firstMessageAt: Date | null; firstVoiceAt: Date | null; bot: boolean }>,
  since: Date,
) {
  const joined = members.filter((member) => !member.bot && member.joinedAt && member.joinedAt >= since);
  if (joined.length === 0) return 0;
  const activated = joined.filter((member) => member.firstMessageAt || member.firstVoiceAt).length;
  return ratio(activated, joined.length);
}

function buildOnboarding(
  members: Array<{
    joinedAt: Date | null;
    firstMessageAt: Date | null;
    firstVoiceAt: Date | null;
    bot: boolean;
  }>,
  since: Date,
  onboardingWindowDays: number,
) {
  const joined = members.filter((member) => !member.bot && member.joinedAt && member.joinedAt >= since);
  const activationWindowMs = onboardingWindowDays * 24 * 60 * 60 * 1000;
  const firstActionHours: number[] = [];
  let messageActivated = 0;
  let voiceActivated = 0;
  let activated = 0;

  for (const member of joined) {
    if (!member.joinedAt) continue;
    const firstAction = earliestDate(member.firstMessageAt, member.firstVoiceAt);
    const firstMessageInWindow =
      member.firstMessageAt && member.firstMessageAt.getTime() - member.joinedAt.getTime() <= activationWindowMs;
    const firstVoiceInWindow =
      member.firstVoiceAt && member.firstVoiceAt.getTime() - member.joinedAt.getTime() <= activationWindowMs;

    if (firstMessageInWindow) messageActivated += 1;
    if (firstVoiceInWindow) voiceActivated += 1;
    if (firstAction && firstAction.getTime() - member.joinedAt.getTime() <= activationWindowMs) {
      activated += 1;
      firstActionHours.push((firstAction.getTime() - member.joinedAt.getTime()) / 3_600_000);
    }
  }

  return {
    joined: joined.length,
    activated,
    messageActivated,
    voiceActivated,
    silent: Math.max(0, joined.length - activated),
    activationRate: ratio(activated, joined.length),
    medianTimeToFirstActionHours: median(firstActionHours),
  };
}

function buildAcquisition(
  members: Array<{
    joinedAt: Date | null;
    firstMessageAt: Date | null;
    firstVoiceAt: Date | null;
    lastActiveAt: Date | null;
    inviteCode: string | null;
    inviterId: string | null;
    bot: boolean;
  }>,
  invites: Array<{
    code: string;
    inviterId: string | null;
    channelId: string | null;
    uses: number;
    campaign: { id: string; name: string; source: string | null; owner: string | null } | null;
  }>,
  since: Date,
  now: Date,
) {
  const inviteMeta = new Map(invites.map((invite) => [invite.code, invite]));
  const buckets = new Map<
    string,
    {
      joins: number;
      activated: number;
      retainedD7: number;
      campaignId: string | null;
      campaignName: string | null;
      campaignSource: string | null;
      campaignOwner: string | null;
      inviterId: string | null;
      channelId: string | null;
      currentUses: number;
    }
  >();

  for (const member of members) {
    if (member.bot || !member.joinedAt || member.joinedAt < since) continue;
    const code = member.inviteCode ?? "unknown";
    const meta = inviteMeta.get(code);
    const bucket =
      buckets.get(code) ??
      {
        joins: 0,
        activated: 0,
        retainedD7: 0,
        campaignId: meta?.campaign?.id ?? null,
        campaignName: meta?.campaign?.name ?? null,
        campaignSource: meta?.campaign?.source ?? null,
        campaignOwner: meta?.campaign?.owner ?? null,
        inviterId: meta?.inviterId ?? member.inviterId ?? null,
        channelId: meta?.channelId ?? null,
        currentUses: meta?.uses ?? 0,
      };

    bucket.joins += 1;
    if (member.firstMessageAt || member.firstVoiceAt) bucket.activated += 1;
    if (member.lastActiveAt && member.lastActiveAt >= addUtcDays(member.joinedAt, 7) && now >= addUtcDays(member.joinedAt, 7)) {
      bucket.retainedD7 += 1;
    }

    buckets.set(code, bucket);
  }

  return [...buckets.entries()]
    .map(([code, bucket]) => ({
      code,
      campaignId: bucket.campaignId,
      campaignName: bucket.campaignName,
      campaignSource: bucket.campaignSource,
      campaignOwner: bucket.campaignOwner,
      inviterId: bucket.inviterId,
      channelId: bucket.channelId,
      joins: bucket.joins,
      activated: bucket.activated,
      retainedD7: bucket.retainedD7,
      activationRate: ratio(bucket.activated, bucket.joins),
      d7Retention: ratio(bucket.retainedD7, bucket.joins),
      currentUses: bucket.currentUses,
    }))
    .sort((a, b) => b.joins - a.joins)
    .slice(0, 12);
}

function buildRoleSegments(input: {
  roles: Array<{ id: string; name: string; color: number; position: number }>;
  roleMemberships: Array<{ roleId: string; member: { userId: string; bot: boolean; joinedAt: Date | null } }>;
  members: Array<{
    userId: string;
    joinedAt: Date | null;
    firstMessageAt: Date | null;
    firstVoiceAt: Date | null;
    lastActiveAt: Date | null;
    bot: boolean;
  }>;
  messageEvents: Array<{ userId: string }>;
  voiceSessions: Array<{ userId: string; durationSeconds: number }>;
  activeUserIds: Set<string>;
  since: Date;
  now: Date;
}) {
  const roleMeta = new Map(input.roles.map((role) => [role.id, role]));
  const roleIdsByUser = new Map<string, Set<string>>();
  const stats = new Map<
    string,
    {
      members: Set<string>;
      activeMembers: Set<string>;
      messages: number;
      voiceSeconds: number;
      joined: number;
      activated: number;
      retainedD7: number;
    }
  >();

  for (const role of input.roles) {
    stats.set(role.id, {
      members: new Set<string>(),
      activeMembers: new Set<string>(),
      messages: 0,
      voiceSeconds: 0,
      joined: 0,
      activated: 0,
      retainedD7: 0,
    });
  }

  for (const membership of input.roleMemberships) {
    if (membership.member.bot || !roleMeta.has(membership.roleId)) continue;
    const roleStats = stats.get(membership.roleId);
    if (!roleStats) continue;
    roleStats.members.add(membership.member.userId);
    ensureSet(roleIdsByUser, membership.member.userId).add(membership.roleId);
  }

  for (const event of input.messageEvents) {
    for (const roleId of roleIdsByUser.get(event.userId) ?? []) {
      const roleStats = stats.get(roleId);
      if (roleStats) roleStats.messages += 1;
    }
  }

  for (const session of input.voiceSessions) {
    for (const roleId of roleIdsByUser.get(session.userId) ?? []) {
      const roleStats = stats.get(roleId);
      if (roleStats) roleStats.voiceSeconds += session.durationSeconds;
    }
  }

  for (const userId of input.activeUserIds) {
    for (const roleId of roleIdsByUser.get(userId) ?? []) {
      stats.get(roleId)?.activeMembers.add(userId);
    }
  }

  for (const member of input.members) {
    if (member.bot || !member.joinedAt || member.joinedAt < input.since) continue;
    for (const roleId of roleIdsByUser.get(member.userId) ?? []) {
      const roleStats = stats.get(roleId);
      if (!roleStats) continue;
      roleStats.joined += 1;
      if (member.firstMessageAt || member.firstVoiceAt) roleStats.activated += 1;
      if (member.lastActiveAt && member.lastActiveAt >= addUtcDays(member.joinedAt, 7) && input.now >= addUtcDays(member.joinedAt, 7)) {
        roleStats.retainedD7 += 1;
      }
    }
  }

  return [...stats.entries()]
    .map(([roleId, roleStats]) => {
      const role = roleMeta.get(roleId);
      return {
        id: roleId,
        name: role?.name ?? roleId,
        color: role?.color ?? 0,
        members: roleStats.members.size,
        activeMembers: roleStats.activeMembers.size,
        messages: roleStats.messages,
        voiceHours: Number((roleStats.voiceSeconds / 3600).toFixed(1)),
        activationRate: ratio(roleStats.activated, roleStats.joined),
        d7Retention: ratio(roleStats.retainedD7, roleStats.joined),
      };
    })
    .filter((role) => role.members > 0 || role.messages > 0 || role.voiceHours > 0)
    .sort((a, b) => b.messages + b.voiceHours * 5 + b.activeMembers - (a.messages + a.voiceHours * 5 + a.activeMembers))
    .slice(0, 12);
}

function buildModeration(
  auditLogEvents: Array<{
    actionType: string;
    executorId: string | null;
    reasonPresent: boolean;
    createdAt: Date;
  }>,
): ModerationAnalytics {
  const actions = new Map<string, { count: number; reasoned: number; latestAt: Date }>();
  const moderators = new Map<string, { actions: number; reasoned: number }>();
  let reasoned = 0;
  let highRiskActions = 0;

  for (const event of auditLogEvents) {
    const action = actions.get(event.actionType) ?? {
      count: 0,
      reasoned: 0,
      latestAt: event.createdAt,
    };
    action.count += 1;
    if (event.reasonPresent) action.reasoned += 1;
    if (event.createdAt > action.latestAt) action.latestAt = event.createdAt;
    actions.set(event.actionType, action);

    const executorId = event.executorId ?? "unknown";
    const moderator = moderators.get(executorId) ?? { actions: 0, reasoned: 0 };
    moderator.actions += 1;
    if (event.reasonPresent) moderator.reasoned += 1;
    moderators.set(executorId, moderator);

    if (event.reasonPresent) reasoned += 1;
    if (isHighRiskModerationAction(event.actionType)) highRiskActions += 1;
  }

  return {
    actions: [...actions.entries()]
      .map(([actionType, action]) => ({
        actionType,
        count: action.count,
        reasoned: action.reasoned,
        reasonRate: ratio(action.reasoned, action.count),
        latestAt: action.latestAt.toISOString(),
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
    moderators: [...moderators.entries()]
      .map(([executorId, moderator]) => ({
        executorId,
        actions: moderator.actions,
        reasoned: moderator.reasoned,
        reasonRate: ratio(moderator.reasoned, moderator.actions),
      }))
      .sort((a, b) => b.actions - a.actions)
      .slice(0, 12),
    reasonRate: ratio(reasoned, auditLogEvents.length),
    uniqueModerators: moderators.size,
    highRiskActions,
  };
}

function isHighRiskModerationAction(actionType: string) {
  return /(ban|kick|delete|timeout|prune|role|permission)/i.test(actionType);
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
  return Number(value.toFixed(1));
}

function averageRetention(retention: RetentionPoint[], key: "day1" | "day7") {
  const cohorts = retention.filter((point) => point.joined > 0);
  if (cohorts.length === 0) return 0;
  return Math.round(cohorts.reduce((sum, point) => sum + point[key], 0) / cohorts.length);
}

function ratio(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}

function calculateHealthScore(input: {
  activeMembers: number;
  memberCountEstimate: number;
  activationRate: number;
  d7Retention: number;
  messages: number;
  moderationActions: number;
  leaves: number;
  joins: number;
}) {
  const stickiness = ratio(input.activeMembers, Math.max(input.memberCountEstimate, 1));
  const growthBalance = input.joins === 0 ? 50 : Math.max(0, 100 - ratio(input.leaves, input.joins));
  const moderationDrag = Math.min(20, input.moderationActions * 2);
  const volumeScore = Math.min(100, input.messages / 20);

  return Math.max(
    0,
    Math.min(
      100,
      Math.round(
        stickiness * 0.2 +
          input.activationRate * 0.25 +
          input.d7Retention * 0.25 +
          growthBalance * 0.15 +
          volumeScore * 0.15 -
          moderationDrag,
      ),
    ),
  );
}

function buildInsights(input: {
  daily: DailyPoint[];
  channels: ChannelPoint[];
  onboarding: OnboardingFunnel;
  acquisition: InviteAcquisitionPoint[];
  roles: RoleSegmentPoint[];
  moderation: ModerationAnalytics;
  weeklyComparison: WeeklyComparison;
  totals: GuildAnalytics["totals"];
  healthScore: number;
  hasBot: boolean;
  plan: GuildPlan;
}): DashboardInsight[] {
  const insights: DashboardInsight[] = [];

  if (!input.hasBot) {
    insights.push({
      title: "Bot が未接続です",
      body: "分析は Discord Bot が参加した時点から始まります。OAuth ログイン後、対象サーバーに Bot を追加してください。",
      severity: "CRITICAL",
      type: "BILLING",
      impactScore: 95,
    });
  }

  if (input.totals.activationRate > 0 && input.totals.activationRate < 35) {
    insights.push({
      title: "新規メンバーの初回行動が弱いです",
      body: "参加後 7 日以内にメッセージかボイス参加をしたメンバーが少ないため、導線チャンネル、自己紹介、初回ロール付与を見直す余地があります。",
      severity: "WATCH",
      type: "RETENTION",
      impactScore: 82,
    });
  }

  if (input.onboarding.joined >= 10 && input.onboarding.silent / input.onboarding.joined > 0.5) {
    insights.push({
      title: "新規参加者の半数以上が沈黙しています",
      body: "オンボーディング期間内に初回メッセージまたはボイス参加へ到達していないメンバーが多いです。歓迎チャンネルから最初の発言先までの導線を短くしてください。",
      severity: "WATCH",
      type: "RETENTION",
      impactScore: 84,
    });
  }

  if (input.totals.d7Retention > 0 && input.totals.d7Retention < 25) {
    insights.push({
      title: "7日後維持率が危険水準です",
      body: "流入直後の会話参加が続いていません。歓迎導線、イベント告知、質問への初動返信を重点的に改善してください。",
      severity: "CRITICAL",
      type: "RETENTION",
      impactScore: 90,
    });
  }

  const weakInvite = input.acquisition.find((invite) => invite.joins >= 10 && invite.activationRate < 35);
  if (weakInvite) {
    insights.push({
      title: "低活性な招待流入があります",
      body: `招待 ${weakInvite.code} は参加数がある一方、初回行動率が ${weakInvite.activationRate}% に留まっています。招待先の導線や期待値と実際のチャンネル構成を確認してください。`,
      severity: "WATCH",
      type: "GROWTH",
      impactScore: 78,
    });
  }

  const topChannel = input.channels[0];
  const totalChannelMessages = input.channels.reduce((sum, channel) => sum + channel.messages, 0);
  if (topChannel && totalChannelMessages > 0 && topChannel.messages / totalChannelMessages > 0.65) {
    insights.push({
      title: "会話が特定チャンネルに偏っています",
      body: `${topChannel.name} が表示上位チャンネルの大半を占めています。専門チャンネルの整理や導線改善で会話の発見性を上げられます。`,
      severity: "INFO",
      type: "CHANNEL",
      impactScore: 58,
    });
  }

  const weakRole = input.roles.find((role) => role.members >= 10 && role.activationRate > 0 && role.activationRate < 35);
  if (weakRole) {
    insights.push({
      title: "低活性なロールセグメントがあります",
      body: `${weakRole.name} ロールの初回行動率が ${weakRole.activationRate}% に留まっています。ロール付与後の案内、参加先チャンネル、イベント導線を確認してください。`,
      severity: "WATCH",
      type: "ENGAGEMENT",
      impactScore: 74,
    });
  }

  if (input.moderation.highRiskActions >= 10 && input.moderation.reasonRate < 50) {
    insights.push({
      title: "モデレーション理由の記録が不足しています",
      body: `高リスク操作が ${input.moderation.highRiskActions} 件ありますが、理由付きの記録は ${input.moderation.reasonRate}% です。監査性を上げるため、kick/ban/role 変更時の理由入力を運用ルールにしてください。`,
      severity: "WATCH",
      type: "MODERATION",
      impactScore: 72,
    });
  }

  if (
    input.weeklyComparison.messages.previous > 30 &&
    input.weeklyComparison.messages.current < input.weeklyComparison.messages.previous * 0.65
  ) {
    insights.push({
      title: "直近の発言量が落ちています",
      body: "過去 7 日のメッセージ数が前週比で 35% 以上減少しています。告知、イベント、主要メンバーの沈黙を確認してください。",
      severity: "WATCH",
      type: "ENGAGEMENT",
      impactScore: 76,
    });
  }

  if (
    input.weeklyComparison.activeMembers.previous > 10 &&
    input.weeklyComparison.activeMembers.current < input.weeklyComparison.activeMembers.previous * 0.7
  ) {
    insights.push({
      title: "アクティブメンバーが減少しています",
      body: "日次アクティブの合計が前週比で 30% 以上低下しています。主要ロール、招待流入、イベント後の定着状況を確認してください。",
      severity: "WATCH",
      type: "ENGAGEMENT",
      impactScore: 77,
    });
  }

  if (
    input.weeklyComparison.moderationActions.previous >= 3 &&
    input.weeklyComparison.moderationActions.current > input.weeklyComparison.moderationActions.previous * 1.8
  ) {
    insights.push({
      title: "モデレーション操作が急増しています",
      body: "監査ログ上のモデレーション操作が前週比で大きく増えています。荒らし、ロール運用変更、権限調整の集中がないか確認してください。",
      severity: "WATCH",
      type: "MODERATION",
      impactScore: 73,
    });
  }

  if (input.plan === "FREE" && input.totals.messages > 1000) {
    insights.push({
      title: "分析履歴の上限に近づいています",
      body: "Free は 30 日履歴です。長期のコホート、CSV、異常検知を販売価値にするには Pro 以上の機能を有効化してください。",
      severity: "INFO",
      type: "BILLING",
      impactScore: 62,
    });
  }

  if (insights.length === 0) {
    insights.push({
      title: "まずはデータ収集を続けましょう",
      body: "30 日分のメタデータが貯まると、維持率、時間帯、チャンネル分散、異常検知の精度が上がります。",
      severity: "INFO",
      type: "GROWTH",
      impactScore: 45,
    });
  }

  return insights.slice(0, 5);
}
