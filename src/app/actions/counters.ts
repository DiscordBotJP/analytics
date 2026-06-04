"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAdminAccess } from "@/lib/auth-access";
import { configureGuildCounter, COUNTER_METRIC_IDS, disableGuildCounter } from "@/lib/counters";

const counterSchema = z.object({
  guildId: z.string().min(1),
  metric: z.enum(COUNTER_METRIC_IDS),
  channelId: z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/),
  nameTemplate: z.string().max(96).optional().nullable(),
});

const deleteCounterSchema = z.object({
  guildId: z.string().min(1),
  metric: z.enum(COUNTER_METRIC_IDS),
});

export async function saveGuildCounter(formData: FormData) {
  const user = await requireUser();
  const parsed = counterSchema.parse({
    guildId: formData.get("guildId"),
    metric: formData.get("metric"),
    channelId: formData.get("channelId"),
    nameTemplate: formData.get("nameTemplate"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await configureGuildCounter(parsed);
  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function removeGuildCounter(formData: FormData) {
  const user = await requireUser();
  const parsed = deleteCounterSchema.parse({
    guildId: formData.get("guildId"),
    metric: formData.get("metric"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await disableGuildCounter(parsed.guildId, parsed.metric);
  revalidatePath(`/guild/${parsed.guildId}`);
}
