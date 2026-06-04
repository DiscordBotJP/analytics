import { Prisma, type InviteCampaign } from "@prisma/client";
import type { InviteAcquisitionPoint } from "@/lib/analytics";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

export type InviteCampaignPerformance = InviteCampaign & {
  inviteCodes: string[];
  joins: number;
  activated: number;
  retainedD7: number;
  activationRate: number;
  d7Retention: number;
  currentUses: number;
};

export type InviteCampaignFailure = { ok: false; reason: string; limit?: number };
export type InviteCampaignCreateResult = { ok: true; campaign: InviteCampaign } | InviteCampaignFailure;
export type InviteCampaignAssignResult =
  | { ok: true; campaign: InviteCampaign | null; inviteCode: string }
  | InviteCampaignFailure;

export async function createGuildInviteCampaign(input: {
  guildId: string;
  createdBy?: string | null;
  name: string;
  source?: string | null;
  owner?: string | null;
  notes?: string | null;
}): Promise<InviteCampaignCreateResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: input.guildId },
    include: { config: true, subscription: true },
  });
  if (!guild) return { ok: false, reason: "missing_guild" };

  const plan = effectiveGuildPlan(guild);
  const limits = getPlan(plan).limits;
  if (!limits.inviteCampaigns) return { ok: false, reason: "paid_plan_required" };

  const count = await prisma.inviteCampaign.count({ where: { guildId: input.guildId } });
  if (count >= limits.inviteCampaignLimit) {
    return { ok: false, reason: "limit_reached", limit: limits.inviteCampaignLimit };
  }

  const existing = await prisma.inviteCampaign.findUnique({
    where: { guildId_name: { guildId: input.guildId, name: input.name } },
  });
  if (existing) return { ok: false, reason: "duplicate_name" };

  const campaign = await prisma.inviteCampaign.create({
    data: {
      guildId: input.guildId,
      createdBy: input.createdBy,
      name: input.name,
      source: normalizeOptional(input.source),
      owner: normalizeOptional(input.owner),
      notes: normalizeOptional(input.notes),
    },
  });

  return { ok: true, campaign };
}

export async function assignGuildInviteCampaign(input: {
  guildId: string;
  inviteCode: string;
  campaignId: string | null;
}): Promise<InviteCampaignAssignResult> {
  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: input.guildId },
    include: { config: true, subscription: true },
  });
  if (!guild) return { ok: false, reason: "missing_guild" };

  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.inviteCampaigns) return { ok: false, reason: "paid_plan_required" };

  const invite = await prisma.guildInvite.findUnique({
    where: { guildId_code: { guildId: input.guildId, code: input.inviteCode } },
    select: { id: true },
  });
  if (!invite) return { ok: false, reason: "missing_invite" };

  const campaign = input.campaignId
    ? await prisma.inviteCampaign.findFirst({
        where: { id: input.campaignId, guildId: input.guildId },
      })
    : null;
  if (input.campaignId && !campaign) return { ok: false, reason: "missing_campaign" };

  await prisma.guildInvite.update({
    where: { guildId_code: { guildId: input.guildId, code: input.inviteCode } },
    data: { campaignId: campaign?.id ?? null },
  });

  return { ok: true, campaign, inviteCode: input.inviteCode };
}

export async function assignGuildInviteCampaignByReference(input: {
  guildId: string;
  inviteCode: string;
  campaignReference: string;
}): Promise<InviteCampaignAssignResult> {
  const campaign = await resolveGuildInviteCampaign(input.guildId, input.campaignReference);
  if (!campaign) return { ok: false, reason: "missing_campaign" };
  return assignGuildInviteCampaign({
    guildId: input.guildId,
    inviteCode: input.inviteCode,
    campaignId: campaign.id,
  });
}

export async function deleteGuildInviteCampaign(guildId: string, campaignId: string): Promise<InviteCampaignCreateResult> {
  const prisma = getPrisma();
  const campaign = await prisma.inviteCampaign.findFirst({ where: { id: campaignId, guildId } });
  if (!campaign) return { ok: false, reason: "missing_campaign" };

  try {
    await prisma.inviteCampaign.delete({ where: { id: campaignId } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      return { ok: false, reason: "missing_campaign" };
    }
    throw error;
  }

  return { ok: true, campaign };
}

export async function listGuildInviteCampaigns(guildId: string) {
  const prisma = getPrisma();
  return prisma.inviteCampaign.findMany({
    where: { guildId },
    orderBy: [{ createdAt: "desc" }],
  });
}

export async function listGuildInviteCampaignPerformance(guildId: string, acquisition: InviteAcquisitionPoint[]) {
  const prisma = getPrisma();
  const campaigns = await prisma.inviteCampaign.findMany({
    where: { guildId },
    orderBy: [{ createdAt: "desc" }],
    include: {
      invites: {
        select: { code: true },
      },
    },
  });
  const acquisitionByCode = new Map(acquisition.map((invite) => [invite.code, invite]));

  return campaigns.map((campaign) => {
    const inviteCodes = campaign.invites.map((invite) => invite.code).sort();
    const points = inviteCodes
      .map((code) => acquisitionByCode.get(code))
      .filter((point): point is InviteAcquisitionPoint => Boolean(point));
    const joins = points.reduce((sum, point) => sum + point.joins, 0);
    const activated = points.reduce((sum, point) => sum + point.activated, 0);
    const retainedD7 = points.reduce((sum, point) => sum + point.retainedD7, 0);

    return {
      ...campaign,
      inviteCodes,
      joins,
      activated,
      retainedD7,
      activationRate: ratio(activated, joins),
      d7Retention: ratio(retainedD7, joins),
      currentUses: points.reduce((sum, point) => sum + point.currentUses, 0),
    };
  });
}

export async function resolveGuildInviteCampaign(guildId: string, reference: string) {
  const normalized = reference.trim().toLowerCase();
  if (!normalized) return null;

  const campaigns = await listGuildInviteCampaigns(guildId);
  return campaigns.find((campaign) => campaign.id === reference || campaign.name.toLowerCase() === normalized) ?? null;
}

export function inviteCampaignResultText(reason?: string, limit?: number) {
  if (reason === "missing_guild") return "サーバー情報がまだありません。`/setup` 後にもう一度試してください。";
  if (reason === "paid_plan_required") return "Invite campaigns は Pro 以上で利用できます。";
  if (reason === "limit_reached") return `Invite campaign の上限 ${limit ?? 0} 件に達しています。`;
  if (reason === "duplicate_name") return "同じ名前の invite campaign が既にあります。";
  if (reason === "missing_invite") return "指定された invite code はまだ同期されていません。`/setup` 後にもう一度試してください。";
  if (reason === "missing_campaign") return "指定された invite campaign が見つかりません。";
  return reason ?? "unknown";
}

function normalizeOptional(value?: string | null) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function ratio(numerator: number, denominator: number) {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 100);
}
