import type { GuildPlan } from "@prisma/client";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays, safeJson, startOfUtcDay } from "@/lib/utils";

export type CampaignInvitePoint = {
  code: string;
  inviterId: string | null;
  channelId: string | null;
  channelName: string | null;
  currentUses: number;
  joins: number;
  activated: number;
  retainedD7: number;
  activationRate: number;
  d7Retention: number;
};

export type CampaignChannelPoint = {
  id: string;
  label: string;
  firstActions: number;
  members: number;
  messages: number;
  voiceSeconds: number;
};

export type CampaignMemberPoint = {
  userId: string;
  displayName: string;
  joinedAt: string;
  inviteCode: string | null;
  firstActionAt: string | null;
  firstActionType: "message" | "voice" | null;
  hoursToFirstAction: number | null;
  retainedD7: boolean | null;
  lastActiveAt: string | null;
};

export type InviteCampaignDrilldown = {
  guild: {
    id: string;
    name: string;
    icon: string | null;
    plan: GuildPlan;
  };
  allowed: boolean;
  campaign: {
    id: string;
    name: string;
    source: string | null;
    owner: string | null;
    notes: string | null;
  };
  windowDays: number;
  totals: {
    invites: number;
    joins: number;
    activated: number;
    retainedD7: number;
    day7Eligible: number;
    activationRate: number;
    d7Retention: number;
    currentUses: number;
    medianHoursToFirstAction: number | null;
  };
  invites: CampaignInvitePoint[];
  channels: CampaignChannelPoint[];
  members: CampaignMemberPoint[];
  planLimits: ReturnType<typeof getPlan>["limits"];
};

type CampaignMemberRecord = {
  userId: string;
  username: string | null;
  displayName: string | null;
  joinedAt: Date | null;
  firstMessageAt: Date | null;
  firstVoiceAt: Date | null;
  lastActiveAt: Date | null;
  inviteCode: string | null;
};

type FirstAction = {
  type: "message" | "voice";
  at: Date;
  channelId: string | null;
};

