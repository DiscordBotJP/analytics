"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAdminAccess } from "@/lib/auth-access";
import { DIGEST_FREQUENCY_IDS } from "@/lib/digest-config";
import { getPrisma } from "@/lib/prisma";

const configSchema = z.object({
  guildId: z.string().min(1),
  timezone: z.string().min(1).max(64),
  locale: z.string().min(2).max(16),
  retentionWindowDays: z.coerce.number().int().min(7).max(1095),
  onboardingWindowDays: z.coerce.number().int().min(1).max(30),
  aiInsightsEnabled: z.coerce.boolean().default(false),
  anomalyDetectionEnabled: z.coerce.boolean().default(false),
  insightChannelId: z
    .preprocess((value) => {
      if (typeof value !== "string") return null;
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    }, z.string().regex(/^\d{17,20}$/).nullable())
    .default(null),
  weeklyDigestEnabled: z.coerce.boolean().default(false),
  digestFrequency: z.enum(DIGEST_FREQUENCY_IDS).default("weekly"),
  ignoredChannelIds: z.array(z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/)).max(500).default([]),
  allowedRoleIds: z.array(z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/)).max(100).default([]),
});

export async function updateGuildConfig(formData: FormData) {
  const user = await requireUser();
  const parsed = configSchema.parse({
    guildId: formData.get("guildId"),
    timezone: formData.get("timezone"),
    locale: formData.get("locale"),
    retentionWindowDays: formData.get("retentionWindowDays"),
    onboardingWindowDays: formData.get("onboardingWindowDays"),
    aiInsightsEnabled: formData.get("aiInsightsEnabled") === "on",
    anomalyDetectionEnabled: formData.get("anomalyDetectionEnabled") === "on",
    insightChannelId: formData.get("insightChannelId"),
    weeklyDigestEnabled: formData.get("weeklyDigestEnabled") === "on",
    digestFrequency: formData.get("digestFrequency") ?? "weekly",
    ignoredChannelIds: formData.getAll("ignoredChannelIds"),
    allowedRoleIds: formData.getAll("allowedRoleIds"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);

  const { ignoredChannelIds, allowedRoleIds, ...config } = parsed;
  const data = {
    ...config,
    ignoredChannelIdsJson: JSON.stringify([...new Set(ignoredChannelIds)]),
    allowedRoleIdsJson: JSON.stringify([...new Set(allowedRoleIds)]),
  };

  await getPrisma().guildConfig.upsert({
    where: { guildId: parsed.guildId },
    create: data,
    update: data,
  });

  revalidatePath(`/guild/${parsed.guildId}`);
}
