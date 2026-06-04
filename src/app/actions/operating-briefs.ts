"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAdminAccess } from "@/lib/auth-access";
import { sendGuildOperatingBrief } from "@/lib/brief-delivery";
import { getPrisma } from "@/lib/prisma";

const sendBriefSchema = z.object({
  guildId: z.string().min(1),
  days: z.coerce.number().int().min(7).max(1095).default(30),
});

export async function sendOperatingBriefNow(formData: FormData) {
  const user = await requireUser();
  const parsed = sendBriefSchema.parse({
    guildId: formData.get("guildId"),
    days: formData.get("days") ?? 30,
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);

  const result = await sendGuildOperatingBrief(parsed.guildId, {
    force: true,
    requestedDays: parsed.days,
  });

  await getPrisma().guildInstallEvent.create({
    data: {
      guildId: parsed.guildId,
      eventType: "brief_send_requested",
      metadataJson: JSON.stringify({
        ...result,
        requestedBy: user.id,
        windowDays: parsed.days,
      }),
    },
  }).catch(() => undefined);

  revalidatePath(`/guild/${parsed.guildId}`);
}
