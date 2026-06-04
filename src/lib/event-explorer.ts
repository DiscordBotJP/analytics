import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { safeJson } from "@/lib/utils";

export const EVENT_EXPLORER_KINDS = ["all", "message", "voice", "audit", "install"] as const;

export type EventExplorerKind = (typeof EVENT_EXPLORER_KINDS)[number];
export type ConcreteEventKind = Exclude<EventExplorerKind, "all">;

export type EventExplorerEvent = {
  id: string;
  kind: ConcreteEventKind;
  occurredAt: string;
  actorId: string | null;
  channelId: string | null;
  targetId: string | null;
  label: string;
  summary: string;
  metadata: Record<string, string | number | boolean | null>;
};

export type EventExplorerReport = {
  guild: {
    id: string;
    name: string;
    plan: string;
  };
  allowed: boolean;
  query: {
    kind: EventExplorerKind;
    limit: number;
    before: string | null;
    userId: string | null;
    channelId: string | null;
    q: string | null;
  };
  events: EventExplorerEvent[];
  nextCursor: string | null;
  planLimits: ReturnType<typeof getPlan>["limits"];
};

export type EventExplorerOptions = {
  kind?: EventExplorerKind;
  limit?: number;
  before?: Date | null;
  userId?: string | null;
  channelId?: string | null;
  q?: string | null;
};

export async function getGuildEventExplorer(
  guildId: string,
  options: EventExplorerOptions = {},
): Promise<EventExplorerReport | null> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return null;

  const plan = effectiveGuildPlan(guild);
  const planLimits = getPlan(plan).limits;
  const kind = normalizeKind(options.kind);
  const limit = clampLimit(options.limit);
  const before = options.before ?? new Date();
  const userId = cleanFilter(options.userId);
  const channelId = cleanFilter(options.channelId);
  const q = cleanFilter(options.q);
  const base = {
    guild: {
      id: guild.id,
      name: guild.name,
      plan,
    },
    allowed: planLimits.eventExplorer,
    query: {
      kind,
      limit,
      before: before.toISOString(),
      userId,
      channelId,
      q,
    },
    events: [],
    nextCursor: null,
    planLimits,
  };

  if (!planLimits.eventExplorer) return base;

  const fetchKinds = kind === "all" ? ["message", "voice", "audit", "install"] as const : [kind] as ConcreteEventKind[];
  const eventGroups = await Promise.all(
    fetchKinds.map((eventKind) => fetchEventsForKind(guildId, eventKind, { before, limit, userId, channelId })),
  );
  const normalizedQ = q?.toLowerCase();
  const events = eventGroups
    .flat()
    .filter((event) => (normalizedQ ? eventMatchesQuery(event, normalizedQ) : true))
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt))
    .slice(0, limit);

  return {
    ...base,
    events,
    nextCursor: events.length === limit ? events[events.length - 1]?.occurredAt ?? null : null,
  };
}

async function fetchEventsForKind(
  guildId: string,
  kind: ConcreteEventKind,
  options: Required<Pick<EventExplorerOptions, "before" | "limit">> &
    Pick<EventExplorerOptions, "userId" | "channelId">,
) {
  if (kind === "message") return fetchMessageEvents(guildId, options);
  if (kind === "voice") return fetchVoiceEvents(guildId, options);
  if (kind === "audit") return fetchAuditEvents(guildId, options);
  return fetchInstallEvents(guildId, options);
}

