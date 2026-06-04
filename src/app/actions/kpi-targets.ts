"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAdminAccess } from "@/lib/auth-access";
import { configureGuildKpiTarget, disableGuildKpiTarget, KPI_TARGET_METRIC_IDS } from "@/lib/kpi-targets";

const targetSchema = z.object({
  guildId: z.string().min(1),
  metric: z.enum(KPI_TARGET_METRIC_IDS),
  targetValue: z.coerce.number().int().min(0).max(100),
});

const deleteTargetSchema = z.object({
  guildId: z.string().min(1),
  metric: z.enum(KPI_TARGET_METRIC_IDS),
});

export async function saveGuildKpiTarget(formData: FormData) {
  const user = await requireUser();
  const parsed = targetSchema.parse({
    guildId: formData.get("guildId"),
    metric: formData.get("metric"),
    targetValue: formData.get("targetValue"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await configureGuildKpiTarget(parsed);
  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function removeGuildKpiTarget(formData: FormData) {
  const user = await requireUser();
  const parsed = deleteTargetSchema.parse({
    guildId: formData.get("guildId"),
    metric: formData.get("metric"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);
  await disableGuildKpiTarget(parsed.guildId, parsed.metric);
  revalidatePath(`/guild/${parsed.guildId}`);
}
