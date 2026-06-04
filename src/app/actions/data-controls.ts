"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAdminAccess } from "@/lib/auth-access";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { addUtcDays, startOfUtcDay } from "@/lib/utils";

const purgeSchema = z.object({
  guildId: z.string().min(1),
});

export async function purgeOldAnalyticsData(formData: FormData) {
  const user = await requireUser();
  const parsed = purgeSchema.parse({
    guildId: formData.get("guildId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);

  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: parsed.guildId },
    include: { config: true, subscription: true },
  });

  if (!guild) return;

  const plan = effectiveGuildPlan(guild);
  const configuredDays = guild.config?.retentionWindowDays ?? getPlan(plan).limits.historyDays;
  const retentionDays = Math.min(configuredDays, getPlan(plan).limits.historyDays);
  const cutoff = addUtcDays(startOfUtcDay(new Date()), -retentionDays);

  const [messages, voiceSessions, memberMetrics, channelMetrics, inviteMetrics, auditLogs] = await prisma.$transaction([
    prisma.messageEvent.deleteMany({
      where: { guildId: parsed.guildId, createdAt: { lt: cutoff } },
    }),
    prisma.voiceSession.deleteMany({
      where: { guildId: parsed.guildId, startedAt: { lt: cutoff } },
    }),
    prisma.memberDailyMetric.deleteMany({
      where: { guildId: parsed.guildId, date: { lt: cutoff } },
    }),
    prisma.channelDailyMetric.deleteMany({
      where: { guildId: parsed.guildId, date: { lt: cutoff } },
    }),
    prisma.inviteDailyMetric.deleteMany({
      where: { guildId: parsed.guildId, date: { lt: cutoff } },
    }),
    prisma.auditLogEvent.deleteMany({
      where: { guildId: parsed.guildId, createdAt: { lt: cutoff } },
    }),
  ]);

  await prisma.guildInstallEvent.create({
    data: {
      guildId: parsed.guildId,
      eventType: "retention_purge",
      metadataJson: JSON.stringify({
        cutoff: cutoff.toISOString(),
        retentionDays,
        deleted: {
          messages: messages.count,
          voiceSessions: voiceSessions.count,
          memberMetrics: memberMetrics.count,
          channelMetrics: channelMetrics.count,
          inviteMetrics: inviteMetrics.count,
          auditLogs: auditLogs.count,
        },
      }),
    },
  });

  revalidatePath(`/guild/${parsed.guildId}`);
}
