"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAccess, assertGuildAdminAccess } from "@/lib/auth-access";
import { normalizeAnalyticsFilters } from "@/lib/analytics-filters";
import { createGuildSavedView, deleteGuildSavedView, SAVED_VIEW_SECTION_IDS } from "@/lib/saved-views";

const createViewSchema = z.object({
  guildId: z.string().min(1),
  name: z.string().max(80).optional(),
  section: z.enum(SAVED_VIEW_SECTION_IDS),
  windowDays: z.coerce.number().int().min(7).max(1095).default(30),
  roleId: z.string().max(100).optional(),
  channelId: z.string().max(100).optional(),
  inviteCode: z.string().max(64).optional(),
  campaignId: z.string().max(100).optional(),
});

const deleteViewSchema = z.object({
  guildId: z.string().min(1),
  viewId: z.string().min(1),
});

export async function createSavedView(formData: FormData) {
  const user = await requireUser();
  const parsed = createViewSchema.parse({
    guildId: formData.get("guildId"),
    name: formData.get("name")?.toString(),
    section: formData.get("section"),
    windowDays: formData.get("windowDays") ?? 30,
    roleId: formData.get("roleId")?.toString(),
    channelId: formData.get("channelId")?.toString(),
    inviteCode: formData.get("inviteCode")?.toString(),
    campaignId: formData.get("campaignId")?.toString(),
  });

  await assertGuildAccess(user.id, parsed.guildId);
  await createGuildSavedView({
    guildId: parsed.guildId,
    createdBy: user.discordId ?? user.id,
    name: parsed.name,
    section: parsed.section,
    windowDays: parsed.windowDays,
    filters: normalizeAnalyticsFilters(parsed),
  });
  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function removeSavedView(formData: FormData) {
  const user = await requireUser();
  const parsed = deleteViewSchema.parse({
    guildId: formData.get("guildId"),
    viewId: formData.get("viewId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await deleteGuildSavedView(parsed.guildId, parsed.viewId);
  revalidatePath(`/guild/${parsed.guildId}`);
}
