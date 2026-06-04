"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAccess } from "@/lib/auth-access";
import { materializeGuildInsights } from "@/lib/insight-engine";
import { getPrisma } from "@/lib/prisma";

const guildSchema = z.object({
  guildId: z.string().min(1),
});

const dismissSchema = z.object({
  guildId: z.string().min(1),
  insightId: z.string().min(1),
});

export async function generateInsights(formData: FormData) {
  const user = await requireUser();
  const parsed = guildSchema.parse({
    guildId: formData.get("guildId"),
  });

  await assertGuildAccess(user.id, parsed.guildId);
  await materializeGuildInsights(parsed.guildId);
  revalidatePath(`/guild/${parsed.guildId}`);
}

export async function dismissInsight(formData: FormData) {
  const user = await requireUser();
  const parsed = dismissSchema.parse({
    guildId: formData.get("guildId"),
    insightId: formData.get("insightId"),
  });

  await assertGuildAccess(user.id, parsed.guildId);

  await getPrisma().insight.updateMany({
    where: { id: parsed.insightId, guildId: parsed.guildId },
    data: { dismissedAt: new Date() },
  });

  revalidatePath(`/guild/${parsed.guildId}`);
}