async function fetchMessageEvents(
  guildId: string,
  options: Required<Pick<EventExplorerOptions, "before" | "limit">> &
    Pick<EventExplorerOptions, "userId" | "channelId">,
): Promise<EventExplorerEvent[]> {
  const rows = await getPrisma().messageEvent.findMany({
    where: {
      guildId,
      createdAt: { lt: options.before ?? new Date() },
      ...(options.userId ? { userId: options.userId } : {}),
      ...(options.channelId ? { channelId: options.channelId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: options.limit,
    select: {
      id: true,
      channelId: true,
      userId: true,
      createdAt: true,
      isBot: true,
      messageType: true,
      contentSeen: true,
      lengthBucket: true,
      hasAttachments: true,
      mentionsCount: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    kind: "message",
    occurredAt: row.createdAt.toISOString(),
    actorId: row.userId,
    channelId: row.channelId,
    targetId: null,
    label: "Message metadata",
    summary: `${row.messageType} in #${row.channelId}`,
    metadata: {
      isBot: row.isBot,
      messageType: row.messageType,
      contentSeen: row.contentSeen,
      lengthBucket: row.lengthBucket,
      hasAttachments: row.hasAttachments,
      mentionsCount: row.mentionsCount,
    },
  }));
}

async function fetchVoiceEvents(
  guildId: string,
  options: Required<Pick<EventExplorerOptions, "before" | "limit">> &
    Pick<EventExplorerOptions, "userId" | "channelId">,
): Promise<EventExplorerEvent[]> {
  const rows = await getPrisma().voiceSession.findMany({
    where: {
      guildId,
      startedAt: { lt: options.before ?? new Date() },
      ...(options.userId ? { userId: options.userId } : {}),
      ...(options.channelId ? { channelId: options.channelId } : {}),
    },
    orderBy: { startedAt: "desc" },
    take: options.limit,
    select: {
      id: true,
      channelId: true,
      userId: true,
      startedAt: true,
      endedAt: true,
      durationSeconds: true,
      endedReason: true,
      selfMuted: true,
      selfDeafened: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    kind: "voice",
    occurredAt: row.startedAt.toISOString(),
    actorId: row.userId,
    channelId: row.channelId,
    targetId: null,
    label: "Voice session",
    summary: `${Math.round(row.durationSeconds / 60)}m in #${row.channelId}`,
    metadata: {
      endedAt: row.endedAt?.toISOString() ?? null,
      durationSeconds: row.durationSeconds,
      endedReason: row.endedReason,
      selfMuted: row.selfMuted,
      selfDeafened: row.selfDeafened,
    },
  }));
}

async function fetchAuditEvents(
  guildId: string,
  options: Required<Pick<EventExplorerOptions, "before" | "limit">> &
    Pick<EventExplorerOptions, "userId" | "channelId">,
): Promise<EventExplorerEvent[]> {
  if (options.channelId) return [];

  const rows = await getPrisma().auditLogEvent.findMany({
    where: {
      guildId,
      createdAt: { lt: options.before ?? new Date() },
      ...(options.userId ? { OR: [{ executorId: options.userId }, { targetId: options.userId }] } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: options.limit,
    select: {
      id: true,
      actionType: true,
      executorId: true,
      targetId: true,
      reasonPresent: true,
      createdAt: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    kind: "audit",
    occurredAt: row.createdAt.toISOString(),
    actorId: row.executorId,
    channelId: null,
    targetId: row.targetId,
    label: "Audit log",
    summary: `${row.actionType}${row.reasonPresent ? " with reason" : ""}`,
    metadata: {
      actionType: row.actionType,
      reasonPresent: row.reasonPresent,
    },
  }));
}

async function fetchInstallEvents(
  guildId: string,
  options: Required<Pick<EventExplorerOptions, "before" | "limit">> &
    Pick<EventExplorerOptions, "userId" | "channelId">,
): Promise<EventExplorerEvent[]> {
  if (options.userId || options.channelId) return [];

  const rows = await getPrisma().guildInstallEvent.findMany({
    where: {
      guildId,
      createdAt: { lt: options.before ?? new Date() },
    },
    orderBy: { createdAt: "desc" },
    take: options.limit,
    select: {
      id: true,
      eventType: true,
      metadataJson: true,
      createdAt: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    kind: "install",
    occurredAt: row.createdAt.toISOString(),
    actorId: null,
    channelId: null,
    targetId: null,
    label: "Operational event",
    summary: row.eventType,
    metadata: sanitizeMetadata(safeJson<Record<string, unknown>>(row.metadataJson, {})),
  }));
}

function eventMatchesQuery(event: EventExplorerEvent, query: string) {
  const haystack = [
    event.id,
    event.kind,
    event.actorId,
    event.channelId,
    event.targetId,
    event.label,
    event.summary,
    ...Object.entries(event.metadata).map(([key, value]) => `${key}:${String(value)}`),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return haystack.includes(query);
}

function sanitizeMetadata(value: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(value)
      .filter((entry): entry is [string, string | number | boolean | null] =>
        entry[1] === null || ["string", "number", "boolean"].includes(typeof entry[1]),
      )
      .slice(0, 20),
  );
}

function normalizeKind(kind: EventExplorerKind | undefined): EventExplorerKind {
  return EVENT_EXPLORER_KINDS.includes(kind as EventExplorerKind) ? kind as EventExplorerKind : "all";
}

function clampLimit(limit: number | undefined) {
  if (!Number.isFinite(limit)) return 50;
  return Math.max(1, Math.min(100, Math.floor(limit ?? 50)));
}

function cleanFilter(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, 120) : null;
}
