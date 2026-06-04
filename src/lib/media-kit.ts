import type { GuildAnalytics } from "@/lib/analytics";
import { getGuildAnalytics } from "@/lib/analytics";
import { compactNumber, formatHours, percent } from "@/lib/utils";

export type MediaKitTone = "strong" | "watch" | "neutral";

export type MediaKitMetric = {
  label: string;
  value: string;
  detail: string;
  tone: MediaKitTone;
};

export type MediaKitHighlight = {
  title: string;
  detail: string;
  tone: MediaKitTone;
};

export type MediaKitChannel = {
  id: string;
  name: string;
  messages: number;
  activeMembers: number;
  voiceHours: number;
};

export type MediaKitAcquisition = {
  label: string;
  joins: number;
  activationRate: number;
  d7Retention: number;
  detail: string;
};

export type CommunityMediaKit = {
  guild: GuildAnalytics["guild"];
  allowed: boolean;
  generatedAt: string;
  windowDays: number;
  headline: string;
  summary: string;
  audience: {
    members: number;
    activeMembers: number;
    activeShare: number;
    averageMessagesPerDay: number;
    averageVoiceHoursPerDay: number;
  };
  metrics: MediaKitMetric[];
  highlights: MediaKitHighlight[];
  sponsorAngles: string[];
  topChannels: MediaKitChannel[];
  topAcquisition: MediaKitAcquisition | null;
  peakActivity: {
    label: string;
    messages: number;
    activeMembers: number;
  } | null;
  disclosures: string[];
};

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export async function getGuildMediaKit(guildId: string, requestedDays = 30) {
  const analytics = await getGuildAnalytics(guildId, requestedDays);
  return analytics ? buildCommunityMediaKit(analytics) : null;
}

export function buildCommunityMediaKit(analytics: GuildAnalytics): CommunityMediaKit {
  const allowed = analytics.planLimits.mediaKit;
  const members = analytics.guild.memberCountEstimate;
  const activeMembers = analytics.totals.activeMembers;
  const activeShare = members > 0 ? Math.round((activeMembers / members) * 100) : 0;
  const averageMessagesPerDay = Math.round(analytics.totals.messages / Math.max(1, analytics.windowDays));
  const averageVoiceHoursPerDay = roundOne(analytics.totals.voiceSeconds / 3600 / Math.max(1, analytics.windowDays));
  const peakActivity = getPeakActivity(analytics);
  const topChannels = analytics.channels.slice(0, 5).map((channel) => ({
    id: channel.id,
    name: channel.name,
    messages: channel.messages,
    activeMembers: channel.activeMembers,
    voiceHours: channel.voiceHours,
  }));
  const topAcquisition = getTopAcquisition(analytics);

  const lockedSummary =
    "Community Media Kit is available on Pro and Business. Upgrade to turn Discord activity, retention, voice, and acquisition quality into a sponsor-ready operating summary.";

  if (!allowed) {
    return {
      guild: analytics.guild,
      allowed,
      generatedAt: new Date().toISOString(),
      windowDays: analytics.windowDays,
      headline: "Community Media Kit is available on Pro and Business.",
      summary: lockedSummary,
      audience: {
        members,
        activeMembers,
        activeShare,
        averageMessagesPerDay,
        averageVoiceHoursPerDay,
      },
      metrics: [],
      highlights: [],
      sponsorAngles: [],
      topChannels,
      topAcquisition,
      peakActivity,
      disclosures: baseDisclosures(analytics),
    };
  }

  const metrics: MediaKitMetric[] = [
    {
      label: "Audience",
      value: compactNumber(members),
      detail: `${compactNumber(activeMembers)} active members in the last ${analytics.windowDays} days`,
      tone: activeShare >= 30 ? "strong" : activeShare >= 15 ? "watch" : "neutral",
    },
    {
      label: "Communicator share",
      value: percent(activeShare),
      detail: "Active members as a share of the current member estimate",
      tone: activeShare >= 30 ? "strong" : activeShare >= 15 ? "watch" : "neutral",
    },
    {
      label: "Message pace",
      value: compactNumber(averageMessagesPerDay),
      detail: `${compactNumber(analytics.totals.messages)} metadata-only message events in window`,
      tone: averageMessagesPerDay >= 100 ? "strong" : averageMessagesPerDay >= 25 ? "watch" : "neutral",
    },
    {
      label: "Voice depth",
      value: `${averageVoiceHoursPerDay}h/day`,
      detail: `${formatHours(analytics.totals.voiceSeconds)} total voice activity`,
      tone: averageVoiceHoursPerDay >= 10 ? "strong" : averageVoiceHoursPerDay >= 2 ? "watch" : "neutral",
    },
    {
      label: "Activation",
      value: percent(analytics.totals.activationRate),
      detail: `${compactNumber(analytics.onboarding.activated)} activated of ${compactNumber(analytics.onboarding.joined)} joined`,
      tone: analytics.totals.activationRate >= 45 ? "strong" : analytics.totals.activationRate >= 25 ? "watch" : "neutral",
    },
    {
      label: "D7 retention",
      value: percent(analytics.totals.d7Retention),
      detail: "New members who returned after day 7",
      tone: analytics.totals.d7Retention >= 35 ? "strong" : analytics.totals.d7Retention >= 20 ? "watch" : "neutral",
    },
  ];

  return {
    guild: analytics.guild,
    allowed,
    generatedAt: new Date().toISOString(),
    windowDays: analytics.windowDays,
    headline: mediaKitHeadline(analytics, activeShare),
    summary: mediaKitSummary(analytics, activeShare, averageMessagesPerDay, averageVoiceHoursPerDay),
    audience: {
      members,
      activeMembers,
      activeShare,
      averageMessagesPerDay,
      averageVoiceHoursPerDay,
    },
    metrics,
    highlights: buildHighlights(analytics, activeShare, peakActivity, topAcquisition),
    sponsorAngles: buildSponsorAngles(analytics, peakActivity, topChannels, topAcquisition),
    topChannels,
    topAcquisition,
    peakActivity,
    disclosures: baseDisclosures(analytics),
  };
}

