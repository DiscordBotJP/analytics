import type { GuildPlan } from "@prisma/client";
import { getBotPermissionLabel } from "@/lib/discord";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { safeJson } from "@/lib/utils";

export type SetupReadinessStatus = "ready" | "action" | "watch" | "locked";

export type SetupReadinessItem = {
  id: string;
  label: string;
  status: SetupReadinessStatus;
  detail: string;
  action?: string;
  weight: number;
};

export type GuildSetupReadiness = {
  guildId: string;
  plan: GuildPlan;
  score: number;
  readyWeight: number;
  totalWeight: number;
  readyItems: number;
  totalItems: number;
  items: SetupReadinessItem[];
  actionItems: SetupReadinessItem[];
};

export const SETUP_STATUS_LABELS: Record<SetupReadinessStatus, string> = {
  ready: "Ready",
  action: "Action",
  watch: "Watch",
  locked: "Locked",
};

export async function getGuildSetupReadiness(guildId: string): Promise<GuildSetupReadiness> {
  const prisma = getPrisma();
  const [
    guild,
    messageEvents,
    voiceSessions,
    auditLogEvents,
    inviteCount,
    counterCount,
    targetCount,
    customMonitorCount,
    snapshotCount,
    savedViewCount,
    annotationCount,
    inviteCampaignCount,
    recentAuditBackfill,
    recentDailyRollup,
    channelDailyMetricCount,
    memberDailyMetricCount,
    inviteDailyMetricCount,
  ] = await Promise.all([
    prisma.discordGuild.findUnique({
      where: { id: guildId },
      include: { config: true, subscription: true, integrationHealth: true },
    }),
    prisma.messageEvent.count({ where: { guildId } }),
    prisma.voiceSession.count({ where: { guildId } }),
    prisma.auditLogEvent.count({ where: { guildId } }),
    prisma.guildInvite.count({ where: { guildId, deletedAt: null } }),
    prisma.guildCounter.count({ where: { guildId, enabled: true } }),
    prisma.guildKpiTarget.count({ where: { guildId, enabled: true } }),
    prisma.guildCustomMonitor.count({ where: { guildId, enabled: true } }),
    prisma.reportSnapshot.count({ where: { guildId } }),
    prisma.savedDashboardView.count({ where: { guildId } }),
    prisma.operationalAnnotation.count({ where: { guildId } }),
    prisma.inviteCampaign.count({ where: { guildId } }),
    prisma.guildInstallEvent.findFirst({
      where: { guildId, eventType: { in: ["audit_backfill_completed", "audit_backfill_failed"] } },
      orderBy: { createdAt: "desc" },
      select: { eventType: true, createdAt: true },
    }),
    prisma.guildInstallEvent.findFirst({
      where: { guildId, eventType: { in: ["daily_rollup_completed", "daily_rollup_failed"] } },
      orderBy: { createdAt: "desc" },
      select: { eventType: true, createdAt: true },
    }),
    prisma.channelDailyMetric.count({ where: { guildId } }),
    prisma.memberDailyMetric.count({ where: { guildId } }),
    prisma.inviteDailyMetric.count({ where: { guildId } }),
  ]);

  if (!guild) {
    return buildReadiness(guildId, "FREE", [
      {
        id: "guild_record",
        label: "Guild record",
        status: "action",
        detail: "Discord OAuth has not created this guild record yet.",
        action: "Open the dashboard after Discord login.",
        weight: 2,
      },
    ]);
  }

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  const missingPermissions = safeJson<string[]>(guild.integrationHealth?.missingPermissionsJson, []);
  const allowedRoleIds = safeJson<string[]>(guild.config?.allowedRoleIdsJson, []);
  const ignoredChannelIds = safeJson<string[]>(guild.config?.ignoredChannelIdsJson, []);
  const botReady = Boolean(guild.botJoinedAt && !guild.botLeftAt);
  const eventTotal = messageEvents + voiceSessions + auditLogEvents;
  const auditBackfilled = recentAuditBackfill?.eventType === "audit_backfill_completed";
  const dailyMetricRows = channelDailyMetricCount + memberDailyMetricCount + inviteDailyMetricCount;
  const dailyRollupReady = dailyMetricRows > 0 || eventTotal === 0;
  const dailyRollupFailed = recentDailyRollup?.eventType === "daily_rollup_failed";

  const items: SetupReadinessItem[] = [
    {
      id: "bot_connected",
      label: "Bot connected",
      status: botReady ? "ready" : "action",
      detail: botReady ? "Bot is installed and receiving guild events." : "Bot is not installed for this guild.",
      action: botReady ? undefined : "Invite the bot from this dashboard.",
      weight: 2,
    },
    {
      id: "required_permissions",
      label: "Required permissions",
      status: !guild.integrationHealth
        ? "watch"
        : missingPermissions.length === 0
          ? "ready"
          : "action",
      detail: !guild.integrationHealth
        ? "Permission diagnostics have not run yet."
        : missingPermissions.length === 0
          ? "All required bot permissions are present."
          : missingPermissions.map(getBotPermissionLabel).join(", "),
      action: missingPermissions.length > 0 || !guild.integrationHealth ? "Run /setup after updating Discord permissions." : undefined,
      weight: 2,
    },
    {
      id: "analytics_events",
      label: "Analytics events",
      status: eventTotal > 0 ? "ready" : "watch",
      detail: `${messageEvents.toLocaleString("ja-JP")} messages, ${voiceSessions.toLocaleString("ja-JP")} voice sessions, ${auditLogEvents.toLocaleString("ja-JP")} audit rows.`,
      action: eventTotal > 0 ? undefined : "Keep the bot online until Discord activity is collected.",
      weight: 2,
    },
    {
      id: "members_intent",
      label: "Members intent",
      status: guild.integrationHealth?.guildMembersIntentEnabled ? "ready" : "watch",
      detail: guild.integrationHealth?.guildMembersIntentEnabled
        ? "Join, leave, role, activation, and retention metrics can be enriched."
        : "Retention, role segments, and invite attribution are limited without Guild Members intent.",
      action: guild.integrationHealth?.guildMembersIntentEnabled ? undefined : "Enable the privileged intent after Discord approval.",
      weight: 1,
    },
    {
      id: "invite_sync",
      label: "Invite sync",
      status: guild.integrationHealth?.inviteSyncStatus === "ok" ? "ready" : "watch",
      detail:
        guild.integrationHealth?.inviteSyncStatus === "ok"
          ? `${inviteCount.toLocaleString("ja-JP")} active invites are tracked.`
          : guild.integrationHealth?.lastInviteSyncError ?? "Invite sync has not completed yet.",
      action: guild.integrationHealth?.inviteSyncStatus === "ok" ? undefined : "Run /setup after granting Manage Server.",
      weight: 1,
    },
    {
      id: "audit_log_ready",
      label: "Audit log capture",
      status: limits.moderationOps
        ? guild.integrationHealth?.auditLogStatus === "ready"
          ? "ready"
          : "action"
        : "locked",
      detail: limits.moderationOps
        ? guild.integrationHealth?.auditLogStatus === "ready"
          ? "Moderation operations can be captured from Discord Audit Log."
          : "View Audit Log permission is required for Moderation Ops."
        : "Moderation Ops is available on Pro and Business.",
      action: limits.moderationOps && guild.integrationHealth?.auditLogStatus !== "ready" ? "Grant View Audit Log and run /setup." : undefined,
      weight: limits.moderationOps ? 1 : 0,
    },
    {
      id: "audit_backfill",
      label: "Audit backfill",
      status: limits.moderationOps
        ? auditBackfilled || auditLogEvents > 0
          ? "ready"
          : "watch"
        : "locked",
      detail: limits.moderationOps
        ? auditBackfilled
          ? "Recent Audit Log backfill has completed."
          : auditLogEvents > 0
            ? "Audit rows are already available."
            : "No Audit Log backfill result has been recorded."
        : "Audit Log backfill is available on Pro and Business.",
      action: limits.moderationOps && !auditBackfilled && auditLogEvents === 0 ? "Run /backfill audit-logs." : undefined,
      weight: 0,
    },
    {
      id: "daily_rollups",
      label: "Daily rollups",
      status: dailyRollupFailed ? "action" : dailyRollupReady ? "ready" : "watch",
      detail: dailyRollupFailed
        ? `Daily rollup rebuild failed at ${recentDailyRollup.createdAt.toLocaleString("ja-JP")}.`
        : dailyMetricRows > 0
          ? `${dailyMetricRows.toLocaleString("ja-JP")} daily metric rows are available.`
          : "No daily metric rows are available yet.",
      action: dailyRollupReady && !dailyRollupFailed ? undefined : "Run /backfill daily-rollups or pnpm rollups:rebuild.",
      weight: eventTotal > 0 ? 1 : 0,
    },
    {
      id: "discord_delivery",
      label: "Discord delivery",
      status: limits.anomalyAlerts
        ? guild.config?.insightChannelId
          ? "ready"
          : "watch"
        : "locked",
      detail: limits.anomalyAlerts
        ? guild.config?.insightChannelId
          ? "Insight, anomaly, digest, and brief messages have a delivery channel."
          : "Alerts, digests, and briefs need a Discord channel ID."
        : "Discord alert delivery is available on Pro and Business.",
      action: limits.anomalyAlerts && !guild.config?.insightChannelId ? "Set an insights channel in Settings or /digest set-channel." : undefined,
      weight: limits.anomalyAlerts ? 1 : 0,
    },
    {
      id: "dashboard_sharing",
      label: "Team access",
      status: allowedRoleIds.length > 0 ? "ready" : "watch",
      detail:
        allowedRoleIds.length > 0
          ? `${allowedRoleIds.length.toLocaleString("ja-JP")} Discord roles can view the dashboard.`
          : "No dashboard sharing roles are configured.",
      action: allowedRoleIds.length > 0 ? undefined : "Add trusted operations roles in Settings or /access add-role.",
      weight: 0,
    },
    {
      id: "stat_counters",
      label: "Stat counters",
      status: limits.statCounters ? (counterCount > 0 ? "ready" : "watch") : "locked",
      detail: limits.statCounters
        ? counterCount > 0
          ? `${counterCount.toLocaleString("ja-JP")} Discord channel counters are configured.`
          : "No Discord stat counters are configured."
        : "Stat counters are available on Pro and Business.",
      action: limits.statCounters && counterCount === 0 ? "Configure counters in the dashboard or /counters set." : undefined,
      weight: 0,
    },
    {
      id: "kpi_targets",
      label: "KPI targets",
      status: limits.kpiTargets ? (targetCount > 0 ? "ready" : "watch") : "locked",
      detail: limits.kpiTargets
        ? targetCount > 0
          ? `${targetCount.toLocaleString("ja-JP")} operational KPI targets are configured.`
          : "No operational KPI targets are configured."
        : "KPI targets are available on Pro and Business.",
      action: limits.kpiTargets && targetCount === 0 ? "Set targets in the dashboard or /targets set." : undefined,
      weight: 0,
    },
    {
      id: "custom_monitors",
      label: "Custom monitors",
      status: limits.customMonitors ? (customMonitorCount > 0 ? "ready" : "watch") : "locked",
      detail: limits.customMonitors
        ? customMonitorCount > 0
          ? `${customMonitorCount.toLocaleString("ja-JP")} custom monitors are active.`
          : "No custom alert monitors are configured."
        : "Custom monitors are available on Pro and Business.",
      action: limits.customMonitors && customMonitorCount === 0 ? "Create monitors in the dashboard or /monitor set." : undefined,
      weight: 0,
    },
    {
      id: "report_snapshots",
      label: "Report snapshots",
      status: limits.reportSnapshots ? (snapshotCount > 0 ? "ready" : "watch") : "locked",
      detail: limits.reportSnapshots
        ? snapshotCount > 0
          ? `${snapshotCount.toLocaleString("ja-JP")} report snapshots are saved.`
          : "No report snapshots are saved yet."
        : "Report snapshots are available on Pro and Business.",
      action: limits.reportSnapshots && snapshotCount === 0 ? "Save a snapshot in the dashboard or /snapshot create." : undefined,
      weight: 0,
    },
    {
      id: "saved_views",
      label: "Saved views",
      status: limits.savedViews ? (savedViewCount > 0 ? "ready" : "watch") : "locked",
      detail: limits.savedViews
        ? savedViewCount > 0
          ? `${savedViewCount.toLocaleString("ja-JP")} dashboard views are saved.`
          : "No dashboard views are saved yet."
        : "Saved views are available on Pro and Business.",
      action: limits.savedViews && savedViewCount === 0 ? "Save a dashboard view in the WebApp or /view save." : undefined,
      weight: 0,
    },
    {
      id: "annotations",
      label: "Operational annotations",
      status: limits.annotations ? (annotationCount > 0 ? "ready" : "watch") : "locked",
      detail: limits.annotations
        ? annotationCount > 0
          ? `${annotationCount.toLocaleString("ja-JP")} operating notes are attached to the timeline.`
          : "No timeline annotations are saved yet."
        : "Operational annotations are available on Pro and Business.",
      action: limits.annotations && annotationCount === 0 ? "Add launch, incident, event, or moderation notes in the dashboard or /annotation add." : undefined,
      weight: 0,
    },
    {
      id: "invite_campaigns",
      label: "Invite campaigns",
      status: limits.inviteCampaigns ? (inviteCampaignCount > 0 ? "ready" : "watch") : "locked",
      detail: limits.inviteCampaigns
        ? inviteCampaignCount > 0
          ? `${inviteCampaignCount.toLocaleString("ja-JP")} invite campaigns are configured.`
          : "No invite campaigns are configured yet."
        : "Invite campaigns are available on Pro and Business.",
      action: limits.inviteCampaigns && inviteCampaignCount === 0 ? "Group invite codes into campaign launches in Acquisition or /campaign create." : undefined,
      weight: 0,
    },
    {
      id: "channel_controls",
      label: "Channel controls",
      status: ignoredChannelIds.length > 0 ? "ready" : "watch",
      detail:
        ignoredChannelIds.length > 0
          ? `${ignoredChannelIds.length.toLocaleString("ja-JP")} noisy channels are excluded from analytics.`
          : "No ignored channels are configured.",
      action: ignoredChannelIds.length > 0 ? undefined : "Exclude bot, log, and private channels from Settings.",
      weight: 0,
    },
  ];

  return buildReadiness(guildId, plan, items);
}

function buildReadiness(guildId: string, plan: GuildPlan, items: SetupReadinessItem[]): GuildSetupReadiness {
  const scoredItems = items.filter((item) => item.weight > 0);
  const readyWeight = scoredItems
    .filter((item) => item.status === "ready")
    .reduce((sum, item) => sum + item.weight, 0);
  const totalWeight = scoredItems.reduce((sum, item) => sum + item.weight, 0);
  const score = totalWeight > 0 ? Math.round((readyWeight / totalWeight) * 100) : 0;
  const actionItems = items.filter((item) => item.status === "action" || item.status === "watch");

  return {
    guildId,
    plan,
    score,
    readyWeight,
    totalWeight,
    readyItems: items.filter((item) => item.status === "ready").length,
    totalItems: items.length,
    items,
    actionItems,
  };
}
