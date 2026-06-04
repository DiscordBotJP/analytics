import "dotenv/config";
import {
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type Invite,
  type Message,
  PermissionFlagsBits,
  type Role,
  type VoiceState,
} from "discord.js";
import { Prisma, type DataExportJob, type GuildCustomMonitor, type InviteCampaign, type OperationalAnnotation, type SavedDashboardView } from "@prisma/client";
import { sendGuildAnomalyAlerts } from "@/lib/alerts";
import { getGuildAnalytics } from "@/lib/analytics";
import { analyticsFilterQuery, hasAnalyticsFilters, normalizeAnalyticsFilters } from "@/lib/analytics-filters";
import {
  ANNOTATION_CATEGORIES,
  annotationDateLabel,
  annotationResultText,
  createGuildAnnotation,
  isAnnotationCategory,
  listGuildAnnotations,
  type AnnotationCategory,
} from "@/lib/annotations";
import { listGuildApiUsageLogs, summarizeApiUsageLog, type ApiUsageLogWithToken } from "@/lib/api-usage";
import { backfillGuildAuditLogs } from "@/lib/audit-backfill";
import { getInviteCampaignDrilldown, type InviteCampaignDrilldown } from "@/lib/campaign-drilldowns";
import { getRetentionCohortDrilldown, type RetentionCohortDrilldown } from "@/lib/cohort-drilldowns";
import {
  configureGuildCounter,
  COUNTER_METRICS,
  disableGuildCounter,
  isCounterMetric,
} from "@/lib/counters";
import { updateGuildCounters } from "@/lib/counter-updates";
import { briefResultText, sendGuildOperatingBrief } from "@/lib/brief-delivery";
import {
  createGuildCustomMonitor,
  CUSTOM_MONITOR_METRICS,
  CUSTOM_MONITOR_OPERATORS,
  customMonitorAlertResultText,
  customMonitorResultText,
  disableGuildCustomMonitor,
  evaluateGuildCustomMonitors,
  formatCustomMonitorValue,
  isCustomMonitorMetric,
  isCustomMonitorOperator,
  listGuildCustomMonitors,
  sendGuildCustomMonitorAlerts,
  type CustomMonitorEvaluation,
} from "@/lib/custom-monitors";
import { dailyRollupResultText, rebuildGuildDailyRollups } from "@/lib/daily-rollups";
import { sendGuildDigest } from "@/lib/digest";
import { digestFrequencyLabel, nextDigestDueAt, normalizeDigestFrequency, isDigestFrequency } from "@/lib/digest-config";
import { getBotPermissionLabel, getMissingBotPermissions } from "@/lib/discord";
import { getChannelDrilldown, getMemberDrilldown } from "@/lib/drilldowns";
import { getGuildEventExplorer, type EventExplorerEvent, type EventExplorerKind, type EventExplorerReport } from "@/lib/event-explorer";
import {
  assignGuildInviteCampaignByReference,
  createGuildInviteCampaign,
  inviteCampaignResultText,
  listGuildInviteCampaignPerformance,
  resolveGuildInviteCampaign,
  type InviteCampaignPerformance,
} from "@/lib/invite-campaigns";
import { listGuildDataExportJobs, summarizeDataExportJob } from "@/lib/export-history";
import {
  formatImpactDelta,
  formatImpactValue,
  getAnnotationImpactReview,
  getRecentAnnotationImpactReviews,
  type AnnotationImpactReview,
  type ImpactMetric,
} from "@/lib/impact-reviews";
import {
  formatForecastChange,
  formatForecastValue,
  getGuildForecastReport,
  type ForecastPoint,
  type ForecastReport,
} from "@/lib/forecasts";
import { insightSeverityColor, materializeGuildInsights } from "@/lib/insight-engine";
import {
  configureGuildKpiTarget,
  disableGuildKpiTarget,
  evaluateKpiTargets,
  formatKpiTargetValue,
  isKpiTargetMetric,
  KPI_TARGET_METRICS,
} from "@/lib/kpi-targets";
import type { KpiTargetResult } from "@/lib/kpi-targets";
import { sendGuildKpiTargetAlerts } from "@/lib/kpi-target-alerts";
import { getGuildMediaKit, type CommunityMediaKit, type MediaKitHighlight, type MediaKitMetric } from "@/lib/media-kit";
import { getGuildOperatingBrief, type OperatingBrief, type OperatingBriefItem } from "@/lib/operating-briefs";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import {
  generateGuildPlaybooks,
  PLAYBOOK_CATEGORY_LABELS,
  playbookPriorityColor,
  playbookPriorityLabel,
  type GrowthPlaybook,
} from "@/lib/playbooks";
import { getPrisma } from "@/lib/prisma";
import { getGuildRetentionRisks, type RetentionRiskReport } from "@/lib/retention-risks";
import {
  createGuildReportSnapshot,
  listGuildReportSnapshots,
  snapshotResultText,
  type ReportSnapshotWithSummary,
} from "@/lib/report-snapshots";
import {
  formatSegmentComparisonDelta,
  formatSegmentComparisonValue,
  getGuildSegmentComparison,
  type GuildSegmentComparison,
  type SegmentComparisonMetric,
} from "@/lib/segment-comparisons";
import {
  createGuildSavedView,
  isSavedViewSection,
  listGuildSavedViews,
  savedViewFilterSummary,
  savedViewHref,
  savedViewResultText,
  SAVED_VIEW_SECTIONS,
  type SavedViewSection,
} from "@/lib/saved-views";
import { getGuildSetupReadiness, SETUP_STATUS_LABELS, type GuildSetupReadiness } from "@/lib/setup-readiness";
import { absoluteUrl, compactNumber, formatHours, percent, startOfUtcDay } from "@/lib/utils";

const prisma = getPrisma();

const intents = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  GatewayIntentBits.GuildVoiceStates,
  GatewayIntentBits.GuildModeration,
  GatewayIntentBits.GuildInvites,
];

const inviteCache = new Map<string, Map<string, number>>();

type InviteSyncResult = {
  status: "ok" | "failed";
  syncedAt?: Date;
  error?: string;
};

if (process.env.DISCORD_ENABLE_GUILD_MEMBERS === "true") {
  intents.push(GatewayIntentBits.GuildMembers);
}

if (process.env.DISCORD_ENABLE_MESSAGE_CONTENT === "true") {
  intents.push(GatewayIntentBits.MessageContent);
}

