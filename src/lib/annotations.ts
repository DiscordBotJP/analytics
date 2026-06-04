import type { OperationalAnnotation } from "@prisma/client";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { toDateKey } from "@/lib/utils";

export const ANNOTATION_CATEGORIES = {
  campaign: {
    label: "Campaign",
    description: "Launches, partnerships, ads, raids, and growth pushes.",
  },
  event: {
    label: "Event",
    description: "Community events, streams, contests, and scheduled activities.",
  },
  incident: {
    label: "Incident",
    description: "Outages, raids, moderation incidents, and operational disruption.",
  },
  moderation: {
    label: "Moderation",
    description: "Rule, staffing, automod, or enforcement changes.",
  },
  release: {
    label: "Release",
    description: "Product, bot, server, channel, or role changes.",
  },
  note: {
    label: "Note",
    description: "General operating context for charts and weekly reviews.",
  },
} as const;

export const ANNOTATION_CATEGORY_IDS = Object.keys(ANNOTATION_CATEGORIES) as [
  AnnotationCategory,
  ...AnnotationCategory[],
];

export type AnnotationCategory = keyof typeof ANNOTATION_CATEGORIES;

export type CreateAnnotationResult =
  | { ok: true; annotation: OperationalAnnotation }
  | {
      ok: false;
      reason: "missing_guild" | "paid_plan_required" | "annotation_limit" | "invalid_occurred_at";
      limit?: number;
    };

export function isAnnotationCategory(value: string | null | undefined): value is AnnotationCategory {
  return ANNOTATION_CATEGORY_IDS.some((category) => category === value);
}

export async function createGuildAnnotation(input: {
  guildId: string;
  createdBy?: string | null;
  title?: string | null;
  body?: string | null;
  category?: string | null;
  occurredAt?: string | Date | null;
}): Promise<CreateAnnotationResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: input.guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return { ok: false, reason: "missing_guild" };

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.annotations) return { ok: false, reason: "paid_plan_required" };

  const count = await prisma.operationalAnnotation.count({ where: { guildId: input.guildId } });
  if (count >= limits.annotationLimit) {
    return { ok: false, reason: "annotation_limit", limit: limits.annotationLimit };
  }

  const occurredAt = parseAnnotationDate(input.occurredAt);
  if (!occurredAt) return { ok: false, reason: "invalid_occurred_at" };

  const category = normalizeCategory(input.category);
  const annotation = await prisma.operationalAnnotation.create({
    data: {
      guildId: input.guildId,
      createdBy: input.createdBy ?? null,
      title: normalizeTitle(input.title, category),
      body: normalizeBody(input.body),
      category,
      occurredAt,
    },
  });

  await prisma.guildInstallEvent.create({
    data: {
      guildId: input.guildId,
      eventType: "annotation_created",
      metadataJson: JSON.stringify({
        annotationId: annotation.id,
        title: annotation.title,
        category,
        occurredAt: annotation.occurredAt.toISOString(),
        createdBy: input.createdBy ?? null,
      }),
    },
  }).catch(() => undefined);

  return { ok: true, annotation };
}

export async function listGuildAnnotations(guildId: string, take = 8) {
  return getPrisma().operationalAnnotation.findMany({
    where: { guildId },
    orderBy: [{ occurredAt: "desc" }, { createdAt: "desc" }],
    take,
  });
}

export async function deleteGuildAnnotation(guildId: string, annotationId: string) {
  const result = await getPrisma().operationalAnnotation.deleteMany({
    where: { id: annotationId, guildId },
  });

  if (result.count > 0) {
    await getPrisma().guildInstallEvent.create({
      data: {
        guildId,
        eventType: "annotation_deleted",
        metadataJson: JSON.stringify({ annotationId }),
      },
    }).catch(() => undefined);
  }
}

export function annotationResultText(reason?: string, limit?: number) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。";
  if (reason === "paid_plan_required") return "Operational annotations は Pro 以上で利用できます。";
  if (reason === "annotation_limit") return `Operational annotations の保存上限に達しました${limit ? ` (${limit})` : ""}。`;
  if (reason === "invalid_occurred_at") return "日付は YYYY-MM-DD 形式で指定してください。";
  return reason ?? "unknown";
}

export function annotationDateLabel(annotation: Pick<OperationalAnnotation, "occurredAt">) {
  return toDateKey(annotation.occurredAt);
}

function normalizeCategory(value: string | null | undefined): AnnotationCategory {
  return isAnnotationCategory(value) ? value : "note";
}

function normalizeTitle(value: string | null | undefined, category: AnnotationCategory) {
  const trimmed = value?.trim();
  if (trimmed) return trimmed.slice(0, 100);
  return `${ANNOTATION_CATEGORIES[category].label} annotation`;
}

function normalizeBody(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, 500) : null;
}

function parseAnnotationDate(value: string | Date | null | undefined) {
  if (!value) return new Date();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  const trimmed = value.trim();
  if (!trimmed) return new Date();
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? new Date(`${trimmed}T00:00:00.000Z`)
    : new Date(trimmed);

  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
