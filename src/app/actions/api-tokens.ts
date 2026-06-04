"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser, assertGuildAdminAccess } from "@/lib/auth-access";
import { createPlainApiToken } from "@/lib/api-tokens";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

export type ApiTokenActionState = {
  token?: string;
  error?: string;
  name?: string;
};

const createTokenSchema = z.object({
  guildId: z.string().min(1),
  name: z.string().trim().min(1).max(80),
});

const revokeTokenSchema = z.object({
  guildId: z.string().min(1),
  tokenId: z.string().min(1),
});

export async function createApiToken(
  _previousState: ApiTokenActionState,
  formData: FormData,
): Promise<ApiTokenActionState> {
  const user = await requireUser();
  const parsed = createTokenSchema.parse({
    guildId: formData.get("guildId"),
    name: formData.get("name"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);

  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: parsed.guildId },
    include: { config: true, subscription: true },
  });

  const plan = effectiveGuildPlan(guild);
  if (!getPlan(plan).limits.apiAccess) {
    return { error: "API token requires Business plan." };
  }

  const generated = createPlainApiToken();
  await prisma.apiToken.create({
    data: {
      guildId: parsed.guildId,
      name: parsed.name,
      tokenPrefix: generated.prefix,
      tokenHash: generated.hash,
    },
  });

  revalidatePath(`/guild/${parsed.guildId}`);
  return { token: generated.token, name: parsed.name };
}

export async function revokeApiToken(formData: FormData) {
  const user = await requireUser();
  const parsed = revokeTokenSchema.parse({
    guildId: formData.get("guildId"),
    tokenId: formData.get("tokenId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);

  await getPrisma().apiToken.updateMany({
    where: { id: parsed.tokenId, guildId: parsed.guildId },
    data: { revokedAt: new Date() },
  });

  revalidatePath(`/guild/${parsed.guildId}`);
}
