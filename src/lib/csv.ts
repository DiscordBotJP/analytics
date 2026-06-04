import type { GuildAnalytics } from "@/lib/analytics";
import type { ComparisonMetric } from "@/lib/analytics";

export const EXPORT_KINDS = ["daily", "channels", "retention", "invites", "roles", "moderation", "weekly"] as const;

export type ExportKind = (typeof EXPORT_KINDS)[number];

export const EXPORT_KIND_LABELS: Record<ExportKind, string> = {
  daily: "Daily activity",
  channels: "Channel mix",
  retention: "Retention cohorts",
  invites: "Invite acquisition",
  roles: "Role segments",
  moderation: "Moderation ops",
  weekly: "Weekly change",
};

export function isExportKind(value: string | null | undefined): value is ExportKind {
  return EXPORT_KINDS.includes(value as ExportKind);
}

export function exportRowCount(analytics: GuildAnalytics, kind: ExportKind) {
  if (kind === "channels") return analytics.channels.length;
  if (kind === "retention") return analytics.retention.length;
  if (kind === "invites") return analytics.acquisition.length;
  if (kind === "roles") return analytics.roles.length;
  if (kind === "moderation") return analytics.moderation.actions.length;
  if (kind === "weekly") return 5;
  return analytics.daily.length;
}

export function analyticsToCsv(analytics: GuildAnalytics, kind: ExportKind) {
  if (kind === "channels") {
    return rowsToCsv(
      ["channel_id", "channel_name", "messages", "active_members", "voice_hours"],
      analytics.channels.map((channel) => [
        channel.id,
        channel.name,
        channel.messages,
        channel.activeMembers,
        channel.voiceHours,
      ]),
    );
  }

  if (kind === "retention") {
    return rowsToCsv(
      ["cohort", "cohort_week_start", "joined", "activated_pct", "day1_retention_pct", "day7_retention_pct"],
      analytics.retention.map((cohort) => [
        cohort.label,
        cohort.weekStart,
        cohort.joined,
        cohort.activated,
        cohort.day1,
        cohort.day7,
      ]),
    );
  }

  if (kind === "invites") {
    return rowsToCsv(
      [
        "invite_code",
        "campaign_name",
        "campaign_source",
        "campaign_owner",
        "inviter_id",
        "channel_id",
        "joins",
        "activated",
        "retained_d7",
        "activation_rate_pct",
        "d7_retention_pct",
        "current_uses",
      ],
      analytics.acquisition.map((invite) => [
        invite.code,
        invite.campaignName ?? "",
        invite.campaignSource ?? "",
        invite.campaignOwner ?? "",
        invite.inviterId ?? "",
        invite.channelId ?? "",
        invite.joins,
        invite.activated,
        invite.retainedD7,
        invite.activationRate,
        invite.d7Retention,
        invite.currentUses,
      ]),
    );
  }

  if (kind === "roles") {
    return rowsToCsv(
      [
        "role_id",
        "role_name",
        "members",
        "active_members",
        "messages",
        "voice_hours",
        "activation_rate_pct",
        "d7_retention_pct",
      ],
      analytics.roles.map((role) => [
        role.id,
        role.name,
        role.members,
        role.activeMembers,
        role.messages,
        role.voiceHours,
        role.activationRate,
        role.d7Retention,
      ]),
    );
  }

  if (kind === "moderation") {
    return rowsToCsv(
      ["action_type", "count", "reasoned", "reason_rate_pct", "latest_at"],
      analytics.moderation.actions.map((action) => [
        action.actionType,
        action.count,
        action.reasoned,
        action.reasonRate,
        action.latestAt,
      ]),
    );
  }

  if (kind === "weekly") {
    const rows: Array<[string, ComparisonMetric]> = [
      ["messages", analytics.weeklyComparison.messages],
      ["active_member_days", analytics.weeklyComparison.activeMembers],
      ["voice_hours", analytics.weeklyComparison.voiceHours],
      ["joins", analytics.weeklyComparison.joins],
      ["moderation_actions", analytics.weeklyComparison.moderationActions],
    ];

    return rowsToCsv(
      ["metric", "current_7d", "previous_7d", "delta", "change_pct"],
      rows.map(([metric, value]) => [
        metric,
        value.current,
        value.previous,
        value.delta,
        value.changePct ?? "",
      ]),
    );
  }

  return rowsToCsv(
    ["date", "messages", "active_members", "voice_hours", "joins", "leaves", "moderation_actions"],
    analytics.daily.map((point) => [
      point.date,
      point.messages,
      point.activeMembers,
      Number(point.voiceHours.toFixed(2)),
      point.joins,
      point.leaves,
      point.moderationActions,
    ]),
  );
}

function rowsToCsv(headers: string[], rows: Array<Array<string | number>>) {
  return [headers, ...rows].map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

function escapeCsvCell(value: string | number) {
  const cell = String(value);
  if (!/[",\n]/.test(cell)) return cell;
  return `"${cell.replaceAll('"', '""')}"`;
}
