import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { fetchDiscordGuilds } from "@/lib/discord";
import { getPrisma } from "@/lib/prisma";
import { safeJson } from "@/lib/utils";

export async function requireUser() {
  const session = await auth();
  if (!session?.user?.id) redirect("/");
  return session.user;
}

export async function getDiscordAccessToken(userId: string) {
  const prisma = getPrisma();
  const account = await prisma.account.findFirst({
    where: { userId, provider: "discord" },
    select: {
      id: true,
      access_token: true,
      refresh_token: true,
      expires_at: true,
      token_type: true,
      scope: true,
    },
  });

  if (!account?.access_token) return null;

  const expiresAt = account.expires_at ? account.expires_at * 1000 : null;
  if (!expiresAt || expiresAt > Date.now() + 60_000) {
    return account.access_token;
  }

  if (!account.refresh_token) return null;

  const refreshed = await refreshDiscordToken(account.refresh_token).catch(() => null);
  if (!refreshed?.access_token) return null;

  await prisma.account.update({
    where: { id: account.id },
    data: {
      access_token: refreshed.access_token,
      refresh_token: refreshed.refresh_token ?? account.refresh_token,
      expires_at: Math.floor(Date.now() / 1000) + refreshed.expires_in,
      token_type: refreshed.token_type ?? account.token_type,
      scope: refreshed.scope ?? account.scope,
    },
  });

  return refreshed.access_token;
}

async function refreshDiscordToken(refreshToken: string) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;

  if (!clientId || !clientSecret) return null;

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });

  const response = await fetch("https://discord.com/api/v10/oauth2/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) return null;

  return (await response.json()) as {
    access_token: string;
    token_type?: string;
    expires_in: number;
    refresh_token?: string;
    scope?: string;
  };
}

export async function getManageableGuilds(userId: string) {
  const prisma = getPrisma();
  const token = await getDiscordAccessToken(userId);
  if (!token) return [];

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { discordId: true },
  });

  const [discordGuilds, installedGuilds, roleMemberships] = await Promise.all([
    fetchDiscordGuilds(token),
    prisma.discordGuild.findMany({
      select: {
        id: true,
        name: true,
        icon: true,
        botJoinedAt: true,
        botLeftAt: true,
        config: { select: { allowedRoleIdsJson: true } },
      },
    }),
    user?.discordId
      ? prisma.guildMemberRole.findMany({
          where: { member: { userId: user.discordId } },
          select: { guildId: true, roleId: true },
        })
      : Promise.resolve([]),
  ]);

  const installed = new Map(installedGuilds.map((guild) => [guild.id, guild]));
  const userRolesByGuild = new Map<string, Set<string>>();
  for (const membership of roleMemberships) {
    const roles = userRolesByGuild.get(membership.guildId) ?? new Set<string>();
    roles.add(membership.roleId);
    userRolesByGuild.set(membership.guildId, roles);
  }

  return discordGuilds
    .map((guild) => {
      const local = installed.get(guild.id);
      const allowedRoleIds = safeJson<string[]>(local?.config?.allowedRoleIdsJson, []);
      const userRoleIds = userRolesByGuild.get(guild.id) ?? new Set<string>();
      const hasAllowedRole = allowedRoleIds.some((roleId) => userRoleIds.has(roleId));

      return {
        ...guild,
        canView: guild.canManage || hasAllowedRole,
        accessRole: guild.canManage ? (guild.owner ? "OWNER" : "ADMIN") : "ROLE",
        allowedRoleAccess: !guild.canManage && hasAllowedRole,
        botInstalled: Boolean(local?.botJoinedAt && !local.botLeftAt),
        localName: local?.name,
        localIcon: local?.icon,
      };
    })
    .filter((guild) => guild.canView)
    .map((guild) => ({
      ...guild,
      name: guild.localName ?? guild.name,
      icon: guild.localIcon ?? guild.icon,
    }));
}

export async function assertGuildAccess(userId: string, guildId: string) {
  const guilds = await getManageableGuilds(userId);
  const guild = guilds.find((item) => item.id === guildId);

  if (!guild) {
    const storedAccess = await getPrisma().guildAccess.findUnique({
      where: { userId_guildId: { userId, guildId } },
    });

    if (!storedAccess || storedAccess.role === "VIEWER") redirect("/dashboard");
    return storedAccess;
  }

  if (!guild.canManage) {
    await getPrisma().guildAccess.upsert({
      where: { userId_guildId: { userId, guildId } },
      create: {
        userId,
        guildId,
        permissions: guild.permissions ?? "0",
        role: "VIEWER",
      },
      update: {
        permissions: guild.permissions ?? "0",
        role: "VIEWER",
        lastSeenAt: new Date(),
      },
    });
    return guild;
  }

  await upsertAdminGuildAccess(userId, guild);
  return guild;
}

export async function assertGuildAdminAccess(userId: string, guildId: string) {
  const guilds = await getManageableGuilds(userId);
  const guild = guilds.find((item) => item.id === guildId && item.canManage);

  if (!guild) {
    const storedAccess = await getPrisma().guildAccess.findUnique({
      where: { userId_guildId: { userId, guildId } },
    });

    if (!storedAccess || storedAccess.role === "VIEWER") redirect("/dashboard");
    return storedAccess;
  }

  await upsertAdminGuildAccess(userId, guild);
  return guild;
}

async function upsertAdminGuildAccess(
  userId: string,
  guild: Awaited<ReturnType<typeof getManageableGuilds>>[number],
) {
  const prisma = getPrisma();
  await prisma.discordGuild.upsert({
    where: { id: guild.id },
    create: {
      id: guild.id,
      name: guild.name,
      icon: guild.icon ?? null,
      memberCountEstimate: guild.approximate_member_count ?? 0,
      featuresJson: JSON.stringify(guild.features ?? []),
      config: { create: {} },
      subscription: { create: {} },
    },
    update: {
      name: guild.name,
      icon: guild.icon ?? null,
      memberCountEstimate: guild.approximate_member_count ?? 0,
      featuresJson: JSON.stringify(guild.features ?? []),
    },
  });

  await prisma.guildAccess.upsert({
    where: { userId_guildId: { userId, guildId: guild.id } },
    create: {
      userId,
      guildId: guild.id,
      permissions: guild.permissions ?? "0",
      role: guild.owner ? "OWNER" : "ADMIN",
    },
    update: {
      permissions: guild.permissions ?? "0",
      role: guild.owner ? "OWNER" : "ADMIN",
      lastSeenAt: new Date(),
    },
  });
}
