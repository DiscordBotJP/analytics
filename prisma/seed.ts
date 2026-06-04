import "dotenv/config";
import { PrismaClient } from "@prisma/client";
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

  for (let userIndex = 0; userIndex < 120; userIndex += 1) {
    const userId = `demo-user-${userIndex}`;
    const joinedAt = addUtcDays(today, -Math.floor(Math.random() * 28));
    const firstMessageAt = Math.random() > 0.2 ? addUtcDays(joinedAt, Math.floor(Math.random() * 4)) : null;
    const firstVoiceAt = Math.random() > 0.72 ? addUtcDays(joinedAt, Math.floor(Math.random() * 6)) : null;
    const lastActiveAt = Math.random() > 0.18 ? addUtcDays(today, -Math.floor(Math.random() * 7)) : firstMessageAt;
    const invite = invites[userIndex % invites.length];

    const memberRecord = await prisma.guildMember.upsert({
      where: { guildId_userId: { guildId, userId } },
      create: {
        guildId,
        userId,
        username: `member-${userIndex}`,
        joinedAt,
        firstMessageAt,
        firstVoiceAt,
        lastActiveAt,
        inviteCode: invite.code,
        inviterId: invite.inviterId,
      },
      update: { joinedAt, firstMessageAt, firstVoiceAt, lastActiveAt, inviteCode: invite.code, inviterId: invite.inviterId },
    });

    const assignedRoleIds = [
      "demo-role-newcomer",
      ...(userIndex % 3 === 0 ? ["demo-role-event"] : []),
      ...(userIndex % 8 === 0 ? ["demo-role-vip"] : []),
    ];

    for (const roleId of assignedRoleIds) {
      await prisma.guildMemberRole.upsert({
        where: {
          guildId_memberId_roleId: {
            guildId,
            memberId: memberRecord.id,
            roleId,
          },
        },
        create: {
          guildId,
          memberId: memberRecord.id,
          roleId,
          assignedAt: joinedAt,
          lastSeenAt: new Date(),
        },
        update: { lastSeenAt: new Date() },
      });
    }

    await prisma.inviteDailyMetric.upsert({
      where: {
        guildId_inviteCode_date: {
          guildId,
          inviteCode: invite.code,
          date: startOfUtcDay(joinedAt),
        },
      },
      create: {
        guildId,
        inviteCode: invite.code,
        date: startOfUtcDay(joinedAt),
        joins: 1,
        activated: firstMessageAt || firstVoiceAt ? 1 : 0,
        retainedD7: lastActiveAt && lastActiveAt >= addUtcDays(joinedAt, 7) ? 1 : 0,
      },
      update: {
        joins: { increment: 1 },
        activated: { increment: firstMessageAt || firstVoiceAt ? 1 : 0 },
        retainedD7: { increment: lastActiveAt && lastActiveAt >= addUtcDays(joinedAt, 7) ? 1 : 0 },
      },
    });
  }

  for (let dayOffset = 0; dayOffset < 30; dayOffset += 1) {
    const date = addUtcDays(today, -dayOffset);
    const messageCount = 70 + Math.floor(Math.random() * 90) + (dayOffset < 7 ? 40 : 0);
    for (let i = 0; i < messageCount; i += 1) {
      const userId = `demo-user-${Math.floor(Math.random() * 120)}`;
      const channel = channels[Math.floor(Math.random() * 3)];
      await prisma.messageEvent.upsert({
        where: { id: `demo-message-${dayOffset}-${i}` },
        create: {
          id: `demo-message-${dayOffset}-${i}`,
          guildId,
          channelId: channel.id,
          userId,
          createdAt: new Date(date.getTime() + i * 60_000),
          lengthBucket: [20, 80, 200][Math.floor(Math.random() * 3)],
        },
        update: {},
      });
      await prisma.memberDailyMetric.upsert({
        where: { guildId_userId_date: { guildId, userId, date } },
        create: { guildId, userId, date, messages: 1 },
        update: { messages: { increment: 1 }, active: true },
      });
      await prisma.channelDailyMetric.upsert({
        where: { guildId_channelId_date: { guildId, channelId: channel.id, date } },
        create: { guildId, channelId: channel.id, date, messages: 1 },
        update: { messages: { increment: 1 } },
      });
    }
  }

  for (let i = 0; i < 55; i += 1) {
    const startedAt = addUtcDays(today, -Math.floor(Math.random() * 20));
    const durationSeconds = 900 + Math.floor(Math.random() * 7200);
    const userId = `demo-user-${Math.floor(Math.random() * 120)}`;
    await prisma.voiceSession.create({
      data: {
        guildId,
        userId,
        channelId: "demo-voice",
        startedAt,
        endedAt: new Date(startedAt.getTime() + durationSeconds * 1000),
        durationSeconds,
      },
    });
  }

  const auditActions = ["MemberKick", "MemberBanAdd", "MemberRoleUpdate", "MessageDelete", "ChannelUpdate"];
  for (let i = 0; i < 34; i += 1) {
    const actionType = auditActions[i % auditActions.length];
    const createdAt = addUtcDays(today, -Math.floor(i / 2));
    await prisma.auditLogEvent.upsert({
      where: { id: `demo-audit-${i}` },
      create: {
        id: `demo-audit-${i}`,
        guildId,
        actionType,
        executorId: `demo-mod-${i % 4}`,
        targetId: `demo-user-${i % 25}`,
        reasonPresent: i % 3 !== 0,
        createdAt,
      },
      update: {
        actionType,
        executorId: `demo-mod-${i % 4}`,
        targetId: `demo-user-${i % 25}`,
        reasonPresent: i % 3 !== 0,
        createdAt,
      },
    });
  }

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
