import type { GuildAnalytics, InviteAcquisitionPoint, RoleSegmentPoint } from "@/lib/analytics";
import { compactNumber, percent } from "@/lib/utils";

export type PlaybookPriority = "critical" | "high" | "medium";
export type PlaybookCategory = "activation" | "retention" | "acquisition" | "channels" | "moderation" | "operations";

export type PlaybookStep = {
  label: string;
  detail: string;
};

export type GrowthPlaybook = {
  id: string;
  title: string;
  category: PlaybookCategory;
  priority: PlaybookPriority;
  impact: string;
  evidence: string[];
  steps: PlaybookStep[];
  metric: string;
  target: string;
  ownerHint: string;
  botCommandHint?: string;
  href?: string;
};

type RankedPlaybook = GrowthPlaybook & { score: number };

const PRIORITY_SCORE: Record<PlaybookPriority, number> = {
  critical: 300,
  high: 200,
  medium: 100,
};

export const PLAYBOOK_CATEGORY_LABELS: Record<PlaybookCategory, string> = {
  activation: "Activation",
  retention: "Retention",
  acquisition: "Acquisition",
  channels: "Channels",
  moderation: "Moderation",
  operations: "Operations",
};

export function generateGuildPlaybooks(analytics: GuildAnalytics): GrowthPlaybook[] {
  if (!analytics.planLimits.playbooks) return [];

  const playbooks: RankedPlaybook[] = [];
  const guildHref = `/guild/${analytics.guild.id}`;
  const onboarding = analytics.onboarding;
  const silentShare = share(onboarding.silent, onboarding.joined);

  if (onboarding.joined >= 5 && onboarding.activationRate < 50) {
    const priority = onboarding.activationRate < 30 ? "critical" : "high";
    add(playbooks, {
      id: "repair-first-action-path",
      title: "Repair the first-action path",
      category: "activation",
      priority,
      impact: "More new members reach a first message or voice session before they disappear.",
      evidence: [
        `${compactNumber(onboarding.joined)} joined, ${compactNumber(onboarding.activated)} activated (${percent(onboarding.activationRate)}).`,
        `${compactNumber(onboarding.silent)} newcomers stayed silent (${percent(silentShare)}).`,
        `Median time to first action: ${onboarding.medianTimeToFirstActionHours === null ? "not enough data" : `${onboarding.medianTimeToFirstActionHours}h`}.`,
      ],
      steps: [
        {
          label: "Shorten the route",
          detail: "Make one welcome message point to one first-action channel such as introductions, questions, or today's topic.",
        },
        {
          label: "Assign first replies",
          detail: "Give moderators or ambassadors a 24-hour response rotation for first posts from new members.",
        },
        {
          label: "Measure the next cohort",
          detail: "Compare activation and D7 retention on the newest weekly cohort after the change.",
        },
      ],
      metric: `Activation ${percent(onboarding.activationRate)}`,
      target: "Raise onboarding activation to 55%+.",
      ownerHint: "Community lead and welcome-team owner",
      botCommandHint: "Use /cohort start:<YYYY-MM-DD> after the next weekly cohort closes.",
      href: `${guildHref}#retention`,
    }, onboarding.joined + (50 - onboarding.activationRate));
  }

  if (onboarding.joined >= 10 && silentShare >= 40) {
    const priority = silentShare >= 60 ? "critical" : "high";
    add(playbooks, {
      id: "reduce-silent-newcomers",
      title: "Reduce silent newcomers",
      category: "activation",
      priority,
      impact: "Turn passive joins into measurable participation without storing message content.",
      evidence: [
        `${compactNumber(onboarding.silent)} of ${compactNumber(onboarding.joined)} newcomers had no first message or voice action.`,
        `Silent share is ${percent(silentShare)} in the current onboarding window.`,
      ],
      steps: [
        {
          label: "Create a low-pressure prompt",
          detail: "Use a daily question, poll, or role picker that can be answered in under one minute.",
        },
        {
          label: "Route by intent",
          detail: "Send newcomers to a channel that matches the invite promise rather than a generic lobby.",
        },
        {
          label: "Watch first-action timing",
          detail: "If median time remains high, move the prompt closer to the join path.",
        },
      ],
      metric: `Silent share ${percent(silentShare)}`,
      target: "Bring silent share below 30%.",
      ownerHint: "Onboarding owner",
      href: `${guildHref}#retention`,
    }, silentShare + onboarding.joined / 2);
  }

  if (analytics.totals.joins >= 5 && analytics.totals.d7Retention < 35) {
    const priority = analytics.totals.d7Retention < 20 ? "critical" : "high";
    add(playbooks, {
      id: "raise-d7-retention",
      title: "Raise D7 retention",
      category: "retention",
      priority,
      impact: "Keep newly joined members returning after the first week instead of optimizing only for joins.",
      evidence: [
        `D1 retention is ${percent(analytics.totals.d1Retention)} and D7 retention is ${percent(analytics.totals.d7Retention)}.`,
        `${compactNumber(analytics.totals.joins)} joins are in the current analysis window.`,
      ],
      steps: [
        {
          label: "Add a day-two touchpoint",
          detail: "Schedule a follow-up prompt, event reminder, or mentor reply around 24 to 48 hours after join.",
        },
        {
          label: "Review weak cohorts",
          detail: "Open the latest cohort and compare invite, first-action channel, and role context.",
        },
        {
          label: "Snapshot the baseline",
          detail: "Save a report snapshot before the retention experiment so the next review has a clean comparison.",
        },
      ],
      metric: `D7 retention ${percent(analytics.totals.d7Retention)}`,
      target: "Reach 35%+ D7 retention, then set a KPI target.",
      ownerHint: "Growth and event owner",
      botCommandHint: "Use /snapshot create before changing the onboarding flow.",
      href: `${guildHref}#retention`,
    }, 40 + (35 - analytics.totals.d7Retention));
  }

  const weakInvite = weakestInvite(analytics.acquisition);
  if (weakInvite) {
    const label = weakInvite.campaignName ?? `Invite ${weakInvite.code}`;
    const priority = weakInvite.joins >= 10 || weakInvite.activationRate < 30 ? "high" : "medium";
    add(playbooks, {
      id: `fix-acquisition-${weakInvite.campaignId ?? weakInvite.code}`,
      title: `Fix acquisition quality for ${label}`,
      category: "acquisition",
      priority,
      impact: "Spend attention on invite sources that create active members, not just joins.",
      evidence: [
        `${compactNumber(weakInvite.joins)} joins, ${percent(weakInvite.activationRate)} activation, ${percent(weakInvite.d7Retention)} D7 retention.`,
        weakInvite.campaignSource ? `Campaign source: ${weakInvite.campaignSource}.` : `Invite code: ${weakInvite.code}.`,
        weakInvite.campaignOwner ? `Owner: ${weakInvite.campaignOwner}.` : "No campaign owner recorded.",
      ],
      steps: [
        {
          label: "Check expectation match",
          detail: "Compare the campaign promise with the first channels and roles newcomers actually see.",
        },
        {
          label: "Route or pause",
          detail: "If quality stays low, redirect the invite to a clearer landing channel or pause that source.",
        },
        {
          label: "Compare against winners",
          detail: "Use high-retention invite codes as the template for copy, channel routing, and follow-up timing.",
        },
      ],
      metric: `${label}: ${percent(weakInvite.activationRate)} activation`,
      target: "Lift this source above 45% activation and 30% D7 retention.",
      ownerHint: weakInvite.campaignOwner ?? "Campaign owner",
      botCommandHint: weakInvite.campaignName ? `/campaign show campaign:${weakInvite.campaignName}` : "/campaign list",
      href: weakInvite.campaignId ? `${guildHref}/campaigns/${weakInvite.campaignId}` : `${guildHref}#acquisition`,
    }, weakInvite.joins * 2 + Math.max(0, 45 - weakInvite.activationRate));
  }

  const totalChannelMessages = analytics.channels.reduce((sum, channel) => sum + channel.messages, 0);
  const topChannel = analytics.channels[0];
  const topChannelShare = topChannel ? share(topChannel.messages, totalChannelMessages) : 0;
  if (topChannel && analytics.channels.length >= 2 && totalChannelMessages >= 50 && topChannelShare >= 62) {
    const priority = topChannelShare >= 80 ? "high" : "medium";
    add(playbooks, {
      id: `rebalance-channel-mix-${topChannel.id}`,
      title: "Rebalance channel mix",
      category: "channels",
      priority,
      impact: "Make the community easier to scan and reduce dependency on one conversation stream.",
      evidence: [
        `#${topChannel.name} carries ${percent(topChannelShare)} of tracked channel messages.`,
        `${compactNumber(totalChannelMessages)} channel messages are in the current window.`,
      ],
      steps: [
        {
          label: "Split recurring themes",
          detail: "Move repeat topics into two or three clearly named channels and pin the routing rule.",
        },
        {
          label: "Protect signal",
          detail: "Exclude bot, log, or private-noise channels from analytics if they are inflating the top channel.",
        },
        {
          label: "Seed the new paths",
          detail: "Ask moderators to start one quality thread in each target channel during the next week.",
        },
      ],
      metric: `Top channel share ${percent(topChannelShare)}`,
      target: "Bring the top tracked channel below 55% of messages.",
      ownerHint: "Community operations owner",
      href: analytics.planLimits.drilldowns ? `${guildHref}/channels/${topChannel.id}` : `${guildHref}#channels`,
    }, topChannelShare);
  }

  const weakRole = weakestRole(analytics.roles);
  if (analytics.planLimits.roleSegments && weakRole) {
    const priority = weakRole.members >= 25 || weakRole.activationRate < 30 ? "high" : "medium";
    add(playbooks, {
      id: `repair-role-segment-${weakRole.id}`,
      title: `Repair the ${weakRole.name} role segment`,
      category: "operations",
      priority,
      impact: "Turn a large but underactive role into a targeted operating segment.",
      evidence: [
        `${compactNumber(weakRole.members)} members, ${compactNumber(weakRole.activeMembers)} active members.`,
        `${percent(weakRole.activationRate)} activation and ${percent(weakRole.d7Retention)} D7 retention.`,
      ],
      steps: [
        {
          label: "Clarify the role promise",
          detail: "Make sure the role grants visible channels, clear expectations, and a next action.",
        },
        {
          label: "Run one role-specific prompt",
          detail: "Target this role with a prompt or event that fits why members selected or received it.",
        },
        {
          label: "Compare next week",
          detail: "Review activation and D7 retention for the segment after one operating cycle.",
        },
      ],
      metric: `${weakRole.name} activation ${percent(weakRole.activationRate)}`,
      target: "Raise the segment above 45% activation.",
      ownerHint: "Role or program owner",
      href: `${guildHref}#roles`,
    }, weakRole.members + Math.max(0, 45 - weakRole.activationRate));
  }

  const messageDrop = analytics.weeklyComparison.messages.changePct;
  if (
    analytics.planLimits.weeklyComparison &&
    messageDrop !== null &&
    analytics.weeklyComparison.messages.previous >= 30 &&
    messageDrop <= -30
  ) {
    const priority = messageDrop <= -50 ? "high" : "medium";
    add(playbooks, {
      id: "recover-weekly-message-drop",
      title: "Recover the weekly activity drop",
      category: "operations",
      priority,
      impact: "Catch demand changes, event gaps, or moderator absence before they become a retention problem.",
      evidence: [
        `Messages changed ${formatSignedPercent(messageDrop)} week over week.`,
        `Current week: ${compactNumber(analytics.weeklyComparison.messages.current)}; previous week: ${compactNumber(analytics.weeklyComparison.messages.previous)}.`,
      ],
      steps: [
        {
          label: "Check calendar gaps",
          detail: "Look for missing events, campaigns, releases, or moderator availability compared with last week.",
        },
        {
          label: "Use the top channel",
          detail: "Restart the strongest channel with one concrete question, announcement, or office-hour prompt.",
        },
        {
          label: "Annotate the cause",
          detail: "Add an operational annotation so the next weekly comparison has context.",
        },
      ],
      metric: `Messages ${formatSignedPercent(messageDrop)} WoW`,
      target: "Recover to at least 90% of the previous weekly message volume.",
      ownerHint: "Community operations owner",
      botCommandHint: "/annotation add",
      href: `${guildHref}#activity`,
    }, Math.abs(messageDrop));
  }

  if (analytics.planLimits.moderationOps && analytics.totals.moderationActions >= 5 && analytics.moderation.reasonRate < 70) {
    const priority = analytics.moderation.highRiskActions >= 10 || analytics.moderation.reasonRate < 45 ? "high" : "medium";
    add(playbooks, {
      id: "raise-moderation-reason-coverage",
      title: "Raise moderation reason coverage",
      category: "moderation",
      priority,
      impact: "Improve auditability for bans, kicks, timeouts, role changes, and escalation review.",
      evidence: [
        `${compactNumber(analytics.totals.moderationActions)} moderation actions in the current window.`,
        `Reason coverage is ${percent(analytics.moderation.reasonRate)}; high-risk actions: ${compactNumber(analytics.moderation.highRiskActions)}.`,
      ],
      steps: [
        {
          label: "Set a reason rule",
          detail: "Require a short reason for high-risk actions and document the minimum reason format.",
        },
        {
          label: "Review moderator load",
          detail: "Look for one overloaded moderator or automation source that is skipping reasons.",
        },
        {
          label: "Set a KPI target",
          detail: "Track moderation reason coverage as an operating KPI for the next review cycle.",
        },
      ],
      metric: `Reason coverage ${percent(analytics.moderation.reasonRate)}`,
      target: "Reach 80%+ reason coverage for moderation actions.",
      ownerHint: "Trust and safety lead",
      botCommandHint: "/targets set metric:moderation_reason_rate",
      href: `${guildHref}#moderation`,
    }, analytics.totals.moderationActions + (70 - analytics.moderation.reasonRate));
  }

  if (playbooks.length === 0) {
    add(playbooks, {
      id: "scale-working-loops",
      title: "Scale the working loops",
      category: "operations",
      priority: "medium",
      impact: "Turn healthy activity into a repeatable operating cadence before the next growth push.",
      evidence: [
        `Health score is ${analytics.healthScore}/100.`,
        `Activation is ${percent(analytics.totals.activationRate)} and D7 retention is ${percent(analytics.totals.d7Retention)}.`,
        analytics.channels[0] ? `Top channel is #${analytics.channels[0].name}.` : "Channel activity is still collecting.",
      ],
      steps: [
        {
          label: "Save the baseline",
          detail: "Create a report snapshot before the next campaign, event, or rule change.",
        },
        {
          label: "Name the winner",
          detail: "Identify the channel, invite, or role segment with the healthiest activation and retention.",
        },
        {
          label: "Repeat deliberately",
          detail: "Run one more cycle of the strongest loop and compare the next weekly change panel.",
        },
      ],
      metric: `Health ${analytics.healthScore}/100`,
      target: "Protect current health while increasing joins or active members.",
      ownerHint: "Community operations owner",
      botCommandHint: "/snapshot create",
      href: guildHref,
    }, 1);
  }

  return playbooks
    .sort((left, right) => right.score - left.score)
    .slice(0, Math.max(0, analytics.planLimits.playbookLimit))
    .map(toGrowthPlaybook);
}

