"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAdminAccess } from "@/lib/auth-access";
import {
  createGuildCustomMonitor,
  disableGuildCustomMonitor,
  CUSTOM_MONITOR_METRIC_IDS,
  CUSTOM_MONITOR_OPERATOR_IDS,
} from "@/lib/custom-monitors";

const monitorSchema = z.object({
  guildId: z.string().min(1),
  name: z.string().max(80).optional(),
  metric: z.enum(CUSTOM_MONITOR_METRIC_IDS),
  operator: z.enum(CUSTOM_MONITOR_OPERATOR_IDS),
  threshold: z.coerce.number(),
  windowDays: z.coerce.number().int().min(1).max(1095).default(7),
});

const deleteMonitorSchema = z.object({
  guildId: z.string().min(1),
  monitorId: z.string().min(1),
});

export async function saveGuildCustomMonitor(formData: FormData) {
  const user = await requireUser();
  const parsed = monitorSchema.parse({
    guildId: formData.get("guildId"),
    name: formData.get("name")?.toString(),
    metric: formData.get("metric"),
    operator: formData.get("operator"),
    threshold: formData.get("threshold"),
    windowDays: formData.get("windowDays") ?? 7,
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await createGuildCustomMonitor({
    ...parsed,
    createdBy: user.discordId ?? user.id,
  });
  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function removeGuildCustomMonitor(formData: FormData) {
  const user = await requireUser();
  const parsed = deleteMonitorSchema.parse({
    guildId: formData.get("guildId"),
    monitorId: formData.get("monitorId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await disableGuildCustomMonitor(parsed.guildId, parsed.monitorId);
  revalidatePath(`/guild/${parsed.guildId}`);
}
