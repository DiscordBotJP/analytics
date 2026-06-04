import "dotenv/config";
import { Prisma, PrismaClient } from "@prisma/client";
import { REQUIRED_BOT_PERMISSIONS } from "../src/lib/discord";
import { addUtcDays, startOfUtcDay } from "../src/lib/utils";

const prisma = new PrismaClient();
const guildId = "demo-guild";
const channels = [
  { id: "demo-general", name: "general", type: "GuildText" },
  { id: "demo-welcome", name: "welcome", type: "GuildText" },
  { id: "demo-events", name: "events", type: "GuildText" },
  { id: "demo-voice", name: "voice lounge", type: "GuildVoice" },
  { id: "demo-counter-members", name: "Members: 4,200", type: "GuildVoice" },
  { id: "demo-counter-health", name: "Health: 80/100", type: "GuildVoice" },
];
const roles = [
  { id: "demo-role-newcomer", name: "Newcomer", color: 0x38bdf8, position: 3 },
  { id: "demo-role-event", name: "Event Regular", color: 0xf59e0b, position: 2 },
  { id: "demo-role-vip", name: "Core Member", color: 0x2dd4bf, position: 1 },
];
const invites = [
  { code: "launch", inviterId: "demo-admin-1", channelId: "demo-welcome", uses: 68 },
  { code: "events", inviterId: "demo-admin-2", channelId: "demo-events", uses: 34 },
  { code: "partners", inviterId: "demo-partner-1", channelId: "demo-welcome", uses: 18 },
];

type ChannelDailyAccumulator = Prisma.ChannelDailyMetricCreateManyInput & {
  activeUsers: Set<string>;
};

function createSeededRandom(seed = 20260604) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randomInt(random: () => number, max: number) {
  return Math.floor(random() * max);
}

function metricKey(...parts: string[]) {
  return parts.join(":");
}

async function createManyBatches<T>(
  rows: T[],
  writeBatch: (data: T[]) => Promise<unknown>,
  batchSize = 500,
) {
  for (let index = 0; index < rows.length; index += batchSize) {
    await writeBatch(rows.slice(index, index + batchSize));
  }
}

async function resetDemoFacts() {
  await prisma.guildMemberRole.deleteMany({ where: { guildId } });
  await prisma.inviteDailyMetric.deleteMany({ where: { guildId } });
  await prisma.memberDailyMetric.deleteMany({ where: { guildId } });
  await prisma.channelDailyMetric.deleteMany({ where: { guildId } });
  await prisma.messageEvent.deleteMany({ where: { guildId } });
  await prisma.voiceSession.deleteMany({ where: { guildId } });
  await prisma.auditLogEvent.deleteMany({ where: { guildId } });
  await prisma.guildMember.deleteMany({ where: { guildId } });
}

function bumpInviteMetric(
  metrics: Map<string, Prisma.InviteDailyMetricCreateManyInput>,
  inviteCode: string,
  date: Date,
  activated: boolean,
  retainedD7: boolean,
) {
  const key = metricKey(inviteCode, date.toISOString());
  const current = metrics.get(key);
  if (current) {
    current.joins = Number(current.joins ?? 0) + 1;
    current.activated = Number(current.activated ?? 0) + (activated ? 1 : 0);
    current.retainedD7 = Number(current.retainedD7 ?? 0) + (retainedD7 ? 1 : 0);
    return;
  }

  metrics.set(key, {
    guildId,
    inviteCode,
    date,
    joins: 1,
    activated: activated ? 1 : 0,
    retainedD7: retainedD7 ? 1 : 0,
  });
}

function bumpMemberDailyMetric(
  metrics: Map<string, Prisma.MemberDailyMetricCreateManyInput>,
  userId: string,
  date: Date,
) {
  const key = metricKey(userId, date.toISOString());
  const current = metrics.get(key);
  if (current) {
    current.messages = Number(current.messages ?? 0) + 1;
    current.active = true;
    return;
  }

  metrics.set(key, {
    guildId,
    userId,
    date,
    messages: 1,
    active: true,
  });
}

function bumpChannelDailyMetric(
  metrics: Map<string, ChannelDailyAccumulator>,
  channelId: string,
  userId: string,
  date: Date,
) {
  const key = metricKey(channelId, date.toISOString());
  let current = metrics.get(key);
  if (!current) {
    current = {
      guildId,
      channelId,
      date,
      messages: 0,
      activeMembers: 0,
      activeUsers: new Set<string>(),
    };
    metrics.set(key, current);
  }

  current.messages = Number(current.messages ?? 0) + 1;
  current.activeUsers.add(userId);
}

