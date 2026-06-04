"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertGuildAdminAccess, requireUser } from "@/lib/auth-access";
import {
  assignGuildInviteCampaign,
  createGuildInviteCampaign,
  deleteGuildInviteCampaign,
} from "@/lib/invite-campaigns";

const createSchema = z.object({
  guildId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  source: z.string().trim().max(80).optional(),
  owner: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(500).optional(),
});

const assignSchema = z.object({
  guildId: z.string().min(1),
  inviteCode: z.string().trim().min(1).max(32),
  campaignId: z
    .preprocess((value) => {
      if (typeof value !== "string") return null;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }, z.string().nullable())
    .default(null),
});

const deleteSchema = z.object({
  guildId: z.string().min(1),
  campaignId: z.string().min(1),
});

export async function createInviteCampaign(formData: FormData) {
  const user = await requireUser();
  const parsed = createSchema.parse({
    guildId: formData.get("guildId"),
    name: formData.get("name"),
    source: formData.get("source") ?? undefined,
    owner: formData.get("owner") ?? undefined,
    notes: formData.get("notes") ?? undefined,
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await createGuildInviteCampaign({
    guildId: parsed.guildId,
    createdBy: user.id,
    name: parsed.name,
    source: parsed.source,
    owner: parsed.owner,
    notes: parsed.notes,
  });

  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function assignInviteCampaign(formData: FormData) {
  const user = await requireUser();
  const parsed = assignSchema.parse({
    guildId: formData.get("guildId"),
    inviteCode: formData.get("inviteCode"),
    campaignId: formData.get("campaignId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await assignGuildInviteCampaign(parsed);

  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function removeInviteCampaign(formData: FormData) {
  const user = await requireUser();
  const parsed = deleteSchema.parse({
    guildId: formData.get("guildId"),
    campaignId: formData.get("campaignId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await deleteGuildInviteCampaign(parsed.guildId, parsed.campaignId);

  revalidatePath(`/guild/${parsed.guildId}`);
}