const client = new Client({ intents });

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[analytics-bot] logged in as ${readyClient.user.tag}`);
  for (const guild of readyClient.guilds.cache.values()) {
    await syncGuild(guild, "ready");
  }
});

client.on(Events.GuildCreate, async (guild) => {
  await syncGuild(guild, "guild_create");
});

client.on(Events.GuildDelete, async (guild) => {
  await prisma.discordGuild.updateMany({
    where: { id: guild.id },
    data: { botLeftAt: new Date() },
  });
  await prisma.guildInstallEvent.create({
    data: { guildId: guild.id, eventType: "guild_delete" },
  }).catch(() => undefined);
});

client.on(Events.ChannelCreate, async (channel) => {
  if ("guild" in channel && channel.guild) {
    await upsertChannel(channel.guild.id, channel as GuildBasedChannel);
  }
});

client.on(Events.ChannelUpdate, async (_oldChannel, newChannel) => {
  if ("guild" in newChannel && newChannel.guild) {
    await upsertChannel(newChannel.guild.id, newChannel as GuildBasedChannel);
  }
});

client.on(Events.InviteCreate, async (invite) => {
  if (!invite.guild) return;
  await upsertInvite(invite.guild.id, invite);
  const guildCache = inviteCache.get(invite.guild.id) ?? new Map<string, number>();
  guildCache.set(invite.code, invite.uses ?? 0);
  inviteCache.set(invite.guild.id, guildCache);
});

client.on(Events.InviteDelete, async (invite) => {
  if (!invite.guild) return;
  await prisma.guildInvite.updateMany({
    where: { guildId: invite.guild.id, code: invite.code },
    data: { deletedAt: new Date(), lastSeenAt: new Date() },
  });
  inviteCache.get(invite.guild.id)?.delete(invite.code);
});

client.on(Events.GuildMemberAdd, async (member) => {
  await syncMember(member, { joinedAt: member.joinedAt ?? new Date() });
  await attributeMemberInvite(member);
  await prisma.discordGuild.updateMany({
    where: { id: member.guild.id },
    data: { memberCountEstimate: member.guild.memberCount },
  });
});

client.on(Events.GuildMemberUpdate, async (_oldMember, newMember) => {
  await syncMember(newMember);
});

client.on(Events.GuildMemberRemove, async (member) => {
  await prisma.guildMember.updateMany({
    where: { guildId: member.guild.id, userId: member.id },
    data: { leftAt: new Date() },
  });
  await prisma.discordGuild.updateMany({
    where: { id: member.guild.id },
    data: { memberCountEstimate: member.guild.memberCount },
  });
});

client.on(Events.MessageCreate, async (message) => {
  await recordMessage(message);
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  await recordVoiceState(oldState, newState);
});

client.on(Events.GuildAuditLogEntryCreate, async (entry, guild) => {
  if (!guild) return;
  const createdAt = entry.createdAt ?? new Date();
  const created = await prisma.auditLogEvent
    .create({
      data: {
        id: entry.id,
        guildId: guild.id,
        actionType: String(entry.action),
        executorId: entry.executorId,
        targetId: entry.targetId ? String(entry.targetId) : null,
        reasonPresent: Boolean(entry.reason),
        createdAt,
      },
    })
    .then(() => true)
    .catch((error) => {
      if (!isUniqueError(error)) console.error("[analytics-bot] audit log failed", error);
      return false;
    });

  if (created && entry.executorId) {
    await prisma.memberDailyMetric.upsert({
      where: {
        guildId_userId_date: {
          guildId: guild.id,
          userId: entry.executorId,
          date: startOfUtcDay(createdAt),
        },
      },
      create: {
        guildId: guild.id,
        userId: entry.executorId,
        date: startOfUtcDay(createdAt),
        moderationEvents: 1,
      },
      update: {
        moderationEvents: { increment: 1 },
        active: true,
      },
    });
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || !interaction.inGuild()) return;

  if (interaction.commandName === "analytics") {
    await replyAnalytics(interaction);
  }

  if (interaction.commandName === "health") {
    await replyHealth(interaction);
  }

  if (interaction.commandName === "insights") {
    await replyInsights(interaction);
  }

  if (interaction.commandName === "playbooks") {
    await replyPlaybooks(interaction);
  }

  if (interaction.commandName === "forecast") {
    await replyForecast(interaction);
  }

  if (interaction.commandName === "brief") {
    await replyBrief(interaction);
  }

  if (interaction.commandName === "media-kit") {
    await replyMediaKit(interaction);
  }

  if (interaction.commandName === "risks") {
    await replyRisks(interaction);
  }

  if (interaction.commandName === "events") {
    await replyEvents(interaction);
  }

  if (interaction.commandName === "roles") {
    await replyRoles(interaction);
  }

  if (interaction.commandName === "segment") {
    await replySegmentComparison(interaction);
  }

  if (interaction.commandName === "moderation") {
    await replyModeration(interaction);
  }

  if (interaction.commandName === "channel") {
    await replyChannelDrilldown(interaction);
  }

  if (interaction.commandName === "member") {
    await replyMemberDrilldown(interaction);
  }

  if (interaction.commandName === "cohort") {
    await replyCohortDrilldown(interaction);
  }

  if (interaction.commandName === "campaign") {
    await replyCampaign(interaction);
  }

  if (interaction.commandName === "annotation") {
    await replyAnnotation(interaction);
  }

  if (interaction.commandName === "digest") {
    await replyDigest(interaction);
  }

  if (interaction.commandName === "counters") {
    await replyCounters(interaction);
  }

  if (interaction.commandName === "targets") {
    await replyTargets(interaction);
  }

  if (interaction.commandName === "monitor") {
    await replyMonitor(interaction);
  }

  if (interaction.commandName === "snapshot") {
    await replySnapshot(interaction);
  }

  if (interaction.commandName === "view") {
    await replyView(interaction);
  }

  if (interaction.commandName === "exports") {
    await replyExports(interaction);
  }

  if (interaction.commandName === "alerts") {
    await replyAlerts(interaction);
  }

  if (interaction.commandName === "backfill") {
    await replyBackfill(interaction);
  }

  if (interaction.commandName === "setup") {
    await replySetup(interaction);
  }

  if (interaction.commandName === "access") {
    await replyAccess(interaction);
  }
});

client.on(Events.Error, (error) => {
  console.error("[analytics-bot] discord client error", error);
});

async function syncGuild(guild: Guild, eventType: string) {
  await upsertGuildCore(guild);

  await prisma.guildInstallEvent.create({
    data: { guildId: guild.id, eventType },
  }).catch(() => undefined);

  for (const channel of guild.channels.cache.values()) {
    await upsertChannel(guild.id, channel);
  }

  for (const role of guild.roles.cache.values()) {
    await upsertRole(guild.id, role);
  }

  const inviteSync = await syncInvites(guild);
  await upsertIntegrationHealth(guild, inviteSync);
}

async function upsertGuildCore(guild: Guild) {
  await prisma.discordGuild.upsert({
    where: { id: guild.id },
    create: {
      id: guild.id,
      name: guild.name,
      icon: guild.icon,
      ownerDiscordId: guild.ownerId,
      memberCountEstimate: guild.memberCount,
      preferredLocale: guild.preferredLocale,
      featuresJson: JSON.stringify(guild.features),
      botJoinedAt: new Date(),
      lastSyncedAt: new Date(),
      config: { create: {} },
      subscription: { create: {} },
    },
    update: {
      name: guild.name,
      icon: guild.icon,
      ownerDiscordId: guild.ownerId,
      memberCountEstimate: guild.memberCount,
      preferredLocale: guild.preferredLocale,
      featuresJson: JSON.stringify(guild.features),
      botJoinedAt: new Date(),
      botLeftAt: null,
      lastSyncedAt: new Date(),
    },
  });
}

async function upsertChannel(guildId: string, channel: GuildBasedChannel) {
  const channelName = "name" in channel && channel.name ? channel.name : channel.id;
  await prisma.guildChannel.upsert({
    where: { id: channel.id },
    create: {
      id: channel.id,
      guildId,
      name: channelName,
      type: ChannelType[channel.type] ?? String(channel.type),
      parentId: "parentId" in channel ? channel.parentId : null,
      position: "position" in channel ? channel.position : null,
      lastSeenAt: new Date(),
    },
    update: {
      name: channelName,
      type: ChannelType[channel.type] ?? String(channel.type),
      parentId: "parentId" in channel ? channel.parentId : null,
      position: "position" in channel ? channel.position : null,
      lastSeenAt: new Date(),
    },
  });
}

async function syncMember(member: GuildMember, extra: { joinedAt?: Date | null } = {}) {
  const record = await prisma.guildMember.upsert({
    where: { guildId_userId: { guildId: member.guild.id, userId: member.id } },
    create: {
      guildId: member.guild.id,
      userId: member.id,
      username: member.user.username,
      displayName: member.displayName,
      bot: member.user.bot,
      joinedAt: extra.joinedAt ?? member.joinedAt,
    },
    update: {
      username: member.user.username,
      displayName: member.displayName,
      bot: member.user.bot,
      joinedAt: extra.joinedAt ?? member.joinedAt,
      leftAt: null,
    },
  });
  await syncMemberRoles(member, record.id);
  return record;
}

async function upsertRole(guildId: string, role: Role) {
  if (role.id === guildId) return;

  await prisma.guildRole.upsert({
    where: { id: role.id },
    create: {
      id: role.id,
      guildId,
      name: role.name,
      color: role.color,
      position: role.position,
      managed: role.managed,
      mentionable: role.mentionable,
      permissions: role.permissions.bitfield.toString(),
      lastSeenAt: new Date(),
    },
    update: {
      name: role.name,
      color: role.color,
      position: role.position,
      managed: role.managed,
      mentionable: role.mentionable,
      permissions: role.permissions.bitfield.toString(),
      lastSeenAt: new Date(),
    },
  });
}

async function syncMemberRoles(member: GuildMember, memberId: string) {
  const roles = [...member.roles.cache.values()].filter((role) => role.id !== member.guild.id);
  const roleIds = roles.map((role) => role.id);
  const now = new Date();

  for (const role of roles) {
    await upsertRole(member.guild.id, role);
    await prisma.guildMemberRole.upsert({
      where: {
        guildId_memberId_roleId: {
          guildId: member.guild.id,
          memberId,
          roleId: role.id,
        },
      },
      create: {
        guildId: member.guild.id,
        memberId,
        roleId: role.id,
        assignedAt: now,
        lastSeenAt: now,
      },
      update: { lastSeenAt: now },
    });
  }

  await prisma.guildMemberRole.deleteMany({
    where: {
      guildId: member.guild.id,
      memberId,
      ...(roleIds.length > 0 ? { roleId: { notIn: roleIds } } : {}),
    },
  });
}

async function syncInvites(guild: Guild): Promise<InviteSyncResult> {
  const syncedAt = new Date();
  try {
    const invites = await guild.invites.fetch();
    const nextCache = new Map<string, number>();

    for (const invite of invites.values()) {
      await upsertInvite(guild.id, invite);
      nextCache.set(invite.code, invite.uses ?? 0);
    }

    inviteCache.set(guild.id, nextCache);
    return { status: "ok", syncedAt };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    await prisma.guildInstallEvent.create({
      data: {
        guildId: guild.id,
        eventType: "invite_sync_failed",
        metadataJson: JSON.stringify({
          reason,
        }),
      },
    }).catch(() => undefined);
    return { status: "failed", error: reason };
  }
}

async function upsertIntegrationHealth(guild: Guild, inviteSync: InviteSyncResult) {
  let botPermissions = "0";
  let botUserId = client.user?.id ?? null;

  try {
    const me = await guild.members.fetchMe();
    botUserId = me.id;
    botPermissions = me.permissions.bitfield.toString();
  } catch (error) {
    await prisma.guildInstallEvent.create({
      data: {
        guildId: guild.id,
        eventType: "bot_permission_check_failed",
        metadataJson: JSON.stringify({
          reason: error instanceof Error ? error.message : "unknown",
        }),
      },
    }).catch(() => undefined);
  }

  const missingPermissions = getMissingBotPermissions(botPermissions);
  const auditLogStatus = missingPermissions.includes("VIEW_AUDIT_LOG") ? "missing_permission" : "ready";

  await prisma.guildIntegrationHealth.upsert({
    where: { guildId: guild.id },
    create: {
      guildId: guild.id,
      botUserId,
      botPermissions,
      missingPermissionsJson: JSON.stringify(missingPermissions),
      guildMembersIntentEnabled: process.env.DISCORD_ENABLE_GUILD_MEMBERS === "true",
      messageContentIntentEnabled: process.env.DISCORD_ENABLE_MESSAGE_CONTENT === "true",
      inviteSyncStatus: inviteSync.status,
      auditLogStatus,
      lastInviteSyncAt: inviteSync.syncedAt ?? null,
      lastInviteSyncError: inviteSync.error ?? null,
      lastCheckedAt: new Date(),
    },
    update: {
      botUserId,
      botPermissions,
      missingPermissionsJson: JSON.stringify(missingPermissions),
      guildMembersIntentEnabled: process.env.DISCORD_ENABLE_GUILD_MEMBERS === "true",
      messageContentIntentEnabled: process.env.DISCORD_ENABLE_MESSAGE_CONTENT === "true",
      inviteSyncStatus: inviteSync.status,
      auditLogStatus,
      lastInviteSyncAt: inviteSync.syncedAt,
      lastInviteSyncError: inviteSync.error ?? null,
      lastCheckedAt: new Date(),
    },
  });
}

async function upsertInvite(guildId: string, invite: Invite) {
  await prisma.guildInvite.upsert({
    where: { guildId_code: { guildId, code: invite.code } },
    create: {
      guildId,
      code: invite.code,
      channelId: invite.channel?.id ?? null,
      inviterId: invite.inviter?.id ?? null,
      uses: invite.uses ?? 0,
      maxUses: invite.maxUses ?? null,
      temporary: invite.temporary ?? false,
      expiresAt: invite.expiresAt ?? null,
      createdAt: invite.createdAt ?? null,
      lastSeenAt: new Date(),
      deletedAt: null,
    },
    update: {
      channelId: invite.channel?.id ?? null,
      inviterId: invite.inviter?.id ?? null,
      uses: invite.uses ?? 0,
      maxUses: invite.maxUses ?? null,
      temporary: invite.temporary ?? false,
      expiresAt: invite.expiresAt ?? null,
      createdAt: invite.createdAt ?? null,
      lastSeenAt: new Date(),
      deletedAt: null,
    },
  });
}

async function attributeMemberInvite(member: GuildMember) {
  const before = inviteCache.get(member.guild.id) ?? new Map<string, number>();

  try {
    const invites = await member.guild.invites.fetch();
    let usedInvite: Invite | null = null;
    let biggestDelta = 0;
    const nextCache = new Map<string, number>();

    for (const invite of invites.values()) {
      const previousUses = before.get(invite.code) ?? 0;
      const currentUses = invite.uses ?? 0;
      const delta = currentUses - previousUses;
      nextCache.set(invite.code, currentUses);
      await upsertInvite(member.guild.id, invite);

      if (delta > biggestDelta) {
        biggestDelta = delta;
        usedInvite = invite;
      }
    }

    inviteCache.set(member.guild.id, nextCache);

    if (!usedInvite || biggestDelta <= 0) return;

    const joinedAt = member.joinedAt ?? new Date();
    const day = startOfUtcDay(joinedAt);

    await Promise.all([
      prisma.guildMember.updateMany({
        where: { guildId: member.guild.id, userId: member.id },
        data: {
          inviteCode: usedInvite.code,
          inviterId: usedInvite.inviter?.id ?? null,
        },
      }),
      prisma.inviteDailyMetric.upsert({
        where: {
          guildId_inviteCode_date: {
            guildId: member.guild.id,
            inviteCode: usedInvite.code,
            date: day,
          },
        },
        create: {
          guildId: member.guild.id,
          inviteCode: usedInvite.code,
          date: day,
          joins: 1,
        },
        update: { joins: { increment: 1 } },
      }),
    ]);
  } catch (error) {
    await prisma.guildInstallEvent.create({
      data: {
        guildId: member.guild.id,
        eventType: "invite_attribution_failed",
        metadataJson: JSON.stringify({
          userId: member.id,
          reason: error instanceof Error ? error.message : "unknown",
        }),
      },
    }).catch(() => undefined);
  }
}

async function recordMessage(message: Message) {
  if (!message.inGuild()) return;

  await upsertGuildCore(message.guild);

  if (message.channel && "guild" in message.channel) {
    await upsertChannel(message.guildId, message.channel as GuildBasedChannel);
  }

  if (message.member) {
    await syncMember(message.member);
  } else {
    await prisma.guildMember.upsert({
      where: { guildId_userId: { guildId: message.guildId, userId: message.author.id } },
      create: {
        guildId: message.guildId,
        userId: message.author.id,
        username: message.author.username,
        bot: message.author.bot,
      },
      update: {
        username: message.author.username,
        bot: message.author.bot,
      },
    });
  }

  const contentSeen = Boolean(message.content);

  try {
    await prisma.messageEvent.create({
      data: {
        id: message.id,
        guildId: message.guildId,
        channelId: message.channelId,
        userId: message.author.id,
        createdAt: message.createdAt,
        isBot: message.author.bot,
        messageType: String(message.type),
        contentSeen,
        lengthBucket: contentSeen ? bucketMessageLength(message.content.length) : null,
        hasAttachments: contentSeen ? message.attachments.size > 0 : false,
        mentionsCount: contentSeen ? message.mentions.users.size + message.mentions.roles.size : 0,
      },
    });
  } catch (error) {
    if (isUniqueError(error)) return;
    console.error("[analytics-bot] message event failed", error);
    return;
  }

  const day = startOfUtcDay(message.createdAt);
  await Promise.all([
    prisma.guildMember.updateMany({
      where: {
        guildId: message.guildId,
        userId: message.author.id,
        firstMessageAt: null,
      },
      data: { firstMessageAt: message.createdAt },
    }),
    prisma.guildMember.updateMany({
      where: { guildId: message.guildId, userId: message.author.id },
      data: { lastActiveAt: message.createdAt },
    }),
    prisma.memberDailyMetric.upsert({
      where: {
        guildId_userId_date: {
          guildId: message.guildId,
          userId: message.author.id,
          date: day,
        },
      },
      create: {
        guildId: message.guildId,
        userId: message.author.id,
        date: day,
        messages: 1,
      },
      update: {
        messages: { increment: 1 },
        active: true,
      },
    }),
    prisma.channelDailyMetric.upsert({
      where: {
        guildId_channelId_date: {
          guildId: message.guildId,
          channelId: message.channelId,
          date: day,
        },
      },
      create: {
        guildId: message.guildId,
        channelId: message.channelId,
        date: day,
        messages: 1,
      },
      update: {
        messages: { increment: 1 },
      },
    }),
  ]);
}

async function recordVoiceState(oldState: VoiceState, newState: VoiceState) {
  const guildId = newState.guild.id;
  const userId = newState.id;
  const oldChannelId = oldState.channelId;
  const newChannelId = newState.channelId;

  if (oldChannelId === newChannelId) {
    await prisma.activeVoiceSession.updateMany({
      where: { guildId, userId },
      data: {
        selfMuted: newState.selfMute ?? false,
        selfDeafened: newState.selfDeaf ?? false,
      },
    });
    return;
  }

  if (oldChannelId) {
    await finishVoiceSession(guildId, userId, "left_or_moved");
  }

  if (newChannelId) {
    if (newState.channel) await upsertChannel(guildId, newState.channel);
    if (newState.member) await syncMember(newState.member);
    const startedAt = new Date();

    await prisma.activeVoiceSession.upsert({
      where: { guildId_userId: { guildId, userId } },
      create: {
        guildId,
        userId,
        channelId: newChannelId,
        startedAt,
        selfMuted: newState.selfMute ?? false,
        selfDeafened: newState.selfDeaf ?? false,
      },
      update: {
        channelId: newChannelId,
        startedAt,
        selfMuted: newState.selfMute ?? false,
        selfDeafened: newState.selfDeaf ?? false,
      },
    });

    await prisma.guildMember.updateMany({
      where: { guildId, userId, firstVoiceAt: null },
      data: { firstVoiceAt: startedAt },
    });
  }
}

async function finishVoiceSession(guildId: string, userId: string, reason: string) {
  const active = await prisma.activeVoiceSession.findUnique({
    where: { guildId_userId: { guildId, userId } },
  });
  if (!active) return;

  const endedAt = new Date();
  const durationSeconds = Math.max(0, Math.round((endedAt.getTime() - active.startedAt.getTime()) / 1000));
  const day = startOfUtcDay(active.startedAt);

  await prisma.voiceSession.create({
    data: {
      guildId,
      userId,
      channelId: active.channelId,
      startedAt: active.startedAt,
      endedAt,
      durationSeconds,
      endedReason: reason,
      selfMuted: active.selfMuted,
      selfDeafened: active.selfDeafened,
    },
  });

  await Promise.all([
    prisma.activeVoiceSession.delete({ where: { id: active.id } }),
    prisma.guildMember.updateMany({
      where: { guildId, userId },
      data: { lastActiveAt: endedAt },
    }),
    prisma.memberDailyMetric.upsert({
      where: { guildId_userId_date: { guildId, userId, date: day } },
      create: { guildId, userId, date: day, voiceSeconds: durationSeconds },
      update: { voiceSeconds: { increment: durationSeconds }, active: true },
    }),
    prisma.channelDailyMetric.upsert({
      where: { guildId_channelId_date: { guildId, channelId: active.channelId, date: day } },
      create: {
        guildId,
        channelId: active.channelId,
        date: day,
        voiceSeconds: durationSeconds,
      },
      update: { voiceSeconds: { increment: durationSeconds } },
    }),
  ]);
}

async function replyAnalytics(interaction: ChatInputCommandInteraction) {
  await interaction.reply({
    ephemeral: true,
    content: `分析ダッシュボード: ${absoluteUrl(`/guild/${interaction.guildId}`)}`,
  });
}

async function replyHealth(interaction: ChatInputCommandInteraction) {
  await interaction.deferReply({ ephemeral: true });
  const [analytics, integrationHealth] = await Promise.all([
    getGuildAnalytics(interaction.guildId!, 30),
    prisma.guildIntegrationHealth.findUnique({ where: { guildId: interaction.guildId! } }),
  ]);

  if (!analytics) {
    await interaction.editReply("まだ分析データがありません。数分後にもう一度確認してください。");
    return;
  }

  const fields = [
    { name: "Messages", value: analytics.totals.messages.toLocaleString("ja-JP"), inline: true },
    { name: "Active members", value: analytics.totals.activeMembers.toLocaleString("ja-JP"), inline: true },
    { name: "D7 retention", value: `${analytics.totals.d7Retention}%`, inline: true },
  ];

  if (analytics.planLimits.weeklyComparison) {
    fields.push({ name: "Weekly change", value: weeklyComparisonSummary(analytics.weeklyComparison), inline: false });
  }

  fields.push({ name: "Collection health", value: collectionHealthSummary(integrationHealth), inline: false });

  const embed = new EmbedBuilder()
    .setTitle(`${analytics.guild.name} health`)
    .setDescription(`Community Health Score: ${analytics.healthScore}/100`)
    .addFields(...fields)
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .setColor(0x2dd4bf);

  await interaction.editReply({ embeds: [embed] });
}

async function replySetup(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  await syncGuild(interaction.guild!, "setup_command");
  const [integrationHealth, readiness] = await Promise.all([
    prisma.guildIntegrationHealth.findUnique({
      where: { guildId: interaction.guildId! },
    }),
    getGuildSetupReadiness(interaction.guildId!),
  ]);

  await interaction.editReply(
    [
      `設定を同期しました: ${absoluteUrl(`/guild/${interaction.guildId}`)}`,
      "",
      collectionHealthSummary(integrationHealth),
      "",
      setupReadinessSummary(readiness),
    ].join("\n"),
  );
}

async function replyAccess(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  await syncGuild(interaction.guild!, "access_command");
  const subcommand = interaction.options.getSubcommand();
  const config = await prisma.guildConfig.upsert({
    where: { guildId: interaction.guildId! },
    create: { guildId: interaction.guildId! },
    update: {},
  });
  const allowedRoleIds = new Set(parseStringArray(config.allowedRoleIdsJson));

  if (subcommand === "add-role") {
    const role = interaction.options.getRole("role", true);
    allowedRoleIds.add(role.id);
    await updateAllowedRoles(interaction.guildId!, allowedRoleIds);
    await interaction.editReply(`ダッシュボード共有ロールに ${role.name} を追加しました。`);
    return;
  }

  if (subcommand === "remove-role") {
    const role = interaction.options.getRole("role", true);
    allowedRoleIds.delete(role.id);
    await updateAllowedRoles(interaction.guildId!, allowedRoleIds);
    await interaction.editReply(`ダッシュボード共有ロールから ${role.name} を削除しました。`);
    return;
  }

  const roles = [...allowedRoleIds]
    .map((roleId) => interaction.guild?.roles.cache.get(roleId)?.name ?? roleId)
    .sort((left, right) => left.localeCompare(right, "ja"));
  await interaction.editReply(
    roles.length > 0
      ? [`共有ロール (${roles.length})`, ...roles.map((role) => `- ${role}`)].join("\n")
      : "共有ロールはまだ設定されていません。",
  );
}

async function replyInsights(interaction: ChatInputCommandInteraction) {
  await interaction.deferReply({ ephemeral: true });
  await materializeGuildInsights(interaction.guildId!);

  const insights = await prisma.insight.findMany({
    where: { guildId: interaction.guildId!, dismissedAt: null },
    orderBy: { createdAt: "desc" },
    take: 3,
  });

  if (insights.length === 0) {
    await interaction.editReply("保存済みインサイトはまだありません。もう少しデータが貯まると表示されます。");
    return;
  }

  const topInsight = insights[0];
  const embed = new EmbedBuilder()
    .setTitle(`${interaction.guild?.name ?? "Guild"} insights`)
    .setDescription(topInsight.body)
    .setColor(insightSeverityColor(topInsight.severity))
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .addFields(
      { name: "Top insight", value: topInsight.title, inline: false },
      ...insights.slice(1).map((insight) => ({
        name: `${insight.severity} · ${insight.type}`,
        value: insight.title,
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyPlaybooks(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const analytics = await getGuildAnalytics(interaction.guildId!, 30);

  if (!analytics) {
    await interaction.editReply("まだ分析データがありません。数分後にもう一度確認してください。");
    return;
  }

  if (!analytics.planLimits.playbooks) {
    await interaction.editReply("Growth playbooks は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const playbooks = generateGuildPlaybooks(analytics);
  if (playbooks.length === 0) {
    await interaction.editReply("Playbook を生成するには、もう少し活動・招待・維持率・モデレーションのデータが必要です。");
    return;
  }

  await interaction.editReply({ embeds: [playbookEmbed(playbooks[0], interaction.guildId!, playbooks.slice(1))] });
}

async function replyForecast(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const days = interaction.options.getInteger("days", false) ?? 30;
  const report = await getGuildForecastReport(interaction.guildId!, days);

  if (!report) {
    await interaction.editReply("まだ分析データがありません。数分後にもう一度確認してください。");
    return;
  }

  if (!report.allowed) {
    await interaction.editReply("Forecasts は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  if (report.points.length === 0) {
    await interaction.editReply("Forecasts には14日以上の活動履歴が必要です。");
    return;
  }

  await interaction.editReply({ embeds: [forecastEmbed(report)] });
}

async function replyBrief(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const days = interaction.options.getInteger("days", false) ?? 30;
  const deliver = interaction.options.getBoolean("deliver", false) ?? false;

  if (deliver) {
    await syncGuild(interaction.guild!, "brief_send_now");
    const result = await sendGuildOperatingBrief(interaction.guildId!, { force: true, requestedDays: days });

    if (result.status === "sent") {
      await interaction.editReply(`Weekly operating brief を <#${result.channelId}> に送信しました。Score ${result.score}/100 · risks ${result.risks} · actions ${result.actions}`);
      return;
    }

    await interaction.editReply(`Weekly operating brief を送信できませんでした: ${briefResultText(result.reason)}`);
    return;
  }

  const brief = await getGuildOperatingBrief(interaction.guildId!, days);

  if (!brief) {
    await interaction.editReply("まだ分析データがありません。数分後にもう一度確認してください。");
    return;
  }

  if (!brief.allowed) {
    await interaction.editReply("Weekly operating briefs は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  await interaction.editReply({ embeds: [operatingBriefEmbed(brief)] });
}

async function replyMediaKit(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const days = interaction.options.getInteger("days", false) ?? 30;
  const mediaKit = await getGuildMediaKit(interaction.guildId!, days);

  if (!mediaKit) {
    await interaction.editReply("まだ分析データがありません。数分後にもう一度確認してください。");
    return;
  }

  if (!mediaKit.allowed) {
    await interaction.editReply("Community Media Kit は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  await interaction.editReply({ embeds: [mediaKitEmbed(mediaKit, interaction.guildId!)] });
}

async function replyRisks(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const take = interaction.options.getInteger("take", false) ?? 8;
  const report = await getGuildRetentionRisks(interaction.guildId!, take);

  if (!report) {
    await interaction.editReply("まだサーバー情報を同期できていません。`/setup` 後にもう一度確認してください。");
    return;
  }

  if (!report.allowed) {
    await interaction.editReply("Retention risk reporting は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  if (report.totals.members === 0) {
    await interaction.editReply("Retention risks は Guild Members Intent が有効で、Bot がメンバーを同期すると表示されます。");
    return;
  }

  await interaction.editReply({ embeds: [retentionRiskEmbed(report)] });
}

async function replyEvents(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const kind = (interaction.options.getString("kind", false) ?? "all") as EventExplorerKind;
  const limit = interaction.options.getInteger("limit", false) ?? 8;
  const user = interaction.options.getUser("user", false);
  const channel = interaction.options.getChannel("channel", false);
  const q = interaction.options.getString("q", false);
  const report = await getGuildEventExplorer(interaction.guildId!, {
    kind,
    limit,
    userId: user?.id,
    channelId: channel?.id,
    q,
  });

  if (!report) {
    await interaction.editReply("まだサーバー情報を同期できていません。`/setup` 後にもう一度確認してください。");
    return;
  }

  if (!report.allowed) {
    await interaction.editReply("Event Explorer は Business プランで利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  await interaction.editReply({ embeds: [eventExplorerEmbed(report)] });
}

async function replyRoles(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const analytics = await getGuildAnalytics(interaction.guildId!, 30);

  if (!analytics) {
    await interaction.editReply("まだ分析データがありません。数分後にもう一度確認してください。");
    return;
  }

  if (!analytics.planLimits.roleSegments) {
    await interaction.editReply("ロール別分析は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  if (analytics.roles.length === 0) {
    await interaction.editReply("ロール別分析は Guild Members Intent が有効で、Bot がメンバーロールを同期すると表示されます。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`${analytics.guild.name} role segments`)
    .setDescription("現在のDiscordロール別に、直近30日の活動と維持率を表示します。")
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .setColor(0x38bdf8)
    .addFields(
      ...analytics.roles.slice(0, 5).map((role) => ({
        name: truncateEmbedText(role.name, 256),
        value: [
          `Members ${role.members.toLocaleString("ja-JP")} · Active ${role.activeMembers.toLocaleString("ja-JP")}`,
          `Messages ${role.messages.toLocaleString("ja-JP")} · Voice ${role.voiceHours}h`,
          `Activation ${role.activationRate}% · D7 ${role.d7Retention}%`,
        ].join("\n"),
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replySegmentComparison(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  await syncGuild(interaction.guild!, "segment_compare");

  const role = interaction.options.getRole("role", false);
  const channel = interaction.options.getChannel("channel", false);
  const inviteCode = interaction.options.getString("invite", false);
  const campaignReference = interaction.options.getString("campaign", false);
  const days = interaction.options.getInteger("days", false) ?? 30;
  const campaign = campaignReference
    ? await resolveGuildInviteCampaign(interaction.guildId!, campaignReference)
    : null;

  if (campaignReference && !campaign) {
    await interaction.editReply("指定した invite campaign が見つかりませんでした。`/campaign list` で名前を確認してください。");
    return;
  }

  const filters = normalizeAnalyticsFilters({
    roleId: role?.id,
    channelId: channel?.id,
    inviteCode: inviteCode ?? undefined,
    campaignId: campaign?.id,
  });
  if (!hasAnalyticsFilters(filters)) {
    await interaction.editReply("比較する role、channel、invite、campaign のいずれかを指定してください。");
    return;
  }

  const comparison = await getGuildSegmentComparison(interaction.guildId!, days, filters);
  if (!comparison) {
    await interaction.editReply("Segment comparison は Pro 以上で利用できます。対象セグメントの同期データがあるかも確認してください。");
    return;
  }

  await interaction.editReply({
    embeds: [
      segmentComparisonEmbed({
        comparison,
        guildId: interaction.guildId!,
        label: segmentComparisonLabel({ roleName: role?.name, channelName: channel?.name, inviteCode, campaignName: campaign?.name }),
      }),
    ],
  });
}

async function replyModeration(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const analytics = await getGuildAnalytics(interaction.guildId!, 30);

  if (!analytics) {
    await interaction.editReply("まだ分析データがありません。数分後にもう一度確認してください。");
    return;
  }

  if (!analytics.planLimits.moderationOps) {
    await interaction.editReply("モデレーション運用分析は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  if (analytics.moderation.actions.length === 0) {
    await interaction.editReply("監査ログ分析は View Audit Log 権限があり、モデレーションイベントを収集すると表示されます。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`${analytics.guild.name} moderation ops`)
    .setDescription(
      [
        `${analytics.totals.moderationActions.toLocaleString("ja-JP")} actions`,
        `Reason rate ${analytics.moderation.reasonRate}%`,
        `High risk ${analytics.moderation.highRiskActions.toLocaleString("ja-JP")}`,
      ].join(" · "),
    )
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .setColor(analytics.moderation.highRiskActions >= 10 && analytics.moderation.reasonRate < 50 ? 0xf59e0b : 0x2dd4bf)
    .addFields(
      ...analytics.moderation.actions.slice(0, 5).map((action) => ({
        name: truncateEmbedText(action.actionType, 256),
        value: [
          `${action.count.toLocaleString("ja-JP")} actions`,
          `Reasoned ${action.reasonRate}%`,
          `Latest ${new Date(action.latestAt).toLocaleDateString("ja-JP")}`,
        ].join(" · "),
        inline: false,
      })),
    );

  if (analytics.moderation.moderators.length > 0) {
    embed.addFields({
      name: "Moderator load",
      value: analytics.moderation.moderators
        .slice(0, 5)
        .map(
          (moderator) =>
            `${moderator.executorId}: ${moderator.actions.toLocaleString("ja-JP")} actions · reason ${moderator.reasonRate}%`,
        )
        .join("\n"),
      inline: false,
    });
  }

  await interaction.editReply({ embeds: [embed] });
}

async function replyChannelDrilldown(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const selectedChannel = interaction.options.getChannel("channel", true);
  await syncGuild(interaction.guild!, "channel_drilldown_command");
  const drilldown = await getChannelDrilldown(interaction.guildId!, selectedChannel.id, 30);

  if (!drilldown) {
    await interaction.editReply("このチャンネルの分析データをまだ同期できていません。`/setup` 後にもう一度確認してください。");
    return;
  }

  if (!drilldown.allowed) {
    await interaction.editReply("チャンネル/メンバー drilldown は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`#${drilldown.channel.name} channel drilldown`)
    .setDescription(
      [
        `${drilldown.totals.messages.toLocaleString("ja-JP")} messages`,
        `${drilldown.totals.activeMembers.toLocaleString("ja-JP")} active members`,
        `${Math.round(drilldown.totals.voiceSeconds / 3600)}h voice`,
      ].join(" · "),
    )
    .setURL(absoluteUrl(`/guild/${interaction.guildId}/channels/${selectedChannel.id}`))
    .setColor(0x38bdf8)
    .addFields(
      {
        name: "Message shape",
        value: [
          `Attachments ${drilldown.totals.attachmentRate}%`,
          `Mentions ${drilldown.totals.mentionRate}%`,
          `Content seen ${drilldown.totals.contentSeenRate}%`,
        ].join(" · "),
        inline: false,
      },
      {
        name: "Top members",
        value:
          drilldown.topMembers.length > 0
            ? drilldown.topMembers
                .slice(0, 5)
                .map((member) => `${truncateEmbedText(member.displayName, 48)}: ${member.messages.toLocaleString("ja-JP")} messages`)
                .join("\n")
            : "No activity yet.",
        inline: false,
      },
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyMemberDrilldown(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const selectedUser = interaction.options.getUser("user", true);
  const guildMember = await interaction.guild!.members.fetch(selectedUser.id).catch(() => null);
  if (guildMember) {
    await syncMember(guildMember);
  }
  const drilldown = await getMemberDrilldown(interaction.guildId!, selectedUser.id, 30);

  if (!drilldown) {
    await interaction.editReply("このメンバーの分析データをまだ同期できていません。メッセージまたはボイス参加後にもう一度確認してください。");
    return;
  }

  if (!drilldown.allowed) {
    await interaction.editReply("チャンネル/メンバー drilldown は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`${drilldown.member.displayName} member drilldown`)
    .setDescription(
      [
        `${drilldown.totals.messages.toLocaleString("ja-JP")} messages`,
        `${drilldown.totals.activeDays.toLocaleString("ja-JP")} active days`,
        `${Math.round(drilldown.totals.voiceSeconds / 3600)}h voice`,
      ].join(" · "),
    )
    .setURL(absoluteUrl(`/guild/${interaction.guildId}/members/${selectedUser.id}`))
    .setColor(0x2dd4bf)
    .addFields(
      {
        name: "Profile context",
        value: [
          `Joined ${drilldown.member.joinedAt ? new Date(drilldown.member.joinedAt).toLocaleDateString("ja-JP") : "unknown"}`,
          `First message ${drilldown.member.firstMessageAt ? new Date(drilldown.member.firstMessageAt).toLocaleDateString("ja-JP") : "unknown"}`,
          `Invite ${drilldown.member.inviteCode ?? "unknown"}`,
        ].join("\n"),
        inline: false,
      },
      {
        name: "Top channels",
        value:
          drilldown.channels.length > 0
            ? drilldown.channels
                .slice(0, 5)
                .map((channel) => `#${truncateEmbedText(channel.name, 48)}: ${channel.messages.toLocaleString("ja-JP")} messages`)
                .join("\n")
            : "No activity yet.",
        inline: false,
      },
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyCohortDrilldown(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const start = interaction.options.getString("start", true);
  const drilldown = await getRetentionCohortDrilldown(interaction.guildId!, start);

  if (!drilldown) {
    await interaction.editReply("Cohort start は YYYY-MM-DD 形式で指定してください。例: `/cohort start:2026-05-31`");
    return;
  }

  if (!drilldown.allowed) {
    await interaction.editReply("Cohort drilldown は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  if (drilldown.totals.joined === 0) {
    await interaction.editReply(`${drilldown.cohort.label} に参加したメンバーはまだ同期されていません。`);
    return;
  }

  await interaction.editReply({ embeds: [cohortEmbed(drilldown)] });
}

async function replyCampaign(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "create") {
    await syncGuild(interaction.guild!, "campaign_create");
    const result = await createGuildInviteCampaign({
      guildId: interaction.guildId!,
      createdBy: interaction.user.id,
      name: interaction.options.getString("name", true),
      source: interaction.options.getString("source", false),
      owner: interaction.options.getString("owner", false),
      notes: interaction.options.getString("notes", false),
    });

    if (!result.ok) {
      await interaction.editReply(`Invite campaign を作成できませんでした: ${inviteCampaignResultText(result.reason, result.limit)}`);
      return;
    }

    await interaction.editReply({ embeds: [inviteCampaignEmbed(result.campaign, [])] });
    return;
  }

  if (subcommand === "assign") {
    await syncGuild(interaction.guild!, "campaign_assign");
    const result = await assignGuildInviteCampaignByReference({
      guildId: interaction.guildId!,
      inviteCode: interaction.options.getString("code", true),
      campaignReference: interaction.options.getString("campaign", true),
    });

    if (!result.ok) {
      await interaction.editReply(`Invite campaign を割り当てできませんでした: ${inviteCampaignResultText(result.reason, result.limit)}`);
      return;
    }

    await interaction.editReply(
      result.campaign
        ? `Invite \`${result.inviteCode}\` を campaign \`${result.campaign.name}\` に割り当てました。`
        : `Invite \`${result.inviteCode}\` の campaign 割り当てを解除しました。`,
    );
    return;
  }

  if (subcommand === "show") {
    const reference = interaction.options.getString("campaign", true);
    const drilldown = await getInviteCampaignDrilldown(interaction.guildId!, reference);
    if (!drilldown) {
      await interaction.editReply("指定された invite campaign が見つかりません。`/campaign list` で campaign id または名前を確認してください。");
      return;
    }

    if (!drilldown.allowed) {
      await interaction.editReply("Invite campaign drilldown は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
      return;
    }

    await interaction.editReply({ embeds: [inviteCampaignDrilldownEmbed(drilldown)] });
    return;
  }

  const guild = await prisma.discordGuild.findUnique({
    where: { id: interaction.guildId! },
    include: { config: true, subscription: true },
  });
  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.inviteCampaigns) {
    await interaction.editReply("Invite campaigns は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const analytics = await getGuildAnalytics(interaction.guildId!, 30);
  const campaigns = await listGuildInviteCampaignPerformance(interaction.guildId!, analytics?.acquisition ?? []);
  if (campaigns.length === 0) {
    await interaction.editReply("Invite campaigns はまだありません。`/campaign create` でコラボ、広告、イベント用の施策を作成できます。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`${interaction.guild?.name ?? "Guild"} invite campaigns`)
    .setDescription(`最近の campaign ${campaigns.length}件`)
    .setURL(absoluteUrl(`/guild/${interaction.guildId}#acquisition`))
    .setColor(0x38bdf8)
    .addFields(
      ...campaigns.slice(0, 8).map((campaign) => ({
        name: truncateEmbedText(campaign.name, 256),
        value: inviteCampaignListLine(campaign),
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyAnnotation(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "impact") {
    const annotationId = interaction.options.getString("annotation", false);
    const review = annotationId
      ? await getAnnotationImpactReview(interaction.guildId!, annotationId)
      : (await getRecentAnnotationImpactReviews(interaction.guildId!, 1)).reviews[0] ?? null;

    if (!review) {
      await interaction.editReply("Impact Review を作成できませんでした。Pro以上で、前後比較できる annotation と分析データが必要です。");
      return;
    }

    await interaction.editReply({ embeds: [impactReviewEmbed(review, interaction.guildId!)] });
    return;
  }

  if (subcommand === "add") {
    await syncGuild(interaction.guild!, "annotation_add");
    const title = interaction.options.getString("title", true);
    const category = interaction.options.getString("category", true);
    const occurredAt = interaction.options.getString("date", false);
    const body = interaction.options.getString("body", false);

    if (!isAnnotationCategory(category)) {
      await interaction.editReply("未知の annotation category です。");
      return;
    }

    const result = await createGuildAnnotation({
      guildId: interaction.guildId!,
      createdBy: interaction.user.id,
      title,
      category,
      body,
      occurredAt,
    });

    if (!result.ok) {
      await interaction.editReply(`Operational annotation を作成できませんでした: ${annotationResultText(result.reason, result.limit)}`);
      return;
    }

    await interaction.editReply({ embeds: [annotationEmbed(result.annotation, interaction.guildId!)] });
    return;
  }

  const guild = await prisma.discordGuild.findUnique({
    where: { id: interaction.guildId! },
    include: { config: true, subscription: true },
  });
  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.annotations) {
    await interaction.editReply("Operational annotations は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const annotations = await listGuildAnnotations(interaction.guildId!, 8);
  if (annotations.length === 0) {
    await interaction.editReply("Operational annotations はまだありません。`/annotation add` で施策・イベント・障害・ルール変更を記録できます。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`${interaction.guild?.name ?? "Guild"} operational annotations`)
    .setDescription(`最近の annotations ${annotations.length}件`)
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .setColor(0x38bdf8)
    .addFields(
      ...annotations.map((annotation) => ({
        name: truncateEmbedText(annotation.title, 256),
        value: annotationListLine(annotation),
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyDigest(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "status") {
    const config = await prisma.guildConfig.findUnique({
      where: { guildId: interaction.guildId! },
      select: { insightChannelId: true, weeklyDigestEnabled: true, digestFrequency: true, lastDigestAt: true },
    });
    const frequency = normalizeDigestFrequency(config?.digestFrequency);
    const nextDueAt = nextDigestDueAt(config?.lastDigestAt, frequency);

    await interaction.editReply(
      [
        `Digest: ${config?.weeklyDigestEnabled ? "enabled" : "disabled"}`,
        `Channel: ${config?.insightChannelId ? `<#${config.insightChannelId}>` : "not set"}`,
        `Frequency: ${digestFrequencyLabel(frequency)}`,
        `Last sent: ${config?.lastDigestAt ? config.lastDigestAt.toLocaleString("ja-JP") : "not sent"}`,
        `Next due: ${nextDueAt ? nextDueAt.toLocaleString("ja-JP") : "after first successful send"}`,
      ].join("\n"),
    );
    return;
  }

  if (subcommand === "set-channel") {
    await syncGuild(interaction.guild!, "digest_set_channel");
    const guild = await prisma.discordGuild.findUnique({
      where: { id: interaction.guildId! },
      include: { config: true, subscription: true },
    });
    const plan = effectiveGuildPlan(guild);

    if (!getPlan(plan).limits.anomalyAlerts) {
      await interaction.editReply("Discord digest は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
      return;
    }

    const selectedChannel = interaction.options.getChannel("channel");
    const channelId = selectedChannel?.id ?? interaction.channelId;

    await prisma.guildConfig.upsert({
      where: { guildId: interaction.guildId! },
      create: {
        guildId: interaction.guildId!,
        insightChannelId: channelId,
        weeklyDigestEnabled: true,
      },
      update: {
        insightChannelId: channelId,
        weeklyDigestEnabled: true,
      },
    });

    await interaction.editReply(`Discord digest を <#${channelId}> に送信します。`);
    return;
  }

  if (subcommand === "set-frequency") {
    await syncGuild(interaction.guild!, "digest_set_frequency");
    const guild = await prisma.discordGuild.findUnique({
      where: { id: interaction.guildId! },
      include: { config: true, subscription: true },
    });
    const plan = effectiveGuildPlan(guild);

    if (!getPlan(plan).limits.anomalyAlerts) {
      await interaction.editReply("Discord digest は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
      return;
    }

    const selectedFrequency = interaction.options.getString("frequency", true);
    if (!isDigestFrequency(selectedFrequency)) {
      await interaction.editReply("Digest frequency は daily または weekly を指定してください。");
      return;
    }

    await prisma.guildConfig.upsert({
      where: { guildId: interaction.guildId! },
      create: {
        guildId: interaction.guildId!,
        digestFrequency: selectedFrequency,
      },
      update: {
        digestFrequency: selectedFrequency,
      },
    });

    await prisma.guildInstallEvent.create({
      data: {
        guildId: interaction.guildId!,
        eventType: "digest_frequency_updated",
        metadataJson: JSON.stringify({ frequency: selectedFrequency }),
      },
    }).catch(() => undefined);

    await interaction.editReply(`Digest frequency を ${digestFrequencyLabel(selectedFrequency)} に設定しました。`);
    return;
  }

  if (subcommand === "disable") {
    await prisma.guildConfig.updateMany({
      where: { guildId: interaction.guildId! },
      data: { weeklyDigestEnabled: false },
    });
    await prisma.guildInstallEvent.create({
      data: { guildId: interaction.guildId!, eventType: "digest_disabled" },
    }).catch(() => undefined);

    await interaction.editReply("Discord digest を停止しました。");
    return;
  }

  if (subcommand === "send-now") {
    await syncGuild(interaction.guild!, "digest_send_now");
    const result = await sendGuildDigest(interaction.guildId!, { force: true });

    if (result.status === "sent") {
      await interaction.editReply(`ダイジェストを <#${result.channelId}> に送信しました。`);
      return;
    }

    const reason = digestResultText(result.reason);
    await interaction.editReply(`ダイジェストを送信できませんでした: ${reason}`);
  }
}

async function replyCounters(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "set") {
    await syncGuild(interaction.guild!, "counters_set");
    const metric = interaction.options.getString("metric", true);
    const channel = interaction.options.getChannel("channel", true);
    const template = interaction.options.getString("template", false);

    if (!isCounterMetric(metric)) {
      await interaction.editReply("未知のカウンター指標です。");
      return;
    }

    const result = await configureGuildCounter({
      guildId: interaction.guildId!,
      metric,
      channelId: channel.id,
      nameTemplate: template,
    });

    if (!result.ok) {
      await interaction.editReply(`カウンターを設定できませんでした: ${counterResultText(result.reason)}`);
      return;
    }

    await interaction.editReply(`${COUNTER_METRICS[metric].label} カウンターを <#${channel.id}> に設定しました。`);
    return;
  }

  if (subcommand === "remove") {
    const metric = interaction.options.getString("metric", true);
    if (!isCounterMetric(metric)) {
      await interaction.editReply("未知のカウンター指標です。");
      return;
    }

    await disableGuildCounter(interaction.guildId!, metric);
    await interaction.editReply(`${COUNTER_METRICS[metric].label} カウンターを無効化しました。`);
    return;
  }

  if (subcommand === "update-now") {
    await syncGuild(interaction.guild!, "counters_update_now");
    const result = await updateGuildCounters(interaction.guildId!, { force: true });
    await interaction.editReply(
      result.status === "updated"
        ? `カウンターを更新しました: updated ${result.updated}, skipped ${result.skipped}, failed ${result.failed}`
        : `カウンターを更新できませんでした: ${counterResultText(result.reason)}`,
    );
    return;
  }

  const counters = await prisma.guildCounter.findMany({
    where: { guildId: interaction.guildId!, enabled: true },
    orderBy: { metric: "asc" },
  });

  await interaction.editReply(
    counters.length > 0
      ? [
          `有効なカウンター (${counters.length})`,
          ...counters.map((counter) => {
            const label = isCounterMetric(counter.metric) ? COUNTER_METRICS[counter.metric].label : counter.metric;
            return `- ${label}: <#${counter.channelId}>${counter.lastRenderedName ? ` · ${counter.lastRenderedName}` : ""}`;
          }),
        ].join("\n")
      : "有効なカウンターはまだありません。",
  );
}

async function replyTargets(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "set") {
    await syncGuild(interaction.guild!, "targets_set");
    const metric = interaction.options.getString("metric", true);
    const targetValue = interaction.options.getInteger("target", true);

    if (!isKpiTargetMetric(metric)) {
      await interaction.editReply("未知のKPI target 指標です。");
      return;
    }

    const result = await configureGuildKpiTarget({
      guildId: interaction.guildId!,
      metric,
      targetValue,
    });

    if (!result.ok) {
      await interaction.editReply(`KPI target を設定できませんでした: ${kpiTargetResultText(result.reason)}`);
      return;
    }

    await interaction.editReply(
      `${KPI_TARGET_METRICS[metric].label} target を ${formatKpiTargetValue(metric, result.targetValue)} に設定しました。`,
    );
    return;
  }

  if (subcommand === "remove") {
    const metric = interaction.options.getString("metric", true);

    if (!isKpiTargetMetric(metric)) {
      await interaction.editReply("未知のKPI target 指標です。");
      return;
    }

    await disableGuildKpiTarget(interaction.guildId!, metric);
    await interaction.editReply(`${KPI_TARGET_METRICS[metric].label} target を無効化しました。`);
    return;
  }

  if (subcommand === "send-now") {
    await syncGuild(interaction.guild!, "targets_send_now");
    const result = await sendGuildKpiTargetAlerts(interaction.guildId!, { force: true });

    if (result.status === "sent") {
      await interaction.editReply(`KPI target alert を <#${result.channelId}> に送信しました (${result.targetCount}件)。`);
      return;
    }

    await interaction.editReply(`KPI target alert を送信できませんでした: ${kpiTargetAlertResultText(result.reason)}`);
    return;
  }

  const analytics = await getGuildAnalytics(interaction.guildId!, 30);
  if (!analytics) {
    await interaction.editReply("まだ分析データがありません。数分後にもう一度確認してください。");
    return;
  }

  if (!analytics.planLimits.kpiTargets) {
    await interaction.editReply("KPI targets は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const targets = await prisma.guildKpiTarget.findMany({
    where: { guildId: interaction.guildId!, enabled: true },
    orderBy: { metric: "asc" },
  });

  if (targets.length === 0) {
    await interaction.editReply(
      [
        "KPI targets はまだ設定されていません。",
        "例: `/targets set metric:Health score target:75`",
        `Dashboard: ${absoluteUrl(`/guild/${interaction.guildId}`)}`,
      ].join("\n"),
    );
    return;
  }

  const results = evaluateKpiTargets(analytics, targets);
  const metCount = results.filter((result) => result.met).length;
  const embed = new EmbedBuilder()
    .setTitle(`${analytics.guild.name} KPI targets`)
    .setDescription(`Target progress: ${metCount}/${results.length}`)
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .setColor(metCount === results.length ? 0x2dd4bf : 0xf59e0b)
    .addFields(
      ...results.map((result) => ({
        name: `${result.met ? "Met" : "Below"} · ${result.label}`,
        value: kpiTargetLine(result),
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyMonitor(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "set") {
    await syncGuild(interaction.guild!, "monitor_set");
    const metric = interaction.options.getString("metric", true);
    const operator = interaction.options.getString("condition", true);
    const threshold = interaction.options.getNumber("threshold", true);
    const windowDays = interaction.options.getInteger("days", false) ?? 7;
    const name = interaction.options.getString("name", false);

    if (!isCustomMonitorMetric(metric)) {
      await interaction.editReply("未知の custom monitor 指標です。");
      return;
    }

    if (!isCustomMonitorOperator(operator)) {
      await interaction.editReply("未知の custom monitor 条件です。");
      return;
    }

    const result = await createGuildCustomMonitor({
      guildId: interaction.guildId!,
      createdBy: interaction.user.id,
      metric,
      operator,
      threshold,
      windowDays,
      name,
    });

    if (!result.ok) {
      await interaction.editReply(`Custom monitor を作成できませんでした: ${customMonitorResultText(result.reason, result.limit)}`);
      return;
    }

    await interaction.editReply({ embeds: [customMonitorCreatedEmbed(result.monitor, interaction.guildId!)] });
    return;
  }

  if (subcommand === "remove") {
    const monitorId = interaction.options.getString("id", true);
    await disableGuildCustomMonitor(interaction.guildId!, monitorId);
    await interaction.editReply(`Custom monitor を無効化しました: ${monitorId}`);
    return;
  }

  if (subcommand === "send-now") {
    await syncGuild(interaction.guild!, "monitor_send_now");
    const result = await sendGuildCustomMonitorAlerts(interaction.guildId!, { force: true });

    if (result.status === "sent") {
      await interaction.editReply(`Custom monitor alert を <#${result.channelId}> に送信しました (${result.monitorCount}件)。`);
      return;
    }

    await interaction.editReply(`Custom monitor alert を送信できませんでした: ${customMonitorAlertResultText(result.reason)}`);
    return;
  }

  const guild = await prisma.discordGuild.findUnique({
    where: { id: interaction.guildId! },
    include: { config: true, subscription: true },
  });
  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.customMonitors) {
    await interaction.editReply("Custom monitors は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const monitors = await listGuildCustomMonitors(interaction.guildId!, 10);
  if (monitors.length === 0) {
    await interaction.editReply(
      [
        "Custom monitors はまだ設定されていません。",
        "例: `/monitor set metric:Messages condition:falls below threshold:500 days:7`",
        `Dashboard: ${absoluteUrl(`/guild/${interaction.guildId}#custom-monitors`)}`,
      ].join("\n"),
    );
    return;
  }

  const evaluations = await evaluateGuildCustomMonitors(interaction.guildId!);
  const evaluationsById = new Map(evaluations.map((evaluation) => [evaluation.monitor.id, evaluation]));
  const breachedCount = monitors.filter((monitor) => evaluationsById.get(monitor.id)?.breached).length;
  const embed = new EmbedBuilder()
    .setTitle(`${interaction.guild?.name ?? "Guild"} custom monitors`)
    .setDescription(`${breachedCount}/${monitors.length} monitors breached`)
    .setURL(absoluteUrl(`/guild/${interaction.guildId}#custom-monitors`))
    .setColor(breachedCount > 0 ? 0xf59e0b : 0x2dd4bf)
    .addFields(
      ...monitors.map((monitor) => ({
        name: truncateEmbedText(`${evaluationsById.get(monitor.id)?.breached ? "Breached" : "OK"} · ${monitor.name}`, 256),
        value: customMonitorListLine(monitor, evaluationsById.get(monitor.id)),
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replySnapshot(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "create") {
    await syncGuild(interaction.guild!, "snapshot_create");
    const title = interaction.options.getString("title", false);
    const days = interaction.options.getInteger("days", false) ?? 30;
    const result = await createGuildReportSnapshot({
      guildId: interaction.guildId!,
      createdBy: interaction.user.id,
      title,
      windowDays: days,
    });

    if (!result.ok) {
      await interaction.editReply(`Report snapshot を作成できませんでした: ${snapshotResultText(result.reason, result.limit)}`);
      return;
    }

    await interaction.editReply({ embeds: [snapshotEmbed(result.snapshot, interaction.guildId!)] });
    return;
  }

  const snapshots = await listGuildReportSnapshots(interaction.guildId!, 5);
  if (snapshots.length === 0) {
    await interaction.editReply("Report snapshots はまだ保存されていません。`/snapshot create` で現在の分析サマリーを保存できます。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`${interaction.guild?.name ?? "Guild"} report snapshots`)
    .setDescription(`最近の snapshots ${snapshots.length}件`)
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .setColor(0x38bdf8)
    .addFields(
      ...snapshots.map((snapshot) => ({
        name: truncateEmbedText(snapshot.title, 256),
        value: snapshotListLine(snapshot),
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyView(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "save") {
    await syncGuild(interaction.guild!, "view_save");
    const section = interaction.options.getString("section", true);
    const name = interaction.options.getString("name", false);
    const days = interaction.options.getInteger("days", false) ?? 30;
    const role = interaction.options.getRole("role", false);
    const channel = interaction.options.getChannel("channel", false);
    const inviteCode = interaction.options.getString("invite", false);
    const campaignReference = interaction.options.getString("campaign", false);
    const campaign = campaignReference
      ? await resolveGuildInviteCampaign(interaction.guildId!, campaignReference)
      : null;

    if (!isSavedViewSection(section)) {
      await interaction.editReply("未知の dashboard section です。");
      return;
    }

    if (campaignReference && !campaign) {
      await interaction.editReply("指定した invite campaign が見つかりませんでした。`/campaign list` で名前を確認してください。");
      return;
    }

    const result = await createGuildSavedView({
      guildId: interaction.guildId!,
      createdBy: interaction.user.id,
      name,
      section,
      windowDays: days,
      filters: normalizeAnalyticsFilters({
        roleId: role?.id,
        channelId: channel?.id,
        inviteCode: inviteCode ?? undefined,
        campaignId: campaign?.id,
      }),
    });

    if (!result.ok) {
      await interaction.editReply(`Saved view を作成できませんでした: ${savedViewResultText(result.reason, result.limit)}`);
      return;
    }

    await interaction.editReply({ embeds: [savedViewEmbed(result.view, interaction.guildId!)] });
    return;
  }

  const guild = await prisma.discordGuild.findUnique({
    where: { id: interaction.guildId! },
    include: { config: true, subscription: true },
  });
  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.savedViews) {
    await interaction.editReply("Saved views は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const views = await listGuildSavedViews(interaction.guildId!, 8);
  if (views.length === 0) {
    await interaction.editReply("Saved views はまだ保存されていません。`/view save` でよく使う dashboard section を保存できます。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`${interaction.guild?.name ?? "Guild"} saved views`)
    .setDescription(`最近の dashboard views ${views.length}件`)
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .setColor(0x2dd4bf)
    .addFields(
      ...views.map((view) => ({
        name: truncateEmbedText(view.name, 256),
        value: savedViewListLine(view, interaction.guildId!),
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyExports(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: interaction.guildId! },
    include: { config: true, subscription: true },
  });
  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;

  if (subcommand === "api-usage") {
    if (!limits.apiAccess) {
      await interaction.editReply("Business API usage は Business プランで利用できます。ダッシュボードの Billing からアップグレードしてください。");
      return;
    }

    const logs = await listGuildApiUsageLogs(interaction.guildId!, 8);
    if (logs.length === 0) {
      await interaction.editReply("Business API usage はまだありません。Bearer token で metrics/export API を呼び出すと履歴が記録されます。");
      return;
    }

    const embed = new EmbedBuilder()
      .setTitle(`${interaction.guild?.name ?? "Guild"} API usage`)
      .setDescription(`最近の API requests ${logs.length}件 · ${limits.apiRequestsPerMinute} req/min`)
      .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
      .setColor(0x2dd4bf)
      .addFields(
        ...logs.map((log) => ({
          name: truncateEmbedText(apiUsageTitle(log), 256),
          value: apiUsageListLine(log),
          inline: false,
        })),
      );

    await interaction.editReply({ embeds: [embed] });
    return;
  }

  if (!limits.exports) {
    await interaction.editReply("CSV export history は Pro 以上で利用できます。ダッシュボードの Billing からアップグレードしてください。");
    return;
  }

  const jobs = await listGuildDataExportJobs(interaction.guildId!, 8);
  if (jobs.length === 0) {
    await interaction.editReply("CSV export history はまだありません。ダッシュボードからCSVをダウンロードすると履歴が記録されます。");
    return;
  }

  const embed = new EmbedBuilder()
    .setTitle(`${interaction.guild?.name ?? "Guild"} export history`)
    .setDescription(`最近の CSV exports ${jobs.length}件`)
    .setURL(absoluteUrl(`/guild/${interaction.guildId}`))
    .setColor(0x38bdf8)
    .addFields(
      ...jobs.map((job) => ({
        name: truncateEmbedText(exportJobTitle(job), 256),
        value: exportJobListLine(job),
        inline: false,
      })),
    );

  await interaction.editReply({ embeds: [embed] });
}

async function replyAlerts(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  await interaction.deferReply({ ephemeral: true });
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "send-now") {
    await syncGuild(interaction.guild!, "alerts_send_now");
    const result = await sendGuildAnomalyAlerts(interaction.guildId!, { force: true });

    if (result.status === "sent") {
      await interaction.editReply(`異常アラートを <#${result.channelId}> に送信しました (${result.alertCount}件)。`);
      return;
    }

    await interaction.editReply(`異常アラートを送信できませんでした: ${alertResultText(result.reason)}`);
    return;
  }

  const config = await prisma.guildConfig.findUnique({
    where: { guildId: interaction.guildId! },
    select: { insightChannelId: true, aiInsightsEnabled: true, anomalyDetectionEnabled: true },
  });
  const recentAlerts = await prisma.guildInstallEvent.count({
    where: {
      guildId: interaction.guildId!,
      eventType: "alert_sent",
      createdAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
    },
  });

  await interaction.editReply(
    [
      `Alert channel: ${config?.insightChannelId ? `<#${config.insightChannelId}>` : "not set"}`,
      `AI insights: ${config?.aiInsightsEnabled ?? true ? "enabled" : "disabled"}`,
      `Anomaly alerts: ${config?.anomalyDetectionEnabled ?? true ? "enabled" : "disabled"}`,
      `Alerts sent in 7d: ${recentAlerts}`,
    ].join("\n"),
  );
}

async function replyBackfill(interaction: ChatInputCommandInteraction) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ ephemeral: true, content: "Manage Server 権限を持つメンバーのみ実行できます。" });
    return;
  }

  const subcommand = interaction.options.getSubcommand();
  if (subcommand === "daily-rollups") {
    const days = interaction.options.getInteger("days") ?? 30;
    await interaction.deferReply({ ephemeral: true });
    await syncGuild(interaction.guild!, "daily_rollup_command");

    const result = await rebuildGuildDailyRollups(interaction.guildId!, { days });
    if (result.status === "completed") {
      await interaction.editReply(
        [
          "Daily rollups rebuilt.",
          `Window ${result.windowDays.toLocaleString("ja-JP")} days from ${result.since}.`,
          `Channel rows ${result.channelRows.toLocaleString("ja-JP")} · member rows ${result.memberRows.toLocaleString("ja-JP")} · invite rows ${result.inviteRows.toLocaleString("ja-JP")}.`,
          `Source events: ${result.messages.toLocaleString("ja-JP")} messages, ${result.voiceSessions.toLocaleString("ja-JP")} voice sessions, ${result.auditRows.toLocaleString("ja-JP")} audit rows.`,
        ].join("\n"),
      );
      return;
    }

    await interaction.editReply(
      result.status === "failed"
        ? `Daily rollup rebuild failed: ${dailyRollupResultText(result.reason)}`
        : `Daily rollup rebuild skipped: ${dailyRollupResultText(result.reason)}`,
    );
    return;
  }

  if (subcommand === "audit-logs") {
    const limit = interaction.options.getInteger("limit") ?? 100;
    await interaction.deferReply({ ephemeral: true });
    await syncGuild(interaction.guild!, "audit_backfill_command");

    const result = await backfillGuildAuditLogs(interaction.guildId!, { limit, force: true });
    if (result.status === "completed") {
      await interaction.editReply(
        [
          "Audit Log backfill completed.",
          `Fetched ${result.fetched.toLocaleString("ja-JP")} entries.`,
          `Created ${result.created.toLocaleString("ja-JP")} new rows.`,
          `Skipped ${result.existing.toLocaleString("ja-JP")} existing rows.`,
        ].join("\n"),
      );
      return;
    }

    await interaction.editReply(
      result.status === "failed"
        ? `Audit Log backfill failed: ${backfillResultText(result.reason)}`
        : `Audit Log backfill skipped: ${backfillResultText(result.reason)}`,
    );
    return;
  }

  await interaction.reply({ ephemeral: true, content: "Unknown backfill command." });
}

function bucketMessageLength(length: number) {
  if (length <= 0) return 0;
  if (length <= 20) return 20;
  if (length <= 80) return 80;
  if (length <= 200) return 200;
  return 500;
}

function isUniqueError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function digestResultText(reason?: string) {
  if (reason === "missing_channel") return "`/digest set-channel` で送信先を設定してください。";
  if (reason === "missing_bot_token") return "Bot token が未設定です。";
  if (reason === "bot_not_connected") return "Bot がこのサーバーに接続されていません。";
  if (reason === "paid_plan_required") return "Discord digest 送信は Pro 以上で利用できます。";
  if (reason === "missing_analytics") return "まだ分析データがありません。";
  if (reason === "digest_disabled") return "Discord digest が無効です。";
  if (reason === "not_due") return "まだ次回配信時刻ではありません。";
  return reason ?? "unknown";
}

function alertResultText(reason?: string) {
  if (reason === "missing_channel") return "`/digest set-channel` で送信先を設定してください。";
  if (reason === "missing_bot_token") return "Bot token が未設定です。";
  if (reason === "bot_not_connected") return "Bot がこのサーバーに接続されていません。";
  if (reason === "paid_plan_required") return "異常アラートは Pro 以上で利用できます。";
  if (reason === "insights_disabled") return "AI insights が無効です。";
  if (reason === "alerts_disabled") return "Anomaly alerts が無効です。";
  if (reason === "no_new_alerts") return "新しい異常アラートはありません。";
  return reason ?? "unknown";
}

function backfillResultText(reason?: string) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "bot_not_connected") return "Bot がこのサーバーに接続されていません。";
  if (reason === "paid_plan_required") return "Audit Log backfill は Pro 以上で利用できます。";
  if (reason === "missing_audit_log_permission") return "Bot に View Audit Log 権限がありません。権限を更新して `/setup` 後に再実行してください。";
  if (reason === "missing_bot_token") return "Bot token が未設定です。";
  return reason ?? "unknown";
}

function counterResultText(reason?: string) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "missing_channel") return "Bot がチャンネルをまだ同期していません。`/setup` 後にもう一度試してください。";
  if (reason === "paid_plan_required") return "Stat counters は Pro 以上で利用できます。";
  if (reason === "counter_limit") return "カウンターは1サーバー3個までです。";
  if (reason === "bot_not_connected") return "Bot がこのサーバーに接続されていません。";
  if (reason === "missing_bot_token") return "Bot token が未設定です。";
  if (reason === "missing_analytics") return "まだ分析データがありません。";
  if (reason === "no_counters") return "有効なカウンターはありません。";
  if (reason === "no_changes") return "変更がないため更新しませんでした。";
  return reason ?? "unknown";
}

function kpiTargetResultText(reason?: string) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。`/setup` 後にもう一度試してください。";
  if (reason === "paid_plan_required") return "KPI targets は Pro 以上で利用できます。";
  return reason ?? "unknown";
}

function kpiTargetAlertResultText(reason?: string) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "bot_not_connected") return "Bot がこのサーバーに接続されていません。";
  if (reason === "missing_channel") return "`/digest set-channel` で送信先を設定してください。";
  if (reason === "paid_plan_required") return "KPI target alerts は Pro 以上で利用できます。";
  if (reason === "alerts_disabled") return "Anomaly alerts が無効です。";
  if (reason === "missing_bot_token") return "Bot token が未設定です。";
  if (reason === "missing_analytics") return "まだ分析データがありません。";
  if (reason === "no_targets") return "KPI targets がまだ設定されていません。";
  if (reason === "no_breaches") return "未達のKPI target はありません。";
  if (reason === "no_new_breaches") return "新しく通知すべき未達KPI target はありません。";
  return reason ?? "unknown";
}

function kpiTargetLine(result: KpiTargetResult) {
  return [
    `Current ${formatKpiTargetValue(result.metric, result.currentValue)}`,
    `Target ${formatKpiTargetValue(result.metric, result.targetValue)}`,
    `Delta ${formatKpiTargetValue(result.metric, result.delta, true)}`,
  ].join(" · ");
}

function customMonitorCreatedEmbed(monitor: GuildCustomMonitor, guildId: string) {
  const metric = customMonitorMetric(monitor.metric);
  const operator = customMonitorOperator(monitor.operator);
  return new EmbedBuilder()
    .setTitle(monitor.name)
    .setDescription(
      [
        `${CUSTOM_MONITOR_METRICS[metric].label} ${CUSTOM_MONITOR_OPERATORS[operator].label} ${formatCustomMonitorValue(metric, monitor.threshold)}`,
        `Window ${monitor.windowDays}d`,
        `ID ${monitor.id}`,
      ].join("\n"),
    )
    .setURL(absoluteUrl(`/guild/${guildId}#custom-monitors`))
    .setColor(0x2dd4bf);
}

function customMonitorListLine(monitor: GuildCustomMonitor, evaluation?: CustomMonitorEvaluation) {
  const metric = customMonitorMetric(monitor.metric);
  const operator = customMonitorOperator(monitor.operator);
  const threshold = evaluation?.threshold ?? monitor.threshold;
  const parts = [
    `ID ${monitor.id}`,
    `${CUSTOM_MONITOR_METRICS[metric].label} ${CUSTOM_MONITOR_OPERATORS[operator].label} ${formatCustomMonitorValue(metric, threshold)}`,
    `Window ${monitor.windowDays}d`,
  ];
  if (evaluation) {
    parts.push(`Current ${formatCustomMonitorValue(metric, evaluation.currentValue)}`);
    parts.push(`Delta ${formatCustomMonitorValue(metric, evaluation.delta, true)}`);
  }
  if (monitor.lastEvaluatedAt) parts.push(`Evaluated ${monitor.lastEvaluatedAt.toLocaleString("ja-JP")}`);
  return parts.join("\n");
}

function customMonitorMetric(value: string) {
  return isCustomMonitorMetric(value) ? value : "message_count";
}

function customMonitorOperator(value: string) {
  return isCustomMonitorOperator(value) ? value : "lte";
}

function operatingBriefEmbed(brief: OperatingBrief) {
  const critical = brief.risks.filter((item) => item.status === "critical").length;
  const watch = brief.risks.filter((item) => item.status === "watch").length;
  const color = critical > 0 ? 0xf43f5e : watch > 0 ? 0xf59e0b : 0x2dd4bf;

  return new EmbedBuilder()
    .setTitle(`${brief.guild.name} weekly operating brief`)
    .setDescription(`${brief.headline}\n${brief.summary}`)
    .setURL(absoluteUrl(`/guild/${brief.guild.id}#overview`))
    .setColor(color)
    .addFields(
      {
        name: "Score",
        value: `${brief.score}/100 · ${brief.windowDays}d window · ${critical} critical · ${watch} watch`,
        inline: false,
      },
      {
        name: "Risks",
        value: operatingBriefItemList(brief.risks, "No major risks detected."),
        inline: false,
      },
      {
        name: "Actions",
        value: operatingBriefItemList(brief.actions, "No actions generated yet."),
        inline: false,
      },
      {
        name: "Wins",
        value: operatingBriefItemList(brief.wins, "No clear wins surfaced yet."),
        inline: false,
      },
    )
    .setFooter({ text: `Generated ${new Date(brief.generatedAt).toLocaleString("ja-JP")}` });
}

function operatingBriefItemList(items: OperatingBriefItem[], emptyText: string) {
  if (items.length === 0) return emptyText;
  return truncateEmbedText(
    items
      .slice(0, 4)
      .map((item) => {
        const suffix = item.command ? ` · ${item.command}` : item.href ? ` · ${absoluteUrl(item.href)}` : "";
        return `${operatingBriefStatusLabel(item.status)} · ${item.title}\n${item.detail}${suffix}`;
      })
      .join("\n\n"),
    1024,
  );
}

function operatingBriefStatusLabel(status: OperatingBriefItem["status"]) {
  if (status === "critical") return "Critical";
  if (status === "watch") return "Watch";
  return "Good";
}

function mediaKitEmbed(mediaKit: CommunityMediaKit, guildId: string) {
  const strong = mediaKit.metrics.filter((metric) => metric.tone === "strong").length;
  const watch = mediaKit.metrics.filter((metric) => metric.tone === "watch").length;
  const color = strong >= 3 ? 0x2dd4bf : watch > 0 ? 0xf59e0b : 0x38bdf8;
  const topChannels =
    mediaKit.topChannels.length > 0
      ? mediaKit.topChannels
          .slice(0, 4)
          .map((channel) => `#${truncateEmbedText(channel.name, 36)}: ${compactNumber(channel.messages)} messages · ${compactNumber(channel.activeMembers)} active`)
          .join("\n")
      : "No channel activity collected yet.";

  return new EmbedBuilder()
    .setTitle(`${mediaKit.guild.name} community media kit`)
    .setDescription(`${mediaKit.headline}\n${mediaKit.summary}`)
    .setURL(absoluteUrl(`/guild/${guildId}#media-kit`))
    .setColor(color)
    .addFields(
      {
        name: "Audience proof",
        value: [
          `${compactNumber(mediaKit.audience.members)} members`,
          `${compactNumber(mediaKit.audience.activeMembers)} active`,
          `${percent(mediaKit.audience.activeShare)} communicator share`,
        ].join(" · "),
        inline: false,
      },
      {
        name: "Metrics",
        value: mediaKitMetricList(mediaKit.metrics),
        inline: false,
      },
      {
        name: "Proof points",
        value: mediaKitHighlightList(mediaKit.highlights),
        inline: false,
      },
      {
        name: "Top placements",
        value: truncateEmbedText(topChannels, 1024),
        inline: false,
      },
      {
        name: "Partner angles",
        value: truncateEmbedText(mediaKit.sponsorAngles.slice(0, 3).join("\n"), 1024),
        inline: false,
      },
    )
    .setFooter({ text: `${mediaKit.windowDays}d window · generated ${new Date(mediaKit.generatedAt).toLocaleString("ja-JP")} · content not stored` });
}

function mediaKitMetricList(metrics: MediaKitMetric[]) {
  if (metrics.length === 0) return "No metrics available yet.";
  return truncateEmbedText(
    metrics
      .slice(0, 6)
      .map((metric) => `${mediaKitToneLabel(metric.tone)} · ${metric.label}: ${metric.value}\n${metric.detail}`)
      .join("\n\n"),
    1024,
  );
}

function mediaKitHighlightList(highlights: MediaKitHighlight[]) {
  if (highlights.length === 0) return "No proof points available yet.";
  return truncateEmbedText(
    highlights
      .slice(0, 5)
      .map((highlight) => `${mediaKitToneLabel(highlight.tone)} · ${highlight.title}\n${highlight.detail}`)
      .join("\n\n"),
    1024,
  );
}

function mediaKitToneLabel(tone: MediaKitMetric["tone"]) {
  if (tone === "strong") return "Proof";
  if (tone === "watch") return "Watch";
  return "Baseline";
}

function forecastEmbed(report: ForecastReport) {
  const visiblePoints = report.topRisks.length > 0 ? report.topRisks : report.points.slice(0, 5);
  const color = report.topRisks.some((point) => point.riskLevel === "critical")
    ? 0xf43f5e
    : report.topRisks.length > 0
      ? 0xf59e0b
      : 0x2dd4bf;

  return new EmbedBuilder()
    .setTitle(`${report.guild.name} forecasts`)
    .setDescription(report.summary)
    .setURL(absoluteUrl(`/guild/${report.guild.id}`))
    .setColor(color)
    .addFields(
      ...visiblePoints.map((point) => ({
        name: truncateEmbedText(`${forecastRiskLabel(point)} · ${point.label}`, 256),
        value: forecastLine(point),
        inline: false,
      })),
    )
    .setFooter({ text: `${report.windowDays}d history · next ${report.forecastDays}d` });
}

function forecastLine(point: ForecastPoint) {
  return [
    `Current ${formatForecastValue(point, point.current7)} -> projected ${formatForecastValue(point, point.projected7)} (${formatForecastChange(point.projectedChangePct)})`,
    `Confidence ${point.confidence}; weekly change ${formatForecastChange(point.weeklyChangePct)}.`,
    point.recommendation,
  ].join("\n");
}

function forecastRiskLabel(point: ForecastPoint) {
  if (point.riskLevel === "critical") return "Critical";
  if (point.riskLevel === "watch") return "Watch";
  return "Stable";
}

function playbookEmbed(playbook: GrowthPlaybook, guildId: string, related: GrowthPlaybook[]) {
  const href = playbook.href ?? `/guild/${guildId}`;
  const fields = [
    {
      name: `${playbookPriorityLabel(playbook.priority)} · ${PLAYBOOK_CATEGORY_LABELS[playbook.category]}`,
      value: [
        `Metric: ${playbook.metric}`,
        `Target: ${playbook.target}`,
        `Owner: ${playbook.ownerHint}`,
      ].join("\n"),
      inline: false,
    },
    {
      name: "Evidence",
      value: truncateEmbedText(playbook.evidence.join("\n"), 1024),
      inline: false,
    },
    {
      name: "Next steps",
      value: truncateEmbedText(
        playbook.steps.map((step, index) => `${index + 1}. ${step.label}: ${step.detail}`).join("\n"),
        1024,
      ),
      inline: false,
    },
  ];

  if (playbook.botCommandHint) {
    fields.push({
      name: "Bot command",
      value: truncateEmbedText(playbook.botCommandHint, 1024),
      inline: false,
    });
  }

  if (related.length > 0) {
    fields.push({
      name: "Also consider",
      value: truncateEmbedText(
        related
          .slice(0, 4)
          .map((item) => `${playbookPriorityLabel(item.priority)} · ${item.title} (${item.metric})`)
          .join("\n"),
        1024,
      ),
      inline: false,
    });
  }

  return new EmbedBuilder()
    .setTitle(playbook.title)
    .setDescription(playbook.impact)
    .setURL(absoluteUrl(href))
    .setColor(playbookPriorityColor(playbook.priority))
    .addFields(...fields);
}

function retentionRiskEmbed(report: RetentionRiskReport) {
  const priorityMembers =
    report.members.length > 0
      ? report.members
          .slice(0, 8)
          .map((member) =>
            [
              `${riskLevelLabel(member.riskLevel)} ${member.riskScore} · ${truncateEmbedText(member.displayName, 36)}`,
              member.daysSinceLastActive === null ? "last active unknown" : `${member.daysSinceLastActive}d inactive`,
              member.campaignName ? `campaign ${truncateEmbedText(member.campaignName, 28)}` : member.inviteCode ? `invite ${member.inviteCode}` : "source unknown",
            ].join(" · "),
          )
          .join("\n")
      : "No priority members in the current risk window.";
  const roleRisk =
    report.roleBreakdown.length > 0
      ? report.roleBreakdown
          .slice(0, 4)
          .map((role) => `${truncateEmbedText(role.name, 36)}: ${role.riskyMembers}/${role.members} at risk · ${role.riskRate}%`)
          .join("\n")
      : "No role risk breakdown yet.";
  const recommendations = report.recommendations.length > 0 ? report.recommendations.join("\n") : "Keep monitoring inactive streaks.";

  return new EmbedBuilder()
    .setTitle(`${report.guild.name} retention risks`)
    .setDescription(
      [
        `Risk ${report.totals.riskRate}%`,
        `${report.totals.riskyMembers.toLocaleString("ja-JP")} at risk`,
        `${report.totals.criticalMembers.toLocaleString("ja-JP")} critical`,
        `${report.totals.silentNewcomers.toLocaleString("ja-JP")} silent newcomers`,
      ].join(" · "),
    )
    .setURL(absoluteUrl(`/guild/${report.guild.id}#retention-risks`))
    .setColor(report.totals.criticalMembers > 0 || report.totals.riskRate >= 25 ? 0xf59e0b : 0x2dd4bf)
    .addFields(
      {
        name: "Windows",
        value: `Active ${report.windows.activeDays}d · watch ${report.windows.watchAfterDays}d · critical ${report.windows.criticalAfterDays}d`,
        inline: false,
      },
      {
        name: "Priority members",
        value: truncateEmbedText(priorityMembers, 1024),
        inline: false,
      },
      {
        name: "Role risk",
        value: truncateEmbedText(roleRisk, 1024),
        inline: false,
      },
      {
        name: "Recommended actions",
        value: truncateEmbedText(recommendations, 1024),
        inline: false,
      },
    );
}

function eventExplorerEmbed(report: EventExplorerReport) {
  const eventLines =
    report.events.length > 0
      ? report.events
          .slice(0, 10)
          .map((event) => eventExplorerLine(event))
          .join("\n")
      : "No events matched this query.";
  const filters = [
    `kind ${report.query.kind}`,
    report.query.userId ? `user ${report.query.userId}` : null,
    report.query.channelId ? `channel ${report.query.channelId}` : null,
    report.query.q ? `q ${report.query.q}` : null,
  ].filter(Boolean).join(" · ");

  return new EmbedBuilder()
    .setTitle(`${report.guild.name} Event Explorer`)
    .setDescription("Metadata-only message, voice, audit, and operational events.")
    .setURL(absoluteUrl(`/guild/${report.guild.id}#events`))
    .setColor(0x38bdf8)
    .addFields(
      {
        name: "Filters",
        value: truncateEmbedText(filters || "kind all", 1024),
        inline: false,
      },
      {
        name: "Events",
        value: truncateEmbedText(eventLines, 1024),
        inline: false,
      },
      {
        name: "API",
        value: absoluteUrl(`/api/guilds/${report.guild.id}/events?kind=${report.query.kind}&limit=50`),
        inline: false,
      },
    );
}

function eventExplorerLine(event: EventExplorerEvent) {
  return [
    `[${eventKindLabel(event.kind)}] ${new Date(event.occurredAt).toLocaleString("ja-JP")}`,
    event.summary,
    `actor ${event.actorId ?? "system"}${event.channelId ? ` · channel ${event.channelId}` : ""}`,
    eventMetadataSnippet(event),
  ].filter(Boolean).join(" · ");
}

function eventMetadataSnippet(event: EventExplorerEvent) {
  const entries = Object.entries(event.metadata).filter(([, value]) => value !== null && value !== "");
  if (entries.length === 0) return "";
  return entries.slice(0, 2).map(([key, value]) => `${key}=${String(value)}`).join(" · ");
}

function eventKindLabel(kind: EventExplorerEvent["kind"]) {
  if (kind === "message") return "message";
  if (kind === "voice") return "voice";
  if (kind === "audit") return "audit";
  return "ops";
}

function riskLevelLabel(level: RetentionRiskReport["members"][number]["riskLevel"]) {
  if (level === "critical") return "Critical";
  if (level === "silent_newcomer") return "Silent";
  return "Watch";
}

function segmentComparisonEmbed(input: {
  comparison: GuildSegmentComparison;
  guildId: string;
  label: string;
}) {
  const params = analyticsFilterQuery({
    roleId: input.comparison.filters.roleId ?? undefined,
    channelId: input.comparison.filters.channelId ?? undefined,
    inviteCode: input.comparison.filters.inviteCode ?? undefined,
    campaignId: input.comparison.filters.campaignId ?? undefined,
  });
  params.set("days", String(input.comparison.windowDays));
  const href = `/guild/${input.guildId}?${params.toString()}`;
  const metrics = input.comparison.metrics
    .filter((metric) => metric.key !== "moderationActions" || metric.baselineValue > 0 || metric.segmentValue > 0)
    .slice(0, 8);

  return new EmbedBuilder()
    .setTitle("Segment comparison")
    .setDescription(`${input.label}\n${input.comparison.windowDays} days · ${input.comparison.segmentActiveShare}% of active members`)
    .setURL(absoluteUrl(href))
    .setColor(0x2dd4bf)
    .addFields(
      ...metrics.map((metric) => ({
        name: metric.label,
        value: segmentComparisonMetricLine(metric),
        inline: true,
      })),
      {
        name: "Highlights",
        value: truncateEmbedText(input.comparison.highlights.join("\n"), 1024),
        inline: false,
      },
      {
        name: "Open dashboard",
        value: absoluteUrl(href),
        inline: false,
      },
    );
}

function segmentComparisonMetricLine(metric: SegmentComparisonMetric) {
  const change = metric.changePct === null ? "" : ` · ${metric.changePct > 0 ? "+" : ""}${metric.changePct}%`;
  return [
    `${formatSegmentComparisonValue(metric, metric.segmentValue)} (${formatSegmentComparisonDelta(metric)}${change})`,
    `Baseline ${formatSegmentComparisonValue(metric, metric.baselineValue)}`,
  ].join("\n");
}

function segmentComparisonLabel(input: {
  roleName?: string | null;
  channelName?: string | null;
  inviteCode?: string | null;
  campaignName?: string | null;
}) {
  const normalizedInvite = normalizeAnalyticsFilters({ inviteCode: input.inviteCode }).inviteCode;
  const parts = [
    input.roleName ? `Role: ${input.roleName}` : null,
    input.channelName ? `Channel: #${input.channelName}` : null,
    normalizedInvite ? `Invite: ${normalizedInvite}` : null,
    input.campaignName ? `Campaign: ${input.campaignName}` : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" / ") : "Custom segment";
}

function snapshotEmbed(snapshot: ReportSnapshotWithSummary, guildId: string) {
  const summary = snapshot.summary;
  const missedTargets = summary.kpiTargets.filter((target) => !target.met).length;
  const topChannels =
    summary.topChannels.length > 0
      ? summary.topChannels
          .slice(0, 3)
          .map((channel) => `#${truncateEmbedText(channel.name, 48)} (${compactNumber(channel.messages)} messages)`)
          .join("\n")
      : "No channel activity yet.";

  return new EmbedBuilder()
    .setTitle(snapshot.title)
    .setDescription(
      [
        `Health ${summary.healthScore}/100`,
        `${compactNumber(summary.totals.messages)} messages`,
        `${compactNumber(summary.totals.activeMembers)} active members`,
        `KPI below ${missedTargets}`,
      ].join(" · "),
    )
    .setURL(absoluteUrl(`/guild/${guildId}`))
    .setColor(missedTargets > 0 ? 0xf59e0b : 0x2dd4bf)
    .addFields(
      {
        name: "Window",
        value: `${summary.windowDays} days · saved ${snapshot.createdAt.toLocaleString("ja-JP")}`,
        inline: false,
      },
      {
        name: "Activation",
        value: [
          `Activation ${formatPercent(summary.totals.activationRate)}`,
          `D7 ${formatPercent(summary.totals.d7Retention)}`,
          `Silent ${compactNumber(summary.onboarding.silent)} / joined ${compactNumber(summary.onboarding.joined)}`,
        ].join(" · "),
        inline: false,
      },
      {
        name: "Activity",
        value: [
          `Voice ${formatHours(summary.totals.voiceSeconds)}`,
          `Moderation ${compactNumber(summary.totals.moderationActions)}`,
          `Weekly messages ${formatSnapshotChange(summary.weeklyComparison.messages)}`,
        ].join(" · "),
        inline: false,
      },
      {
        name: "Top channels",
        value: topChannels,
        inline: false,
      },
    );
}

function snapshotListLine(snapshot: ReportSnapshotWithSummary) {
  const summary = snapshot.summary;
  const missedTargets = summary.kpiTargets.filter((target) => !target.met).length;
  return [
    `${summary.windowDays}d · ${snapshot.createdAt.toLocaleString("ja-JP")}`,
    `Health ${summary.healthScore}/100 · Messages ${compactNumber(summary.totals.messages)} · Active ${compactNumber(summary.totals.activeMembers)}`,
    `Activation ${formatPercent(summary.totals.activationRate)} · D7 ${formatPercent(summary.totals.d7Retention)} · KPI below ${missedTargets}`,
  ].join("\n");
}

function savedViewEmbed(view: SavedDashboardView, guildId: string) {
  const section = savedViewSection(view);
  const href = savedViewHref(guildId, view);
  const segment = savedViewFilterSummary(view);

  return new EmbedBuilder()
    .setTitle(view.name)
    .setDescription(`${section.label} · ${view.windowDays} days\n${segment}`)
    .setURL(absoluteUrl(href))
    .setColor(0x2dd4bf)
    .addFields(
      {
        name: "Start section",
        value: section.description,
        inline: false,
      },
      {
        name: "Open",
        value: absoluteUrl(href),
        inline: false,
      },
    );
}

function savedViewListLine(view: SavedDashboardView, guildId: string) {
  const section = savedViewSection(view);
  return [
    `${section.label} · ${view.windowDays}d · ${view.createdAt.toLocaleString("ja-JP")}`,
    savedViewFilterSummary(view),
    absoluteUrl(savedViewHref(guildId, view)),
  ].join("\n");
}

function savedViewSection(view: Pick<SavedDashboardView, "section">) {
  return SAVED_VIEW_SECTIONS[view.section as SavedViewSection] ?? SAVED_VIEW_SECTIONS.overview;
}

function inviteCampaignEmbed(campaign: InviteCampaign, inviteCodes: string[]) {
  return new EmbedBuilder()
    .setTitle(campaign.name)
    .setDescription(campaign.notes ?? "Invite campaign created.")
    .setURL(absoluteUrl(`/guild/${campaign.guildId}#acquisition`))
    .setColor(0x2dd4bf)
    .addFields(
      {
        name: "Campaign id",
        value: campaign.id,
        inline: false,
      },
      {
        name: "Source",
        value: campaign.source ?? "n/a",
        inline: true,
      },
      {
        name: "Owner",
        value: campaign.owner ?? "n/a",
        inline: true,
      },
      {
        name: "Invites",
        value: inviteCodes.length > 0 ? inviteCodes.map((code) => `\`${code}\``).join(", ") : "Assign invite codes with `/campaign assign`.",
        inline: false,
      },
    );
}

function inviteCampaignListLine(campaign: InviteCampaignPerformance) {
  return [
    `ID ${campaign.id}`,
    `${campaign.source ?? "source n/a"} · ${campaign.owner ?? "owner n/a"} · ${campaign.inviteCodes.length} invites`,
    `${campaign.joins.toLocaleString("ja-JP")} joins · activation ${campaign.activationRate}% · D7 ${campaign.d7Retention}%`,
  ].join("\n");
}

function inviteCampaignDrilldownEmbed(drilldown: InviteCampaignDrilldown) {
  const topInvites =
    drilldown.invites.length > 0
      ? drilldown.invites
          .slice(0, 4)
          .map((invite) => `\`${invite.code}\`: ${invite.joins} joins · activation ${invite.activationRate}% · D7 ${invite.d7Retention}%`)
          .join("\n")
      : "No invite codes assigned.";
  const topChannels =
    drilldown.channels.length > 0
      ? drilldown.channels
          .slice(0, 4)
          .map((channel) => `#${truncateEmbedText(channel.label, 40)}: ${channel.firstActions} first actions · ${channel.messages} messages`)
          .join("\n")
      : "No first-action channels yet.";
  const memberStatus =
    drilldown.members.length > 0
      ? drilldown.members
          .slice(0, 5)
          .map((member) => `${truncateEmbedText(member.displayName, 36)}: ${member.firstActionType ?? "silent"} · D7 ${member.retainedD7 === null ? "maturing" : member.retainedD7 ? "yes" : "no"}`)
          .join("\n")
      : "No members attributed in this window.";

  return new EmbedBuilder()
    .setTitle(drilldown.campaign.name)
    .setDescription(
      [
        `${drilldown.totals.joins.toLocaleString("ja-JP")} joins`,
        `Activation ${drilldown.totals.activationRate}%`,
        `D7 ${drilldown.totals.d7Retention}%`,
        `${drilldown.windowDays}d window`,
      ].join(" · "),
    )
    .setURL(absoluteUrl(`/guild/${drilldown.guild.id}/campaigns/${drilldown.campaign.id}`))
    .setColor(drilldown.totals.activationRate >= 50 ? 0x2dd4bf : 0xf59e0b)
    .addFields(
      {
        name: "Campaign",
        value: `${drilldown.campaign.source ?? "source n/a"} · ${drilldown.campaign.owner ?? "owner n/a"}`,
        inline: false,
      },
      {
        name: "Invite codes",
        value: topInvites,
        inline: false,
      },
      {
        name: "First action channels",
        value: topChannels,
        inline: false,
      },
      {
        name: "Recent members",
        value: memberStatus,
        inline: false,
      },
    );
}

function exportJobTitle(job: DataExportJob) {
  const summary = summarizeDataExportJob(job);
  return `${summary.kindLabel} · ${job.createdAt.toLocaleString("ja-JP")}`;
}

function exportJobListLine(job: DataExportJob) {
  const summary = summarizeDataExportJob(job);
  return [
    `${summary.windowDays ? `${summary.windowDays}d` : "legacy window"} · ${summary.rowCount === null ? "rows n/a" : `${summary.rowCount.toLocaleString("ja-JP")} rows`}`,
    `${summary.actorLabel} · ${summary.statusLabel}`,
    summary.fileName ?? job.path ?? absoluteUrl(`/guild/${job.guildId}`),
  ].join("\n");
}

function apiUsageTitle(log: ApiUsageLogWithToken) {
  const summary = summarizeApiUsageLog(log);
  return `${summary.routeLabel} · ${log.createdAt.toLocaleString("ja-JP")}`;
}

function apiUsageListLine(log: ApiUsageLogWithToken) {
  const summary = summarizeApiUsageLog(log);
  return [
    `${summary.statusLabel} · ${summary.detailLabel}`,
    summary.tokenLabel,
    log.rateLimited ? "Rate limit response returned with Retry-After." : "Counted toward Business API rate limit.",
  ].join("\n");
}

function annotationEmbed(annotation: OperationalAnnotation, guildId: string) {
  const category = annotationCategory(annotation);

  return new EmbedBuilder()
    .setTitle(annotation.title)
    .setDescription(annotation.body ?? category.description)
    .setURL(absoluteUrl(`/guild/${guildId}`))
    .setColor(annotation.category === "incident" ? 0xf59e0b : 0x2dd4bf)
    .addFields(
      {
        name: "Date",
        value: annotationDateLabel(annotation),
        inline: true,
      },
      {
        name: "Category",
        value: category.label,
        inline: true,
      },
    );
}

function impactReviewEmbed(review: AnnotationImpactReview, guildId: string) {
  const category = annotationCategory(review.annotation);
  const primaryMetrics = review.metrics.filter((metric) =>
    ["messages", "activeMembers", "activationRate", "d7Retention"].includes(metric.key),
  );

  return new EmbedBuilder()
    .setTitle(`Impact Review: ${review.annotation.title}`)
    .setDescription(`${category.label} · ${review.windowDays} days before/after`)
    .setURL(absoluteUrl(`/guild/${guildId}#annotations`))
    .setColor(review.annotation.category === "incident" ? 0xf59e0b : 0x2dd4bf)
    .addFields(
      {
        name: "Window",
        value: `${review.beforeRange.from} - ${review.beforeRange.to}\n${review.afterRange.from} - ${review.afterRange.to}`,
        inline: false,
      },
      ...primaryMetrics.map((metric) => ({
        name: metric.label,
        value: impactMetricLine(metric),
        inline: true,
      })),
      {
        name: "Highlights",
        value: truncateEmbedText(review.highlights.join("\n"), 1024),
        inline: false,
      },
    );
}

function impactMetricLine(metric: ImpactMetric) {
  const change = metric.changePct === null ? "" : ` · ${metric.changePct > 0 ? "+" : ""}${metric.changePct}%`;
  return [
    `${formatImpactValue(metric, metric.after)} (${formatImpactDelta(metric)}${change})`,
    `Before ${formatImpactValue(metric, metric.before)}`,
  ].join("\n");
}

function annotationListLine(annotation: OperationalAnnotation) {
  const category = annotationCategory(annotation);
  return [
    `${annotationDateLabel(annotation)} · ${category.label} · ID ${annotation.id}`,
    annotation.body ? truncateEmbedText(annotation.body, 180) : category.description,
  ].join("\n");
}

function annotationCategory(annotation: Pick<OperationalAnnotation, "category">) {
  return ANNOTATION_CATEGORIES[annotation.category as AnnotationCategory] ?? ANNOTATION_CATEGORIES.note;
}

function cohortEmbed(drilldown: RetentionCohortDrilldown) {
  const totals = drilldown.totals;
  const topInvites =
    drilldown.inviteBreakdown.length > 0
      ? drilldown.inviteBreakdown
          .slice(0, 3)
          .map((invite) => `${truncateEmbedText(invite.label, 32)}: ${invite.joined} joined · activation ${invite.activationRate}% · D7 ${invite.d7Retention}%`)
          .join("\n")
      : "No invite attribution yet.";
  const topChannels =
    drilldown.channelBreakdown.length > 0
      ? drilldown.channelBreakdown
          .slice(0, 3)
          .map((channel) => `#${truncateEmbedText(channel.label, 32)}: ${channel.activated} first actions · ${compactNumber(channel.messages)} messages`)
          .join("\n")
      : "No first action channel yet.";

  return new EmbedBuilder()
    .setTitle(`${drilldown.guild.name} ${drilldown.cohort.label} cohort`)
    .setDescription(
      [
        `${totals.joined.toLocaleString("ja-JP")} joined`,
        `Activation ${totals.activationRate}%`,
        `D1 ${totals.day1Retention}%`,
        `D7 ${totals.day7Retention}%`,
      ].join(" · "),
    )
    .setURL(absoluteUrl(`/guild/${drilldown.guild.id}/cohorts/${drilldown.cohort.weekStart}`))
    .setColor(totals.day7Retention >= 35 && totals.activationRate >= 45 ? 0x2dd4bf : 0xf59e0b)
    .addFields(
      {
        name: "Activation shape",
        value: [
          `Message ${totals.messageActivated.toLocaleString("ja-JP")}`,
          `Voice ${totals.voiceActivated.toLocaleString("ja-JP")}`,
          `Silent ${totals.silent.toLocaleString("ja-JP")}`,
          `Median first action ${totals.medianHoursToFirstAction === null ? "unknown" : `${totals.medianHoursToFirstAction}h`}`,
        ].join(" · "),
        inline: false,
      },
      {
        name: "Top invites",
        value: topInvites,
        inline: false,
      },
      {
        name: "First action channels",
        value: topChannels,
        inline: false,
      },
    );
}

function formatPercent(value: number) {
  if (!Number.isFinite(value)) return "0%";
  return `${Math.round(value)}%`;
}

function truncateEmbedText(value: string, maxLength: number) {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

function weeklyComparisonSummary(weeklyComparison: {
  messages: { current: number; changePct: number | null };
  activeMembers: { current: number; changePct: number | null };
  voiceHours: { current: number; changePct: number | null };
  moderationActions: { current: number; changePct: number | null };
}) {
  return [
    `Messages ${weeklyComparison.messages.current.toLocaleString("ja-JP")} (${formatChange(weeklyComparison.messages.changePct)})`,
    `Active member-days ${weeklyComparison.activeMembers.current.toLocaleString("ja-JP")} (${formatChange(weeklyComparison.activeMembers.changePct)})`,
    `Voice ${weeklyComparison.voiceHours.current}h (${formatChange(weeklyComparison.voiceHours.changePct)})`,
    `Moderation ${weeklyComparison.moderationActions.current.toLocaleString("ja-JP")} (${formatChange(weeklyComparison.moderationActions.changePct)})`,
  ].join("\n");
}

function formatChange(changePct: number | null) {
  if (changePct === null) return "new";
  if (changePct > 0) return `+${changePct}%`;
  return `${changePct}%`;
}

function formatSnapshotChange(changePct: number | null) {
  if (changePct === null) return "new";
  if (changePct > 0) return `+${changePct}%`;
  return `${changePct}%`;
}

function collectionHealthSummary(
  integrationHealth: {
    missingPermissionsJson: string;
    guildMembersIntentEnabled: boolean;
    messageContentIntentEnabled: boolean;
    inviteSyncStatus: string;
    auditLogStatus: string;
    lastCheckedAt: Date;
  } | null,
) {
  if (!integrationHealth) return "Collection diagnostics have not run yet. Run `/setup` after inviting the bot.";

  const missingPermissions = parseMissingPermissions(integrationHealth.missingPermissionsJson);
  const permissionsText =
    missingPermissions.length === 0
      ? "Bot permissions: ready"
      : `Missing permissions: ${missingPermissions.map(getBotPermissionLabel).join(", ")}`;
  const membersText = integrationHealth.guildMembersIntentEnabled
    ? "Guild Members Intent: enabled"
    : "Guild Members Intent: disabled";
  const contentText = integrationHealth.messageContentIntentEnabled
    ? "Message Content Intent: enabled"
    : "Message Content Intent: off (metadata-only)";
  const inviteText = `Invite sync: ${integrationHealth.inviteSyncStatus}`;
  const auditText = `Audit logs: ${integrationHealth.auditLogStatus}`;

  return [permissionsText, membersText, contentText, inviteText, auditText].join("\n");
}

function setupReadinessSummary(readiness: GuildSetupReadiness) {
  const actions = readiness.actionItems.filter((item) => item.status !== "locked").slice(0, 5);
  const summary = `Setup readiness: ${readiness.score}% (${readiness.readyItems}/${readiness.totalItems} checks ready, ${readiness.plan})`;
  if (actions.length === 0) return `${summary}\nNext actions: none`;

  return [
    summary,
    "Next actions:",
    ...actions.map((item) => {
      const label = SETUP_STATUS_LABELS[item.status];
      return `- [${label}] ${item.label}: ${item.action ?? item.detail}`;
    }),
  ].join("\n");
}

function parseMissingPermissions(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseStringArray(value: string) {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

async function updateAllowedRoles(guildId: string, roleIds: Set<string>) {
  await prisma.guildConfig.update({
    where: { guildId },
    data: { allowedRoleIdsJson: JSON.stringify([...roleIds]) },
  });
  await prisma.guildInstallEvent.create({
    data: {
      guildId,
      eventType: "access_roles_updated",
      metadataJson: JSON.stringify({ roleCount: roleIds.size }),
    },
  }).catch(() => undefined);
}

const token = process.env.DISCORD_BOT_TOKEN;
if (!token) {
  throw new Error("DISCORD_BOT_TOKEN is required to start the analytics bot.");
}

client.login(token);