function mediaKitHeadline(analytics: GuildAnalytics, activeShare: number) {
  if (analytics.healthScore >= 80 && activeShare >= 30) {
    return `${analytics.guild.name} is a high-signal Discord community with strong active reach.`;
  }
  if (analytics.totals.d7Retention >= 35) {
    return `${analytics.guild.name} shows sponsor-ready retention and community depth.`;
  }
  if (analytics.totals.messages > 0 || analytics.totals.voiceSeconds > 0) {
    return `${analytics.guild.name} has measurable Discord activity and a clear operating baseline.`;
  }
  return `${analytics.guild.name} media kit is ready once more activity data is collected.`;
}

function mediaKitSummary(
  analytics: GuildAnalytics,
  activeShare: number,
  averageMessagesPerDay: number,
  averageVoiceHoursPerDay: number,
) {
  return [
    `${compactNumber(analytics.guild.memberCountEstimate)} members`,
    `${percent(activeShare)} communicator share`,
    `${compactNumber(averageMessagesPerDay)} messages/day`,
    `${averageVoiceHoursPerDay}h voice/day`,
    `Health ${analytics.healthScore}/100`,
  ].join(" · ");
}

function buildHighlights(
  analytics: GuildAnalytics,
  activeShare: number,
  peakActivity: CommunityMediaKit["peakActivity"],
  topAcquisition: MediaKitAcquisition | null,
): MediaKitHighlight[] {
  const highlights: MediaKitHighlight[] = [
    {
      title: "Metadata-first measurement",
      detail: "Message content is not stored; the report uses activity, voice, retention, invite, role, and moderation metadata.",
      tone: "strong",
    },
  ];

  if (activeShare >= 30) {
    highlights.push({
      title: "Healthy active reach",
      detail: `${percent(activeShare)} of estimated members were active in the selected ${analytics.windowDays}d window.`,
      tone: "strong",
    });
  } else if (activeShare > 0) {
    highlights.push({
      title: "Reach baseline established",
      detail: `${compactNumber(analytics.totals.activeMembers)} active members give operators a measurable activation baseline.`,
      tone: "watch",
    });
  }

  if (analytics.totals.d7Retention >= 35) {
    highlights.push({
      title: "Retention proof",
      detail: `D7 retention is ${percent(analytics.totals.d7Retention)}, showing new members return after onboarding.`,
      tone: "strong",
    });
  } else if (analytics.onboarding.joined > 0) {
    highlights.push({
      title: "Retention opportunity",
      detail: `D7 retention is ${percent(analytics.totals.d7Retention)}; onboarding experiments can be measured from here.`,
      tone: "watch",
    });
  }

  if (peakActivity) {
    highlights.push({
      title: "Activation timing",
      detail: `${peakActivity.label} is the strongest observed activity window with ${compactNumber(peakActivity.messages)} messages.`,
      tone: "strong",
    });
  }

  if (topAcquisition) {
    highlights.push({
      title: "Acquisition quality",
      detail: `${topAcquisition.label} produced ${compactNumber(topAcquisition.joins)} joins with ${percent(topAcquisition.activationRate)} activation.`,
      tone: topAcquisition.activationRate >= 35 ? "strong" : "watch",
    });
  }

  return highlights.slice(0, 6);
}

