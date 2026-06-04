import NextAuth from "next-auth";
import Discord from "next-auth/providers/discord";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { getPrisma } from "@/lib/prisma";

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(getPrisma()),
  session: {
    strategy: "database",
  },
  pages: {
    signIn: "/",
  },
  providers: [
    Discord({
      clientId: process.env.DISCORD_CLIENT_ID ?? "missing-client-id",
      clientSecret: process.env.DISCORD_CLIENT_SECRET ?? "missing-client-secret",
      authorization: {
        params: {
          scope: "identify email guilds",
        },
      },
    }),
  ],
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === "discord" && user.id && profile) {
        const discordProfile = profile as {
          id?: string;
          username?: string;
          avatar?: string | null;
          locale?: string | null;
        };

        await getPrisma().user.update({
          where: { id: user.id },
          data: {
            discordId: discordProfile.id,
            username: discordProfile.username,
            avatar: discordProfile.avatar,
            locale: discordProfile.locale,
          },
        });
      }

      return true;
    },
    session({ session, user }) {
      if (session.user) {
        session.user.id = user.id;
        session.user.discordId = user.discordId;
        session.user.username = user.username;
      }
      return session;
    },
  },
});
