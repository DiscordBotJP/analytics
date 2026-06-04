"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAccess, assertGuildAdminAccess } from "@/lib/auth-access";
import { ANNOTATION_CATEGORY_IDS, createGuildAnnotation, deleteGuildAnnotation } from "@/lib/annotations";

const createAnnotationSchema = z.object({
  guildId: z.string().min(1),
  title: z.string().max(100).optional(),
  body: z.string().max(500).optional(),
  category: z.enum(ANNOTATION_CATEGORY_IDS),
  occurredAt: z.string().min(1).optional(),
});

const deleteAnnotationSchema = z.object({
  guildId: z.string().min(1),
  annotationId: z.string().min(1),
});

export async function createAnnotation(formData: FormData) {
  const user = await requireUser();
  const parsed = createAnnotationSchema.parse({
    guildId: formData.get("guildId"),
    title: formData.get("title")?.toString(),
    body: formData.get("body")?.toString(),
    category: formData.get("category"),
    occurredAt: formData.get("occurredAt")?.toString(),
  });

  await assertGuildAccess(user.id, parsed.guildId);
  await createGuildAnnotation({
    guildId: parsed.guildId,
    createdBy: user.discordId ?? user.id,
    title: parsed.title,
    body: parsed.body,
    category: parsed.category,
    occurredAt: parsed.occurredAt,
  });
  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function removeAnnotation(formData: FormData) {
  const user = await requireUser();
  const parsed = deleteAnnotationSchema.parse({
    guildId: formData.get("guildId"),
    annotationId: formData.get("annotationId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await deleteGuildAnnotation(parsed.guildId, parsed.annotationId);
  revalidatePath(`/guild/${parsed.guildId}`);
}
