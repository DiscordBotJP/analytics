import type { SavedDashboardView } from "@prisma/client";
import type { AnalyticsFilters } from "@/lib/analytics-filters";
import {
  analyticsFilterQuery,
  analyticsFiltersToJson,
  hasAnalyticsFilters,
  normalizeAnalyticsFilters,
  parseAnalyticsFiltersJson,
} from "@/lib/analytics-filters";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

export const SAVED_VIEW_SECTIONS = {
  overview: {
    label: "Overview",
    description: "Health score, collection health, KPI targets, snapshots, and weekly change.",
  },
  activity: {
    label: "Activity",
    description: "Activity chart and saved insights.",
  },
  channels: {
    label: "Channels",
    description: "Channel mix and channel drilldown entry points.",
  },
  retention: {
    label: "Retention",
    description: "Retention cohorts and onboarding funnel.",
  },
  "retention-risks": {
    label: "Retention risks",
    description: "Silent newcomers, inactive members, role risk, and campaign risk.",
  },
  events: {
    label: "Events",
    description: "Business metadata event explorer and API handoff.",
  },
  acquisition: {
    label: "Acquisition",
    description: "Invite quality, activation, and D7 retention.",
  },
  roles: {
    label: "Roles",
    description: "Role segment activity and retention.",
  },
  moderation: {
    label: "Moderation",
    description: "Audit log operations and moderator load.",
  },
  settings: {
    label: "Settings",
    description: "Billing, digest, access roles, ignored channels, and data controls.",
  },
} as const;

export const SAVED_VIEW_SECTION_IDS = Object.keys(SAVED_VIEW_SECTIONS) as [
  SavedViewSection,
  ...SavedViewSection[],
];

export type SavedViewSection = keyof typeof SAVED_VIEW_SECTIONS;

export type CreateSavedViewResult =
  | { ok: true; view: SavedDashboardView }
  | {
      ok: false;
      reason: "missing_guild" | "paid_plan_required" | "business_plan_required" | "view_limit";
      limit?: number;
    };

export function isSavedViewSection(value: string | null | undefined): value is SavedViewSection {
  return SAVED_VIEW_SECTION_IDS.some((section) => section === value);
}

export async function createGuildSavedView(input: {
  guildId: string;
  createdBy?: string | null;
  name?: string | null;
  section?: string | null;
  windowDays?: number | null;
  filters?: AnalyticsFilters | null;
}): Promise<CreateSavedViewResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: input.guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return { ok: false, reason: "missing_guild" };

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  const section = normalizeSection(input.section);
  if (!limits.savedViews) return { ok: false, reason: "paid_plan_required" };
  if (section === "events" && !limits.eventExplorer) return { ok: false, reason: "business_plan_required" };

  const count = await prisma.savedDashboardView.count({ where: { guildId: input.guildId } });
  if (count >= limits.savedViewLimit) {
    return { ok: false, reason: "view_limit", limit: limits.savedViewLimit };
  }

  const windowDays = clampWindowDays(input.windowDays ?? 30, limits.historyDays);
  const filters = normalizeAnalyticsFilters(input.filters ?? {});
  if (hasAnalyticsFilters(filters) && !limits.customSegments) return { ok: false, reason: "paid_plan_required" };

  const view = await prisma.savedDashboardView.create({
    data: {
      guildId: input.guildId,
      createdBy: input.createdBy ?? null,
      name: normalizeName(input.name, section, windowDays),
      section,
      windowDays,
      filtersJson: analyticsFiltersToJson(filters),
    },
  });

  await prisma.guildInstallEvent.create({
    data: {
      guildId: input.guildId,
      eventType: "saved_view_created",
      metadataJson: JSON.stringify({
        viewId: view.id,
        name: view.name,
        section,
        windowDays,
        filters,
        createdBy: input.createdBy ?? null,
      }),
    },
  }).catch(() => undefined);

  return { ok: true, view };
}

export async function listGuildSavedViews(guildId: string, take = 8) {
  return getPrisma().savedDashboardView.findMany({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    take,
  });
}

export async function deleteGuildSavedView(guildId: string, viewId: string) {
  const result = await getPrisma().savedDashboardView.deleteMany({
    where: { id: viewId, guildId },
  });

  if (result.count > 0) {
    await getPrisma().guildInstallEvent.create({
      data: {
        guildId,
        eventType: "saved_view_deleted",
        metadataJson: JSON.stringify({ viewId }),
      },
    }).catch(() => undefined);
  }
}

export function savedViewHref(guildId: string, view: Pick<SavedDashboardView, "windowDays" | "section" | "filtersJson">) {
  const params = analyticsFilterQuery(parseAnalyticsFiltersJson(view.filtersJson));
  params.set("days", String(view.windowDays));
  return `/guild/${guildId}?${params.toString()}#${normalizeSection(view.section)}`;
}

export function savedViewFilters(view: Pick<SavedDashboardView, "filtersJson">) {
  return parseAnalyticsFiltersJson(view.filtersJson);
}

export function savedViewFilterSummary(
  view: Pick<SavedDashboardView, "filtersJson">,
  labels: Partial<Record<keyof AnalyticsFilters, string>> = {},
) {
  const filters = savedViewFilters(view);
  const parts = [
    filters.roleId ? `Role: ${labels.roleId ?? filters.roleId}` : null,
    filters.channelId ? `Channel: ${labels.channelId ?? filters.channelId}` : null,
    filters.inviteCode ? `Invite: ${labels.inviteCode ?? filters.inviteCode}` : null,
    filters.campaignId ? `Campaign: ${labels.campaignId ?? filters.campaignId}` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" / ") : "All members";
}

export function savedViewResultText(reason?: string, limit?: number) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "paid_plan_required") return "Saved views は Pro 以上で利用できます。";
  if (reason === "business_plan_required") return "Event Explorer views は Business プランで利用できます。";
  if (reason === "view_limit") return `Saved views の保存上限に達しました${limit ? ` (${limit})` : ""}。`;
  return reason ?? "unknown";
}

function normalizeSection(value: string | null | undefined): SavedViewSection {
  return isSavedViewSection(value) ? value : "overview";
}

function normalizeName(value: string | null | undefined, section: SavedViewSection, windowDays: number) {
  const trimmed = value?.trim();
  if (trimmed) return trimmed.slice(0, 80);
  return `${SAVED_VIEW_SECTIONS[section].label} · ${windowDays}d`;
}

function clampWindowDays(value: number, maxDays: number) {
  if (!Number.isFinite(value)) return Math.min(30, maxDays);
  return Math.max(7, Math.min(maxDays, Math.floor(value)));
}
