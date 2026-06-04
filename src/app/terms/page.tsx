import Link from "next/link";

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[#071012] px-4 py-10 text-[#e6f4f1] sm:px-6">
      <article className="mx-auto max-w-3xl">
        <Link className="text-sm font-semibold text-teal-300" href="/">
          DiscordBotJp Analytics
        </Link>
        <h1 className="mt-6 text-3xl font-semibold">Terms of Service</h1>
        <p className="mt-4 text-sm leading-7 text-[#aebec3]">
          This draft captures product rules for launch preparation. Review it with counsel before public launch.
        </p>

        <Section title="Use of Service">
          You may use DiscordBotJp Analytics only for Discord servers you own or are authorized to manage. You are
          responsible for notifying your community about analytics and complying with applicable laws.
        </Section>

        <Section title="Discord Platform Rules">
          Customers must follow Discord Developer Terms, Community Guidelines, and any applicable privileged intent
          requirements. Message content analysis is disabled by default and requires explicit configuration and Discord
          approval where applicable. Optional stat counters may update selected Discord channel names when the required
          channel-management permissions are granted.
        </Section>

        <Section title="Billing">
          Paid plans unlock longer history, channel and member drilldowns, weekly comparison, custom segment comparison,
          impact reviews, role segment analytics, moderation operations, exports, API access, and higher insight limits.
          Subscription changes, cancellations, and payment method updates are handled through Stripe Customer Portal.
        </Section>

        <Section title="Data Controls">
          Guild administrators can export available analytics and purge data outside the configured retention window.
          API tokens are customer-controlled and can be revoked from the dashboard. Administrators may share dashboard
          viewing access with selected Discord roles while billing, API token, settings, and deletion controls remain
          limited to users with Manage Server access.
        </Section>

        <Section title="Limitations">
          Analytics are based on events visible to the installed bot and the permissions granted to it. Missing intents,
          missing channel access, outages, or Discord API limitations can affect completeness.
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
