import Link from "next/link";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { notFound } from "next/navigation";
import { ActivityChart, ChannelChart } from "@/components/analytics-charts";
import { AppShell } from "@/components/app-shell";
import { MetricCard } from "@/components/metric-card";
import { requireUser, assertGuildAccess } from "@/lib/auth-access";
import { getMemberDrilldown } from "@/lib/drilldowns";
import { compactNumber, formatHours, percent } from "@/lib/utils";

export default async function MemberDrilldownPage({
  params,
}: {
  params: Promise<{ guildId: string; memberId: string }>;
}) {
  const user = await requireUser();
  const { guildId, memberId } = await params;
  await assertGuildAccess(user.id, guildId);

  const drilldown = await getMemberDrilldown(guildId, memberId, 30);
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
            <p className="mt-4 text-sm font-semibold text-sky-300">{drilldown.guild.plan} · Member drilldown</p>
            <h1 className="mt-1 text-2xl font-semibold">{drilldown.member.displayName}</h1>
            <p className="mt-1 font-mono text-xs text-[#8fa3ad]">{drilldown.member.userId}</p>
          </div>
        </div>

        {!drilldown.allowed ? (
          <Panel title="Premium Drilldown">
            <Locked text="Channel and member drilldowns are available on Pro and Business." />
          </Panel>
        ) : (
          <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Messages" value={compactNumber(drilldown.totals.messages)} detail={`${drilldown.windowDays} day metadata count`} tone="sky" />
              <MetricCard label="Active Days" value={compactNumber(drilldown.totals.activeDays)} detail="days with message or voice activity" tone="amber" />
              <MetricCard label="Voice" value={formatHours(drilldown.totals.voiceSeconds)} detail="completed voice sessions" tone="rose" />
              <MetricCard label="Channels" value={compactNumber(drilldown.totals.activeChannels)} detail="channels with activity" />
            </section>

            <section className="grid gap-4 xl:grid-cols-[1.25fr_0.75fr]">
              <Panel title="Member Activity">
                <ActivityChart data={drilldown.daily} />
              </Panel>

              <Panel title="Profile Context">
                <div className="space-y-3 text-sm">
                  <ProfileRow label="Joined" value={formatDate(drilldown.member.joinedAt)} />
                  <ProfileRow label="First message" value={formatDate(drilldown.member.firstMessageAt)} />
                  <ProfileRow label="First voice" value={formatDate(drilldown.member.firstVoiceAt)} />
                  <ProfileRow label="Last active" value={formatDate(drilldown.member.lastActiveAt)} />
                  <ProfileRow label="Invite" value={drilldown.member.inviteCode ?? "unknown"} />
                </div>
              </Panel>
            </section>

            <section className="grid gap-4 xl:grid-cols-[1.1fr_0.9fr]">
              <Panel title="Channel Mix">
                {drilldown.channels.length > 0 ? (
                  <>
                    <ChannelChart data={drilldown.channels} />
                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[560px] text-left text-sm">
                        <thead className="text-xs uppercase text-[#8fa3ad]">
                          <tr className="border-b border-white/10">
                            <th className="py-2 pr-3 font-medium">Channel</th>
                            <th className="px-3 py-2 font-medium">Messages</th>
                            <th className="px-3 py-2 font-medium">Voice</th>
                          </tr>
                        </thead>
                        <tbody>
                          {drilldown.channels.map((channel) => (
                            <tr className="border-b border-white/5" key={channel.id}>
                              <td className="py-2 pr-3">
                                <Link className="font-semibold text-teal-200 hover:text-teal-100" href={`/guild/${guildId}/channels/${channel.id}`}>
                                  #{channel.name}
                                </Link>
                              </td>
                              <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(channel.messages)}</td>
                              <td className="px-3 py-2 text-[#d7e8e4]">{channel.voiceHours}h</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <EmptyState text="このメンバーの直近アクティビティはまだありません。" />
                )}
              </Panel>

              <Panel title="Roles and Message Shape">
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                  <MiniStat label="Attachment rate" value={percent(drilldown.totals.attachmentRate)} />
                  <MiniStat label="Mention rate" value={percent(drilldown.totals.mentionRate)} />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {drilldown.member.roles.length > 0 ? (
                    drilldown.member.roles.map((role) => (
                      <span className="inline-flex items-center gap-2 rounded-md border border-white/10 bg-[#071012] px-2 py-1 text-xs text-[#d7e8e4]" key={role.id}>
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: roleColor(role.color) }} />
                        {role.name}
                      </span>
                    ))
                  ) : (
                    <p className="text-sm text-[#8fa3ad]">No synced roles.</p>
                  )}
                </div>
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

function ProfileRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#071012] px-3 py-2">
      <span className="text-[#8fa3ad]">{label}</span>
      <span className="text-right text-[#d7e8e4]">{value}</span>
    </div>
  );
}

function formatDate(value: string | null) {
  if (!value) return "unknown";
  return new Date(value).toLocaleString("ja-JP");
}

function roleColor(color: number) {
  if (!color) return "#64748b";
  return `#${color.toString(16).padStart(6, "0")}`;
}