export function playbookPriorityLabel(priority: PlaybookPriority) {
  if (priority === "critical") return "Critical";
  if (priority === "high") return "High";
  return "Medium";
}

export function playbookPriorityColor(priority: PlaybookPriority) {
  if (priority === "critical") return 0xf43f5e;
  if (priority === "high") return 0xf59e0b;
  return 0x2dd4bf;
}

function add(playbooks: RankedPlaybook[], playbook: GrowthPlaybook, score: number) {
  playbooks.push({
    ...playbook,
    score: PRIORITY_SCORE[playbook.priority] + score,
  });
}

function toGrowthPlaybook(playbook: RankedPlaybook): GrowthPlaybook {
  return {
    id: playbook.id,
    title: playbook.title,
    category: playbook.category,
    priority: playbook.priority,
    impact: playbook.impact,
    evidence: playbook.evidence,
    steps: playbook.steps,
    metric: playbook.metric,
    target: playbook.target,
    ownerHint: playbook.ownerHint,
    botCommandHint: playbook.botCommandHint,
    href: playbook.href,
  };
}

function share(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 100);
}

function weakestInvite(invites: InviteAcquisitionPoint[]) {
  return invites
    .filter((invite) => invite.joins >= 3 && (invite.activationRate < 45 || invite.d7Retention < 30))
    .sort((left, right) => inviteWeaknessScore(right) - inviteWeaknessScore(left))[0];
}

function inviteWeaknessScore(invite: InviteAcquisitionPoint) {
  return invite.joins * 2 + Math.max(0, 45 - invite.activationRate) + Math.max(0, 30 - invite.d7Retention);
}

function weakestRole(roles: RoleSegmentPoint[]) {
  return roles
    .filter((role) => role.members >= 10 && (role.activationRate < 45 || role.d7Retention < 30))
    .sort((left, right) => roleWeaknessScore(right) - roleWeaknessScore(left))[0];
}

function roleWeaknessScore(role: RoleSegmentPoint) {
  return role.members + Math.max(0, 45 - role.activationRate) + Math.max(0, 30 - role.d7Retention);
}

function formatSignedPercent(value: number) {
  return `${value > 0 ? "+" : ""}${Math.round(value)}%`;
}
