export type AnalyticsFilters = {
  roleId?: string;
  channelId?: string;
  inviteCode?: string;
  campaignId?: string;
};

const FILTER_KEYS = ["roleId", "channelId", "inviteCode", "campaignId"] as const;
type AnalyticsFilterInput = Partial<Record<keyof AnalyticsFilters, string | null | undefined>>;

export function normalizeAnalyticsFilters(input: AnalyticsFilterInput = {}): AnalyticsFilters {
  const filters: AnalyticsFilters = {};

  for (const key of FILTER_KEYS) {
    const value = key === "inviteCode" ? normalizeInviteCode(input[key]) : input[key]?.trim();
    if (value) filters[key] = value.slice(0, key === "inviteCode" ? 64 : 100);
  }

  return filters;
}

export function parseAnalyticsFilters(input: Record<string, string | undefined | null>): AnalyticsFilters {
  return normalizeAnalyticsFilters({
    roleId: input.roleId,
    channelId: input.channelId,
    inviteCode: input.inviteCode,
    campaignId: input.campaignId,
  });
}

export function parseAnalyticsFiltersJson(value: string | null | undefined): AnalyticsFilters {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return {};
    return normalizeAnalyticsFilters(parsed as Partial<AnalyticsFilters>);
  } catch {
    return {};
  }
}

export function hasAnalyticsFilters(filters: AnalyticsFilters) {
  return FILTER_KEYS.some((key) => Boolean(filters[key]));
}

export function analyticsFilterQuery(filters: AnalyticsFilters) {
  const normalized = normalizeAnalyticsFilters(filters);
  const params = new URLSearchParams();

  for (const key of FILTER_KEYS) {
    const value = normalized[key];
    if (value) params.set(key, value);
  }

  return params;
}

export function analyticsFiltersToJson(filters: AnalyticsFilters) {
  return JSON.stringify(normalizeAnalyticsFilters(filters));
}

function normalizeInviteCode(value: string | null | undefined) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;

  return trimmed
    .replace(/^https?:\/\/(www\.)?discord\.gg\//i, "")
    .replace(/^https?:\/\/(www\.)?discord(?:app)?\.com\/invite\//i, "")
    .split(/[/?#]/)[0]
    ?.trim();
}
