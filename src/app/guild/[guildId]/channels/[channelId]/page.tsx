import Link from "next/link";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ActivityChart } from "@/components/analytics-charts";
import { MetricCard } from "@/components/metric-card";
import { requireUser, assertGuildAccess } from "@/lib/auth-access";
import { getChannelDrilldown } from "@/lib/drilldowns";
import { compactNumber, formatHours, percent } from "@/lib/utils";

export default async function ChannelDrilldownPage({
  params,
}: {
  params: Promise<{ guildId: string; channelId: string }>;
}) {
  const user = await requireUser();
  const { guildId, channelId } = await params;
  await assertGuildAccess(user.id, guildId);

  const drilldown = await getChannelDrilldown(guildId, channelId, 30);
  if (!drilldown) notFound();

  return (
    <AppShell userLabel={user.name ?? user.email ?? user.username}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <Link className="inline-flex items-center gap-2 text-sm font-semibold text-teal-300" href={`/guild/${guildId}`}>
              <ArrowLeft size={15} aria-hidden="true" />
              {drilldown.guild.name}
            </Link>
            <p className="mt-4 text-sm font-semibold text-sky-300">{drilldown.guild.plan} · Channel drilldown</p>
            <h1 className="mt-1 text-2xl font-semibold">#{drilldown.channel.name}</h1>
            <p className="mt-1 text-sm text-[#aebec3]">
              {drilldown.channel.type} · {drilldown.windowDays} days
              {drilldown.channel.ignored ? " · ignored in guild-level metrics" : ""}
            </p>
          </div>
        </div>

        {!drilldown.allowed ? (
          <Panel title="Premium Drilldown">
            <Locked text="Channel and member drilldowns are available on Pro and Business." />
          </Panel>
        ) : (
          <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Messages" value={compactNumber(drilldown.totals.messages)} detail="metadata-only event count" tone="sky" />
              <MetricCard label="Active Members" value={compactNumber(drilldown.totals.activeMembers)} detail="unique contributors in this channel" tone="amber" />
              <MetricCard label="Voice" value={formatHours(drilldown.totals.voiceSeconds)} detail="completed sessions in this channel" tone="rose" />
              <MetricCard label="Content Seen" value={percent(drilldown.totals.contentSeenRate)} detail="Message Content Intent coverage" />
            </section>

            <section className="grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
              <Panel title="Channel Activity">
                <ActivityChart data={drilldown.daily} />
              </Panel>

              <Panel title="Message Shape">
                <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-1">
                  <MiniStat label="Attachment rate" value={percent(drilldown.totals.attachmentRate)} />
                  <MiniStat label="Mention rate" value={percent(drilldown.totals.mentionRate)} />
                  <MiniStat label="Active members" value={compactNumber(drilldown.totals.activeMembers)} />
                </div>
              </Panel>
            </section>

            <section className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
              <Panel title="Top Members">
                {drilldown.topMembers.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[620px] text-left text-sm">
                      <thead className="text-xs uppercase text-[#8fa3ad]">
                        <tr className="border-b border-white/10">
                          <th className="py-2 pr-3 font-medium">Member</th>
                          <th className="px-3 py-2 font-medium">Messages</th>
                          <th className="px-3 py-2 font-medium">Voice</th>
                          <th className="px-3 py-2 font-medium">Last active</th>
                        </tr>
                      </thead>
                      <tbody>
                        {drilldown.topMembers.map((member) => (
                          <tr className="border-b border-white/5" key={member.userId}>
                            <td className="py-2 pr-3">
                              <Link className="font-semibold text-teal-200 hover:text-teal-100" href={`/guild/${guildId}/members/${member.userId}`}>
                                {member.displayName}
                              </Link>
                              <span className="mt-0.5 block font-mono text-xs text-[#8fa3ad]">{member.userId}</span>
                            </td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(member.messages)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{formatHours(member.voiceSeconds)}</td>
                            <td className="px-3 py-2 text-xs text-[#8fa3ad]">
                              {member.lastActiveAt ? new Date(member.lastActiveAt).toLocaleString("ja-JP") : "unknown"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState text="このチャンネルの直近アクティビティはまだありません。" />
                )}
              </Panel>

              <Panel title="Message Types">
                {drilldown.messageTypes.length > 0 ? (
                  <div className="space-y-2">
                    {drilldown.messageTypes.map((type) => (
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#071012] px-3 py-2 text-sm" key={type.type}>
                        <span className="font-mono text-xs text-[#c8d7d3]">{type.type}</span>
                        <span className="text-[#d7e8e4]">{compactNumber(type.count)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState text="message type の内訳はまだありません。" />
                )}
              </Panel>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.035] p-4">
      <h2 className="mb-4 text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Locked({ text }: { text: string }) {
  return (
    <div className="flex h-72 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-white/15 text-center text-sm text-[#8fa3ad]">
      <LockKeyhole className="text-teal-300" size={22} aria-hidden="true" />
      {text}
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="grid h-64 place-items-center rounded-lg border border-dashed border-white/15 text-center text-sm text-[#8fa3ad]">
      {text}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/10 bg-[#071012] p-3">
      <p className="text-xs text-[#8fa3ad]">{label}</p>
      <p className="mt-1 text-lg font-semibold text-[#e6f4f1]">{value}</p>
    </div>
  );
}
