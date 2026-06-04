import Link from "next/link";

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[#071012] px-4 py-10 text-[#e6f4f1] sm:px-6">
      <article className="mx-auto max-w-3xl">
        <Link className="text-sm font-semibold text-teal-300" href="/">
          DiscordBotJp Analytics
        </Link>
        <h1 className="mt-6 text-3xl font-semibold">Privacy Policy</h1>
        <p className="mt-4 text-sm leading-7 text-[#aebec3]">
          This draft describes the product&apos;s intended data handling. Review it with counsel before public launch.
        </p>

        <Section title="Data We Collect">
          We collect Discord OAuth profile identifiers, manageable guild metadata, message event metadata, channel IDs,
          member IDs, voice session durations, guild member join/leave timestamps when enabled, and audit log metadata.
          Message content is not stored by default.
        </Section>

        <Section title="Discord OAuth Scopes">
          The web app requests `identify`, `email`, and `guilds` so server administrators can sign in and manage only the
          guilds where they have appropriate Discord permissions.
        </Section>

        <Section title="Retention">
          Each guild has a configurable retention window. Administrators can purge analytics data older than that window
          from the dashboard. Export and purge events are recorded in the product audit trail.
        </Section>

        <Section title="Sharing">
          Analytics data is used to operate the service, provide dashboards, support billing, and expose customer-enabled
          exports or API access. We do not sell Discord message metadata.
        </Section>

        <Section title="Contact">
          Replace this section with the operating company&apos;s legal contact before launch.
        </Section>
      </article>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8 border-t border-white/10 pt-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-3 text-sm leading-7 text-[#aebec3]">{children}</p>
    </section>
  );
}
