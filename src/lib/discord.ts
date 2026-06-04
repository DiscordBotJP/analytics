import { z } from "zod";

const DISCORD_API = "https://discord.com/api/v10";

export const DISCORD_PERMISSIONS = {
  ADMINISTRATOR: BigInt(1) << BigInt(3),
  MANAGE_CHANNELS: BigInt(1) << BigInt(4),
  VIEW_AUDIT_LOG: BigInt(1) << BigInt(7),
  MANAGE_GUILD: BigInt(1) << BigInt(5),
  VIEW_CHANNEL: BigInt(1) << BigInt(10),
  SEND_MESSAGES: BigInt(1) << BigInt(11),
  EMBED_LINKS: BigInt(1) << BigInt(14),
  READ_MESSAGE_HISTORY: BigInt(1) << BigInt(16),
  USE_APPLICATION_COMMANDS: BigInt(1) << BigInt(31),
} as const;

export const REQUIRED_BOT_PERMISSION_FLAGS = [
  { key: "MANAGE_GUILD", label: "Manage Server", value: DISCORD_PERMISSIONS.MANAGE_GUILD },
  { key: "MANAGE_CHANNELS", label: "Manage Channels", value: DISCORD_PERMISSIONS.MANAGE_CHANNELS },
  { key: "VIEW_AUDIT_LOG", label: "View Audit Log", value: DISCORD_PERMISSIONS.VIEW_AUDIT_LOG },
  { key: "VIEW_CHANNEL", label: "View Channels", value: DISCORD_PERMISSIONS.VIEW_CHANNEL },
  { key: "SEND_MESSAGES", label: "Send Messages", value: DISCORD_PERMISSIONS.SEND_MESSAGES },
  { key: "EMBED_LINKS", label: "Embed Links", value: DISCORD_PERMISSIONS.EMBED_LINKS },
  { key: "READ_MESSAGE_HISTORY", label: "Read Message History", value: DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY },
  {
    key: "USE_APPLICATION_COMMANDS",
    label: "Use Application Commands",
    value: DISCORD_PERMISSIONS.USE_APPLICATION_COMMANDS,
  },
] as const;

export const REQUIRED_BOT_PERMISSIONS =
  DISCORD_PERMISSIONS.MANAGE_GUILD |
  DISCORD_PERMISSIONS.MANAGE_CHANNELS |
  DISCORD_PERMISSIONS.VIEW_AUDIT_LOG |
  DISCORD_PERMISSIONS.VIEW_CHANNEL |
  DISCORD_PERMISSIONS.SEND_MESSAGES |
  DISCORD_PERMISSIONS.EMBED_LINKS |
  DISCORD_PERMISSIONS.READ_MESSAGE_HISTORY |
  DISCORD_PERMISSIONS.USE_APPLICATION_COMMANDS;

export function getMissingBotPermissions(permissionValue?: string | bigint | null) {
  const permissions = typeof permissionValue === "bigint" ? permissionValue : BigInt(permissionValue ?? "0");
  const hasAdministrator = (permissions & DISCORD_PERMISSIONS.ADMINISTRATOR) !== BigInt(0);
  if (hasAdministrator) return [];
  return REQUIRED_BOT_PERMISSION_FLAGS.filter((permission) => (permissions & permission.value) === BigInt(0)).map(
    (permission) => permission.key,
  );
}

export function getBotPermissionLabel(permissionKey: string) {
  return REQUIRED_BOT_PERMISSION_FLAGS.find((permission) => permission.key === permissionKey)?.label ?? permissionKey;
}

export const discordGuildSchema = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string().nullable().optional(),
  owner: z.boolean().optional(),
  permissions: z.string().optional(),
  approximate_member_count: z.number().optional(),
  features: z.array(z.string()).optional(),
});

export type DiscordUserGuild = z.infer<typeof discordGuildSchema> & {
  canManage: boolean;
  botInstalled: boolean;
};

export function canManageDiscordGuild(permissions?: string | null) {
  if (!permissions) return false;
  const bitset = BigInt(permissions);
  return (
    (bitset & DISCORD_PERMISSIONS.ADMINISTRATOR) !== BigInt(0) ||
    (bitset & DISCORD_PERMISSIONS.MANAGE_GUILD) !== BigInt(0)
  );
}

export function getDiscordInviteUrl(guildId?: string) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  if (!clientId) return "#missing-discord-client-id";

  const params = new URLSearchParams({
    client_id: clientId,
    permissions: REQUIRED_BOT_PERMISSIONS.toString(),
    scope: "bot applications.commands",
  });

  if (guildId) {
    params.set("guild_id", guildId);
    params.set("disable_guild_select", "true");
  }

  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export async function fetchDiscordGuilds(accessToken: string) {
  const response = await fetch(`${DISCORD_API}/users/@me/guilds`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    next: { revalidate: 60 },
  });

  if (!response.ok) {
    throw new Error(`Discord guild fetch failed: ${response.status}`);
  }

  const payload = z.array(discordGuildSchema).parse(await response.json());

  return payload.map((guild) => ({
    ...guild,
    canManage: Boolean(guild.owner) || canManageDiscordGuild(guild.permissions),
    botInstalled: false,
  }));
}

export function getDiscordCdnIcon(guildId: string, icon?: string | null) {
  if (!icon) return null;
  const ext = icon.startsWith("a_") ? "gif" : "png";
  return `https://cdn.discordapp.com/icons/${guildId}/${icon}.${ext}`;
}
