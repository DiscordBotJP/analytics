"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAccess, assertGuildAdminAccess } from "@/lib/auth-access";
import { createGuildReportSnapshot, deleteGuildReportSnapshot } from "@/lib/report-snapshots";

const createSnapshotSchema = z.object({
  guildId: z.string().min(1),
  title: z.string().max(80).optional(),
  windowDays: z.coerce.number().int().min(7).max(1095).default(30),
});

const deleteSnapshotSchema = z.object({
  guildId: z.string().min(1),
  snapshotId: z.string().min(1),
});

export async function createReportSnapshot(formData: FormData) {
  const user = await requireUser();
  const parsed = createSnapshotSchema.parse({
    guildId: formData.get("guildId"),
    title: formData.get("title")?.toString(),
    windowDays: formData.get("windowDays") ?? 30,
  });

  await assertGuildAccess(user.id, parsed.guildId);
  await createGuildReportSnapshot({
    guildId: parsed.guildId,
    createdBy: user.discordId ?? user.id,
    title: parsed.title,
    windowDays: parsed.windowDays,
  });
  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function removeReportSnapshot(formData: FormData) {
  const user = await requireUser();
  const parsed = deleteSnapshotSchema.parse({
    guildId: formData.get("guildId"),
    snapshotId: formData.get("snapshotId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await deleteGuildReportSnapshot(parsed.guildId, parsed.snapshotId);
  revalidatePath(`/guild/${parsed.guildId}`);
}
