import "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      discordId?: string | null;
      username?: string | null;
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
  }

  interface User {
    discordId?: string | null;
    username?: string | null;
  }
}