function buildSponsorAngles(
  analytics: GuildAnalytics,
  peakActivity: CommunityMediaKit["peakActivity"],
  topChannels: MediaKitChannel[],
  topAcquisition: MediaKitAcquisition | null,
) {
  const angles = [
    "Use this report as a monthly proof pack for sponsors, creators, partners, or internal community reviews.",
  ];

  const topChannel = topChannels[0];
  if (topChannel) {
    angles.push(`#${topChannel.name} is the strongest placement candidate with ${compactNumber(topChannel.messages)} messages and ${compactNumber(topChannel.activeMembers)} active members.`);
  }

  if (peakActivity) {
    angles.push(`Schedule announcements or partner drops around ${peakActivity.label}, the strongest observed activity slot.`);
  }

  if (analytics.totals.voiceSeconds > 0) {
    angles.push(`Voice programming is measurable: ${formatHours(analytics.totals.voiceSeconds)} of voice activity can support events, AMAs, or live watch parties.`);
  }

  if (topAcquisition) {
    angles.push(`Double down on ${topAcquisition.label}; it is the best observed acquisition source by activated joins.`);
  }

  return angles.slice(0, 5);
}

function getTopAcquisition(analytics: GuildAnalytics): MediaKitAcquisition | null {
  const sorted = [...analytics.acquisition]
    .filter((item) => item.joins > 0)
    .sort((left, right) => {
      const leftScore = left.activated * 3 + left.retainedD7 * 4 + left.joins;
      const rightScore = right.activated * 3 + right.retainedD7 * 4 + right.joins;
      return rightScore - leftScore;
    });
  const top = sorted[0];
  if (!top) return null;

  const label = top.campaignName ? `Campaign ${top.campaignName}` : `Invite ${top.code}`;
  return {
    label,
    joins: top.joins,
    activationRate: top.activationRate,
    d7Retention: top.d7Retention,
    detail: [
      top.campaignSource ? `source ${top.campaignSource}` : null,
      top.campaignOwner ? `owner ${top.campaignOwner}` : null,
      top.inviterId ? `inviter ${top.inviterId}` : null,
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

function getPeakActivity(analytics: GuildAnalytics): CommunityMediaKit["peakActivity"] {
  const peak = [...analytics.heatmap].sort((left, right) => right.messages - left.messages)[0];
  if (!peak || peak.messages === 0) return null;
  return {
    label: `${DAY_LABELS[peak.dayIndex] ?? peak.day} ${String(peak.hour).padStart(2, "0")}:00`,
    messages: peak.messages,
    activeMembers: peak.activeMembers,
  };
}

function baseDisclosures(analytics: GuildAnalytics) {
  return [
    `${analytics.windowDays}d reporting window; history is capped by the current plan.`,
    "Message content is not stored or shown in the media kit.",
    "Retention and invite quality depend on member events, invite sync, and available Discord permissions.",
  ];
}

function roundOne(value: number) {
  return Math.round(value * 10) / 10;
}
