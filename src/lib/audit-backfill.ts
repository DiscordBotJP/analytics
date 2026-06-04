import { Prisma } from "@prisma/client";
import { getDiscordGuildAuditLog, type DiscordAuditLogPayload } from "@/lib/discord-rest";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { safeJson } from "@/lib/utils";

export type AuditBackfillStatus = "completed" | "skipped" | "failed";

export type AuditBackfillResult = {
  guildId: string;
  status: AuditBackfillStatus;
  reason?: string;
  fetched: number;
  created: number;
  existing: number;
  limit: number;
};

const DEFAULT_BACKFILL_LIMIT = 100;
const MAX_BACKFILL_LIMIT = 100;
const DISCORD_EPOCH = 1_420_070_400_000n;

export async function backfillGuildAuditLogs(
  guildId: string,
  options: { limit?: number; force?: boolean } = {},
): Promise<AuditBackfillResult> {
  const prisma = getPrisma();
  const limit = clampLimit(options.limit);
  const guild = await prisma.discordGuild.findUnique({
    where: { id: guildId },
    include: { config: true, subscription: true, integrationHealth: true },
  });

  if (!guild) return skipped(guildId, "missing_guild", limit);
  if (!guild.botJoinedAt || guild.botLeftAt) return skipped(guildId, "bot_not_connected", limit);

  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.moderationOps) return skipped(guildId, "paid_plan_required", limit);

  const missingPermissions = safeJson<string[]>(guild.integrationHealth?.missingPermissionsJson ?? "[]", []);
  if (guild.integrationHealth?.auditLogStatus === "missing_permission" || missingPermissions.includes("VIEW_AUDIT_LOG")) {
    return skipped(guildId, "missing_audit_log_permission", limit);
  }

  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return skipped(guildId, "missing_bot_token", limit);

  try {
    const payload = (await getDiscordGuildAuditLog(token, guildId, new URLSearchParams({ limit: String(limit) }))) as DiscordAuditLogPayload;
    const entries = payload.audit_log_entries ?? [];
    let created = 0;
    let existing = 0;

    for (const entry of entries) {
      try {
        await prisma.auditLogEvent.create({
          data: {
            id: entry.id,
            guildId,
            actionType: String(entry.action_type),
            executorId: entry.user_id ?? null,
            targetId: entry.target_id ? String(entry.target_id) : null,
            reasonPresent: Boolean(entry.reason),
            createdAt: dateFromDiscordSnowflake(entry.id),
          },
        });
        created += 1;
      } catch (error) {
        if (!isUniqueError(error)) throw error;
        existing += 1;
      }
    }

    await prisma.guildInstallEvent
      .create({
        data: {
          guildId,
          eventType: "audit_backfill_completed",
          metadataJson: JSON.stringify({
            fetched: entries.length,
            created,
            existing,
            limit,
            forced: Boolean(options.force),
          }),
        },
      })
      .catch(() => undefined);

    return {
      guildId,
      status: "completed",
      fetched: entries.length,
      created,
      existing,
      limit,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown";
    await prisma.guildInstallEvent
      .create({
        data: {
          guildId,
          eventType: "audit_backfill_failed",
          metadataJson: JSON.stringify({ reason, limit, forced: Boolean(options.force) }),
        },
      })
      .catch(() => undefined);
    return {
      guildId,
      status: "failed",
      reason,
      fetched: 0,
      created: 0,
      existing: 0,
      limit,
    };
  }
}

export async function backfillInstalledGuildAuditLogs(options: { limit?: number } = {}) {
  const guilds = await getPrisma().discordGuild.findMany({
    where: {
      botJoinedAt: { not: null },
      botLeftAt: null,
    },
    select: { id: true },
  });

  const results: AuditBackfillResult[] = [];
  for (const guild of guilds) {
    results.push(await backfillGuildAuditLogs(guild.id, options));
  }
  return results;
}

export function dateFromDiscordSnowflake(id: string) {
  try {
    const timestamp = (BigInt(id) >> 22n) + DISCORD_EPOCH;
    return new Date(Number(timestamp));
  } catch {
    return new Date();
  }
}

function clampLimit(limit?: number) {
  if (!Number.isFinite(limit)) return DEFAULT_BACKFILL_LIMIT;
  return Math.max(1, Math.min(MAX_BACKFILL_LIMIT, Math.floor(limit ?? DEFAULT_BACKFILL_LIMIT)));
}

function skipped(guildId: string, reason: string, limit: number): AuditBackfillResult {
  return {
    guildId,
    status: "skipped",
    reason,
    fetched: 0,
    created: 0,
    existing: 0,
    limit,
  };
}

function isUniqueError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}