async function main() {
  await prisma.discordGuild.upsert({
    where: { id: guildId },
    create: {
      id: guildId,
      name: "DiscordBotJp Demo",
      memberCountEstimate: 4200,
      botJoinedAt: new Date(),
      config: { create: { plan: "BUSINESS", allowedRoleIdsJson: JSON.stringify(["demo-role-event", "demo-role-vip"]) } },
      subscription: { create: { plan: "BUSINESS", status: "ACTIVE" } },
    },
    update: {
      name: "DiscordBotJp Demo",
      memberCountEstimate: 4200,
      botJoinedAt: new Date(),
    },
  });

  await prisma.guildConfig.update({
    where: { guildId },
    data: {
      plan: "BUSINESS",
      allowedRoleIdsJson: JSON.stringify(["demo-role-event", "demo-role-vip"]),
    },
  });

  await prisma.guildIntegrationHealth.upsert({
    where: { guildId },
    create: {
      guildId,
      botUserId: "demo-bot",
      botPermissions: REQUIRED_BOT_PERMISSIONS.toString(),
      missingPermissionsJson: "[]",
      guildMembersIntentEnabled: true,
      messageContentIntentEnabled: false,
      inviteSyncStatus: "ok",
      auditLogStatus: "ready",
      lastInviteSyncAt: new Date(),
      lastCheckedAt: new Date(),
    },
    update: {
      botPermissions: REQUIRED_BOT_PERMISSIONS.toString(),
      missingPermissionsJson: "[]",
      guildMembersIntentEnabled: true,
      messageContentIntentEnabled: false,
      inviteSyncStatus: "ok",
      auditLogStatus: "ready",
      lastInviteSyncAt: new Date(),
      lastInviteSyncError: null,
      lastCheckedAt: new Date(),
    },
  });

  for (const channel of channels) {
    await prisma.guildChannel.upsert({
      where: { id: channel.id },
      create: { ...channel, guildId },
      update: { name: channel.name, type: channel.type },
    });
  }

  await prisma.guildCounter.upsert({
    where: { guildId_metric: { guildId, metric: "member_count" } },
    create: {
      guildId,
      metric: "member_count",
      channelId: "demo-counter-members",
      nameTemplate: "Members: {value}",
    },
    update: {
      channelId: "demo-counter-members",
      nameTemplate: "Members: {value}",
      enabled: true,
    },
  });

  await prisma.guildCounter.upsert({
    where: { guildId_metric: { guildId, metric: "health_score" } },
    create: {
      guildId,
      metric: "health_score",
      channelId: "demo-counter-health",
      nameTemplate: "Health: {value}",
    },
    update: {
      channelId: "demo-counter-health",
      nameTemplate: "Health: {value}",
      enabled: true,
    },
  });

  for (const target of [
    { metric: "health_score", targetValue: 75 },
    { metric: "activation_rate", targetValue: 45 },
    { metric: "d7_retention", targetValue: 30 },
    { metric: "moderation_reason_rate", targetValue: 70 },
  ]) {
    await prisma.guildKpiTarget.upsert({
      where: { guildId_metric: { guildId, metric: target.metric } },
      create: {
        guildId,
        metric: target.metric,
        targetValue: target.targetValue,
      },
      update: {
        targetValue: target.targetValue,
        enabled: true,
      },
    });
  }

  await prisma.guildCustomMonitor.deleteMany({
    where: { guildId, createdBy: "seed" },
  });
  await prisma.guildCustomMonitor.createMany({
    data: [
      {
        guildId,
        createdBy: "seed",
        name: "Weekly activity floor",
        metric: "message_count",
        operator: "lte",
        threshold: 500,
        windowDays: 7,
      },
      {
        guildId,
        createdBy: "seed",
        name: "Moderation spike watch",
        metric: "moderation_actions",
        operator: "gte",
        threshold: 20,
        windowDays: 7,
      },
    ],
  });

  for (const role of roles) {
    await prisma.guildRole.upsert({
      where: { id: role.id },
      create: {
        ...role,
        guildId,
        mentionable: true,
        permissions: "0",
        lastSeenAt: new Date(),
      },
      update: {
        name: role.name,
        color: role.color,
        position: role.position,
        mentionable: true,
        lastSeenAt: new Date(),
      },
    });
  }

  for (const invite of invites) {
    await prisma.guildInvite.upsert({
      where: { guildId_code: { guildId, code: invite.code } },
      create: {
        guildId,
        code: invite.code,
        channelId: invite.channelId,
        inviterId: invite.inviterId,
        uses: invite.uses,
        createdAt: addUtcDays(new Date(), -35),
      },
      update: {
        channelId: invite.channelId,
        inviterId: invite.inviterId,
        uses: invite.uses,
        lastSeenAt: new Date(),
      },
    });
  }

  const today = startOfUtcDay(new Date());
  const random = createSeededRandom();
  const now = new Date();
  const guildMembers: Prisma.GuildMemberCreateManyInput[] = [];
  const guildMemberRoles: Prisma.GuildMemberRoleCreateManyInput[] = [];
  const inviteDailyMetrics = new Map<string, Prisma.InviteDailyMetricCreateManyInput>();
  const messageEvents: Prisma.MessageEventCreateManyInput[] = [];
  const memberDailyMetrics = new Map<string, Prisma.MemberDailyMetricCreateManyInput>();
  const channelDailyMetrics = new Map<string, ChannelDailyAccumulator>();
  const voiceSessions: Prisma.VoiceSessionCreateManyInput[] = [];
  const auditLogEvents: Prisma.AuditLogEventCreateManyInput[] = [];

  await resetDemoFacts();

  for (let userIndex = 0; userIndex < 120; userIndex += 1) {
    const memberId = `demo-member-${userIndex}`;
    const userId = `demo-user-${userIndex}`;
    const joinedAt = addUtcDays(today, -randomInt(random, 28));
    const firstMessageAt = random() > 0.2 ? addUtcDays(joinedAt, randomInt(random, 4)) : null;
    const firstVoiceAt = random() > 0.72 ? addUtcDays(joinedAt, randomInt(random, 6)) : null;
    const lastActiveAt = random() > 0.18 ? addUtcDays(today, -randomInt(random, 7)) : firstMessageAt;
    const invite = invites[userIndex % invites.length];

    guildMembers.push({
      id: memberId,
      guildId,
      userId,
      username: `member-${userIndex}`,
      joinedAt,
      firstMessageAt,
      firstVoiceAt,
      lastActiveAt,
      inviteCode: invite.code,
      inviterId: invite.inviterId,
    });

    const assignedRoleIds = [
      "demo-role-newcomer",
      ...(userIndex % 3 === 0 ? ["demo-role-event"] : []),
      ...(userIndex % 8 === 0 ? ["demo-role-vip"] : []),
    ];

    for (const roleId of assignedRoleIds) {
      guildMemberRoles.push({
        guildId,
        memberId,
        roleId,
        assignedAt: joinedAt,
        lastSeenAt: now,
      });
    }

    bumpInviteMetric(
      inviteDailyMetrics,
      invite.code,
      startOfUtcDay(joinedAt),
      Boolean(firstMessageAt || firstVoiceAt),
      Boolean(lastActiveAt && lastActiveAt >= addUtcDays(joinedAt, 7)),
    );
  }

  for (let dayOffset = 0; dayOffset < 30; dayOffset += 1) {
    const date = addUtcDays(today, -dayOffset);
    const messageCount = 70 + randomInt(random, 90) + (dayOffset < 7 ? 40 : 0);
    for (let i = 0; i < messageCount; i += 1) {
      const userId = `demo-user-${randomInt(random, 120)}`;
      const channel = channels[randomInt(random, 3)];

      messageEvents.push({
        id: `demo-message-${dayOffset}-${i}`,
        guildId,
        channelId: channel.id,
        userId,
        createdAt: new Date(date.getTime() + i * 60_000),
        lengthBucket: [20, 80, 200][randomInt(random, 3)],
      });
      bumpMemberDailyMetric(memberDailyMetrics, userId, date);
      bumpChannelDailyMetric(channelDailyMetrics, channel.id, userId, date);
    }
  }

  for (let i = 0; i < 55; i += 1) {
    const startedAt = addUtcDays(today, -randomInt(random, 20));
    const durationSeconds = 900 + randomInt(random, 7200);
    voiceSessions.push({
      guildId,
      userId: `demo-user-${randomInt(random, 120)}`,
      channelId: "demo-voice",
      startedAt,
      endedAt: new Date(startedAt.getTime() + durationSeconds * 1000),
      durationSeconds,
    });
  }

  const auditActions = ["MemberKick", "MemberBanAdd", "MemberRoleUpdate", "MessageDelete", "ChannelUpdate"];
  for (let i = 0; i < 34; i += 1) {
    auditLogEvents.push({
      id: `demo-audit-${i}`,
      guildId,
      actionType: auditActions[i % auditActions.length],
      executorId: `demo-mod-${i % 4}`,
      targetId: `demo-user-${i % 25}`,
      reasonPresent: i % 3 !== 0,
      createdAt: addUtcDays(today, -Math.floor(i / 2)),
    });
  }

  const channelDailyMetricRows: Prisma.ChannelDailyMetricCreateManyInput[] = Array.from(
    channelDailyMetrics.values(),
    ({ activeUsers, ...metric }) => ({
      ...metric,
      activeMembers: activeUsers.size,
    }),
  );

  await createManyBatches(guildMembers, (data) => prisma.guildMember.createMany({ data }));
  await createManyBatches(guildMemberRoles, (data) => prisma.guildMemberRole.createMany({ data }));
  await createManyBatches(Array.from(inviteDailyMetrics.values()), (data) =>
    prisma.inviteDailyMetric.createMany({ data }),
  );
  await createManyBatches(messageEvents, (data) => prisma.messageEvent.createMany({ data }));
  await createManyBatches(Array.from(memberDailyMetrics.values()), (data) =>
    prisma.memberDailyMetric.createMany({ data }),
  );
  await createManyBatches(channelDailyMetricRows, (data) =>
    prisma.channelDailyMetric.createMany({ data }),
  );
  await createManyBatches(voiceSessions, (data) => prisma.voiceSession.createMany({ data }));
  await createManyBatches(auditLogEvents, (data) => prisma.auditLogEvent.createMany({ data }));

  console.log(`Seeded ${guildId}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