export async function getInviteCampaignDrilldown(
  guildId: string,
  campaignReference: string,
  requestedDays = 90,
): Promise<InviteCampaignDrilldown | null> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return null;

  const campaign = await prisma.inviteCampaign.findFirst({
    where: {
      guildId,
      OR: [{ id: campaignReference }, { name: campaignReference }],
    },
    include: {
      invites: {
        select: {
          code: true,
          inviterId: true,
          channelId: true,
          uses: true,
        },
        orderBy: { code: "asc" },
      },
    },
  });

  if (!campaign) return null;

  const plan = effectiveGuildPlan(guild);
  const planLimits = getPlan(plan).limits;
  const windowDays = Math.min(Math.max(requestedDays, 7), planLimits.historyDays);
  const now = new Date();
  const since = addUtcDays(startOfUtcDay(now), -windowDays + 1);
  const base = {
    guild: {
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      plan,
    },
    allowed: planLimits.inviteCampaigns,
    campaign: {
      id: campaign.id,
      name: campaign.name,
      source: campaign.source,
      owner: campaign.owner,
      notes: campaign.notes,
    },
    windowDays,
    totals: emptyTotals(campaign.invites.length, campaign.invites.reduce((sum, invite) => sum + invite.uses, 0)),
    invites: campaign.invites.map((invite) => emptyInvitePoint(invite)),
    channels: [],
    members: [],
    planLimits,
  };

  if (!planLimits.inviteCampaigns) return base;
  const inviteCodes = campaign.invites.map((invite) => invite.code);
  if (inviteCodes.length === 0) return base;

  const members = await prisma.guildMember.findMany({
    where: {
      guildId,
      bot: false,
      inviteCode: { in: inviteCodes },
      joinedAt: { gte: since },
    },
    select: {
      userId: true,
      username: true,
      displayName: true,
      joinedAt: true,
      firstMessageAt: true,
      firstVoiceAt: true,
      lastActiveAt: true,
      inviteCode: true,
    },
    orderBy: { joinedAt: "desc" },
  });

  if (members.length === 0) return base;

  const userIds = members.map((member) => member.userId);
  const ignoredChannelIds = safeJson<string[]>(guild.config?.ignoredChannelIdsJson, []);
  const channelWhere = ignoredChannelIds.length > 0 ? { notIn: ignoredChannelIds } : undefined;
  const [messageEvents, voiceSessions, channels] = await Promise.all([
    prisma.messageEvent.findMany({
      where: {
        guildId,
        userId: { in: userIds },
        createdAt: { gte: since },
        channelId: channelWhere,
      },
      select: { userId: true, channelId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.voiceSession.findMany({
      where: {
        guildId,
        userId: { in: userIds },
        startedAt: { gte: since },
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
  ]);

  const memberByUserId = new Map(members.map((member) => [member.userId, member]));
  const firstActionByUser = new Map<string, FirstAction>();
  const channelLabels = new Map(channels.map((channel) => [channel.id, channel.name]));
  const channelStats = new Map<string, { firstActions: number; members: Set<string>; messages: number; voiceSeconds: number }>();

  for (const event of messageEvents) {
    const member = memberByUserId.get(event.userId);
    if (!member?.joinedAt || !isWithinActivationWindow(event.createdAt, member.joinedAt)) continue;
    setFirstAction(firstActionByUser, event.userId, { type: "message", at: event.createdAt, channelId: event.channelId });
    const stats = ensureChannelStats(channelStats, event.channelId);
    stats.messages += 1;
    stats.members.add(event.userId);
  }

  for (const session of voiceSessions) {
    const member = memberByUserId.get(session.userId);
    if (!member?.joinedAt || !isWithinActivationWindow(session.startedAt, member.joinedAt)) continue;
    setFirstAction(firstActionByUser, session.userId, { type: "voice", at: session.startedAt, channelId: session.channelId });
    const stats = ensureChannelStats(channelStats, session.channelId);
    stats.voiceSeconds += session.durationSeconds;
    stats.members.add(session.userId);
  }

  for (const member of members) {
    const fallback = fallbackFirstAction(member);
    if (fallback) setFirstAction(firstActionByUser, member.userId, fallback);
  }

  for (const action of firstActionByUser.values()) {
    if (!action.channelId) continue;
    ensureChannelStats(channelStats, action.channelId).firstActions += 1;
  }

  const memberPoints = members.map((member) => buildMemberPoint(member, firstActionByUser.get(member.userId), now));
  const inviteStats = buildInvitePoints(campaign.invites, memberPoints, channels);
  const channelsBreakdown = [...channelStats.entries()]
    .map(([channelId, stats]) => ({
      id: channelId,
      label: channelLabels.get(channelId) ?? `#${channelId.slice(-6)}`,
      firstActions: stats.firstActions,
      members: stats.members.size,
      messages: stats.messages,
      voiceSeconds: stats.voiceSeconds,
    }))
    .sort((left, right) => right.firstActions + right.messages / 10 + right.voiceSeconds / 600 - (left.firstActions + left.messages / 10 + left.voiceSeconds / 600))
    .slice(0, 12);

  return {
    ...base,
    totals: buildTotals(inviteStats, memberPoints),
    invites: inviteStats,
    channels: channelsBreakdown,
    members: memberPoints.slice(0, 80),
  };
}

function buildInvitePoints(
  invites: Array<{ code: string; inviterId: string | null; channelId: string | null; uses: number }>,
  members: CampaignMemberPoint[],
  channels: Array<{ id: string; name: string }>,
) {
  const channelLabels = new Map(channels.map((channel) => [channel.id, channel.name]));

  return invites
    .map((invite) => {
      const joinedMembers = members.filter((member) => member.inviteCode === invite.code);
      const activated = joinedMembers.filter((member) => member.firstActionAt).length;
      const retainedD7 = joinedMembers.filter((member) => member.retainedD7).length;

      return {
        code: invite.code,
        inviterId: invite.inviterId,
        channelId: invite.channelId,
        channelName: invite.channelId ? channelLabels.get(invite.channelId) ?? null : null,
        currentUses: invite.uses,
        joins: joinedMembers.length,
        activated,
        retainedD7,
        activationRate: ratio(activated, joinedMembers.length),
        d7Retention: ratio(retainedD7, joinedMembers.length),
      };
    })
    .sort((left, right) => right.joins + right.activationRate / 100 - (left.joins + left.activationRate / 100));
}

function buildMemberPoint(member: CampaignMemberRecord, firstAction: FirstAction | undefined, now: Date): CampaignMemberPoint {
  const joinedAt = member.joinedAt ?? new Date(0);
  const eligibleD7 = now >= addUtcDays(joinedAt, 7);
  const retainedD7 = eligibleD7 ? Boolean(member.lastActiveAt && member.lastActiveAt >= addUtcDays(joinedAt, 7)) : null;

  return {
    userId: member.userId,
    displayName: member.displayName ?? member.username ?? member.userId,
    joinedAt: joinedAt.toISOString(),
    inviteCode: member.inviteCode,
    firstActionAt: firstAction?.at.toISOString() ?? null,
    firstActionType: firstAction?.type ?? null,
    hoursToFirstAction: firstAction ? Math.max(0, Math.round((firstAction.at.getTime() - joinedAt.getTime()) / 36_000) / 100) : null,
    retainedD7,
    lastActiveAt: member.lastActiveAt?.toISOString() ?? null,
  };
}

function buildTotals(invites: CampaignInvitePoint[], members: CampaignMemberPoint[]) {
  const joins = invites.reduce((sum, invite) => sum + invite.joins, 0);
  const activated = invites.reduce((sum, invite) => sum + invite.activated, 0);
  const retainedD7 = invites.reduce((sum, invite) => sum + invite.retainedD7, 0);
  const day7Eligible = members.filter((member) => member.retainedD7 !== null).length;
  const hours = members
    .map((member) => member.hoursToFirstAction)
    .filter((value): value is number => value !== null)
    .sort((left, right) => left - right);

  return {
    invites: invites.length,
    joins,
    activated,
    retainedD7,
    day7Eligible,
    activationRate: ratio(activated, joins),
    d7Retention: ratio(retainedD7, day7Eligible),
    currentUses: invites.reduce((sum, invite) => sum + invite.currentUses, 0),
    medianHoursToFirstAction: median(hours),
  };
}

function emptyTotals(invites: number, currentUses: number): InviteCampaignDrilldown["totals"] {
  return {
    invites,
    joins: 0,
    activated: 0,
    retainedD7: 0,
    day7Eligible: 0,
    activationRate: 0,
    d7Retention: 0,
    currentUses,
    medianHoursToFirstAction: null,
  };
}

function emptyInvitePoint(invite: { code: string; inviterId: string | null; channelId: string | null; uses: number }): CampaignInvitePoint {
  return {
    code: invite.code,
    inviterId: invite.inviterId,
    channelId: invite.channelId,
    channelName: null,
    currentUses: invite.uses,
    joins: 0,
    activated: 0,
    retainedD7: 0,
    activationRate: 0,
    d7Retention: 0,
  };
}

function fallbackFirstAction(member: CampaignMemberRecord): FirstAction | null {
  if (member.firstMessageAt && member.joinedAt && isWithinActivationWindow(member.firstMessageAt, member.joinedAt)) {
    return { type: "message", at: member.firstMessageAt, channelId: null };
  }
  if (member.firstVoiceAt && member.joinedAt && isWithinActivationWindow(member.firstVoiceAt, member.joinedAt)) {
    return { type: "voice", at: member.firstVoiceAt, channelId: null };
  }
  return null;
}

function setFirstAction(map: Map<string, FirstAction>, userId: string, action: FirstAction) {
  const current = map.get(userId);
  if (!current || action.at < current.at) {
    map.set(userId, action);
  }
}

function ensureChannelStats(map: Map<string, { firstActions: number; members: Set<string>; messages: number; voiceSeconds: number }>, channelId: string) {
  const current = map.get(channelId);
  if (current) return current;
  const next = { firstActions: 0, members: new Set<string>(), messages: 0, voiceSeconds: 0 };
  map.set(channelId, next);
  return next;
}

function isWithinActivationWindow(value: Date, joinedAt: Date) {
  return value >= joinedAt && value <= addUtcDays(joinedAt, 7);
}

function ratio(numerator: number, denominator: number) {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 100);
}

function median(values: number[]) {
  if (values.length === 0) return null;
  const middle = Math.floor(values.length / 2);
  if (values.length % 2 === 1) return values[middle];
  return Number(((values[middle - 1] + values[middle]) / 2).toFixed(2));
}
