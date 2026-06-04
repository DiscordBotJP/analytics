import type { NextRequest } from "next/server";
import { auth } from "@/auth";
import { getManageableGuilds } from "@/lib/auth-access";
import { hashApiToken } from "@/lib/api-tokens";
import { effectiveGuildPlan, getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";

export type ApiAuthResult =
  | { ok: true; actor: "session"; userId: string }
  | { ok: true; actor: "token"; tokenId: string; apiRequestsPerMinute: number }
  | { ok: false; status: number; error: string };

export async function authorizeGuildRequest(request: NextRequest, guildId: string): Promise<ApiAuthResult> {
  const bearer = readBearerToken(request);
  if (bearer) {
    return authorizeBearer(guildId, bearer);
  }

  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, status: 401, error: "Authentication required" };
  }

  const prisma = getPrisma();
  const storedAccess = await prisma.guildAccess.findUnique({
    where: { userId_guildId: { userId: session.user.id, guildId } },
    select: { id: true, role: true },
  });

  if (!storedAccess || storedAccess.role === "VIEWER") {
    const manageableGuilds = await getManageableGuilds(session.user.id);
    if (!manageableGuilds.some((guild) => guild.id === guildId)) {
      return { ok: false, status: 403, error: "Guild access denied" };
    }
  }

  return { ok: true, actor: "session", userId: session.user.id };
}

async function authorizeBearer(guildId: string, token: string): Promise<ApiAuthResult> {
  const prisma = getPrisma();
  const apiToken = await prisma.apiToken.findUnique({
    where: { tokenHash: hashApiToken(token) },
    include: {
      guild: {
        include: {
          config: true,
          subscription: true,
        },
      },
    },
  });

  if (!apiToken || apiToken.guildId !== guildId || apiToken.revokedAt) {
    return { ok: false, status: 401, error: "Invalid API token" };
  }

  if (apiToken.expiresAt && apiToken.expiresAt < new Date()) {
    return { ok: false, status: 401, error: "Expired API token" };
  }

  const plan = effectiveGuildPlan(apiToken.guild);
  const limits = getPlan(plan).limits;
  if (!limits.apiAccess) {
    return { ok: false, status: 402, error: "API access requires Business plan" };
  }

  await prisma.apiToken.update({
    where: { id: apiToken.id },
    data: { lastUsedAt: new Date() },
  });

  return { ok: true, actor: "token", tokenId: apiToken.id, apiRequestsPerMinute: limits.apiRequestsPerMinute };
}

function readBearerToken(request: NextRequest) {
  const header = request.headers.get("authorization");
  if (!header?.toLowerCase().startsWith("bearer ")) return null;
  return header.slice("bearer ".length).trim();
}
