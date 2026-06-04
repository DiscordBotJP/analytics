import Link from "next/link";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { MetricCard } from "@/components/metric-card";
import { requireUser, assertGuildAccess } from "@/lib/auth-access";
import { getRetentionCohortDrilldown, type CohortBreakdownPoint, type CohortChannelPoint } from "@/lib/cohort-drilldowns";
import { compactNumber, formatHours, percent } from "@/lib/utils";

export default async function CohortDrilldownPage({
  params,
}: {
  params: Promise<{ guildId: string; cohortStart: string }>;
}) {
  const user = await requireUser();
  const { guildId, cohortStart } = await params;
  await assertGuildAccess(user.id, guildId);

  const drilldown = await getRetentionCohortDrilldown(guildId, cohortStart);
  if (!drilldown) notFound();

  return (
    <AppShell userLabel={user.name ?? user.email ?? user.username}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <Link className="inline-flex items-center gap-2 text-sm font-semibold text-teal-300" href={`/guild/${guildId}#retention`}>
              <ArrowLeft size={15} aria-hidden="true" />
              {drilldown.guild.name}
            </Link>
            <p className="mt-4 text-sm font-semibold text-sky-300">{drilldown.guild.plan} · Cohort drilldown</p>
            <h1 className="mt-1 text-2xl font-semibold">{drilldown.cohort.label}</h1>
            <p className="mt-1 text-sm text-[#aebec3]">
              Joined {drilldown.cohort.weekStart} - {drilldown.cohort.weekEnd}
              {drilldown.cohort.matureD7 ? "" : " · D7 still maturing"}
            </p>
          </div>
        </div>

        {!drilldown.allowed ? (
          <Panel title="Premium Cohort Drilldown">
            <Locked text="Cohort drilldowns are available on Pro and Business." />
          </Panel>
        ) : drilldown.totals.joined === 0 ? (
          <Panel title="Cohort Members">
            <EmptyState text="この週に参加したメンバーはまだ同期されていません。" />
          </Panel>
        ) : (
          <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Joined" value={compactNumber(drilldown.totals.joined)} detail="non-bot members in this weekly cohort" />
              <MetricCard label="Activated" value={percent(drilldown.totals.activationRate)} detail={`${compactNumber(drilldown.totals.activated)} members within 7 days`} tone="sky" />
              <MetricCard label="D1 Retention" value={percent(drilldown.totals.day1Retention)} detail={`${compactNumber(drilldown.totals.day1Retained)} retained after day 1`} tone="amber" />
              <MetricCard label="D7 Retention" value={percent(drilldown.totals.day7Retention)} detail={`${compactNumber(drilldown.totals.day7Retained)}/${compactNumber(drilldown.totals.day7Eligible)} eligible`} tone="rose" />
            </section>

            <section className="grid gap-4 xl:grid-cols-[0.85fr_1.15fr]">
              <Panel title="Activation Shape">
                <div className="grid gap-3 sm:grid-cols-2">
                  <MiniStat label="First message" value={compactNumber(drilldown.totals.messageActivated)} />
                  <MiniStat label="First voice" value={compactNumber(drilldown.totals.voiceActivated)} />
                  <MiniStat label="Silent" value={compactNumber(drilldown.totals.silent)} />
                  <MiniStat
                    label="Median first action"
                    value={drilldown.totals.medianHoursToFirstAction === null ? "unknown" : `${drilldown.totals.medianHoursToFirstAction}h`}
                  />
                </div>
              </Panel>

              <Panel title="First Action Channels">
                {drilldown.channelBreakdown.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[620px] text-left text-sm">
                      <thead className="text-xs uppercase text-[#8fa3ad]">
                        <tr className="border-b border-white/10">
                          <th className="py-2 pr-3 font-medium">Channel</th>
                          <th className="px-3 py-2 font-medium">Members</th>
                          <th className="px-3 py-2 font-medium">First actions</th>
                          <th className="px-3 py-2 font-medium">Messages</th>
                          <th className="px-3 py-2 font-medium">Voice</th>
                        </tr>
                      </thead>
                      <tbody>
                        {drilldown.channelBreakdown.map((channel) => (
                          <tr className="border-b border-white/5" key={channel.id}>
                            <td className="py-2 pr-3">
                              <Link className="font-semibold text-teal-200 hover:text-teal-100" href={`/guild/${guildId}/channels/${channel.id}`}>
                                #{channel.label}
                              </Link>
                            </td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(channel.joined)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(channel.activated)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(channel.messages)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{formatHours(channel.voiceSeconds)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState text="初回行動に結びついたチャンネルはまだありません。" />
                )}
              </Panel>
            </section>

            <section className="grid gap-4 xl:grid-cols-2">
              <BreakdownPanel points={drilldown.inviteBreakdown} title="Invite Quality" />
              <BreakdownPanel points={drilldown.roleBreakdown} title="Role Quality" />
            </section>

            <Panel title="Members">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[880px] text-left text-sm">
                  <thead className="text-xs uppercase text-[#8fa3ad]">
                    <tr className="border-b border-white/10">
                      <th className="py-2 pr-3 font-medium">Member</th>
                      <th className="px-3 py-2 font-medium">Joined</th>
                      <th className="px-3 py-2 font-medium">First action</th>
                      <th className="px-3 py-2 font-medium">D1</th>
                      <th className="px-3 py-2 font-medium">D7</th>
                      <th className="px-3 py-2 font-medium">Invite</th>
                      <th className="px-3 py-2 font-medium">Roles</th>
                    </tr>
                  </thead>
                  <tbody>
                    {drilldown.members.map((member) => (
                      <tr className="border-b border-white/5" key={member.userId}>
                        <td className="py-2 pr-3">
                          <Link className="font-semibold text-teal-200 hover:text-teal-100" href={`/guild/${guildId}/members/${member.userId}`}>
                            {member.displayName}
                          </Link>
                          <span className="mt-0.5 block font-mono text-xs text-[#8fa3ad]">{member.userId}</span>
                        </td>
                        <td className="px-3 py-2 text-xs text-[#8fa3ad]">{new Date(member.joinedAt).toLocaleString("ja-JP")}</td>
                        <td className="px-3 py-2 text-[#d7e8e4]">
                          {member.firstActionAt ? `${member.firstActionType} · ${member.hoursToFirstAction}h` : "silent"}
                        </td>
                        <td className="px-3 py-2 text-[#d7e8e4]">{member.retainedD1 ? "yes" : "no"}</td>
                        <td className="px-3 py-2 text-[#d7e8e4]">{member.retainedD7 === null ? "maturing" : member.retainedD7 ? "yes" : "no"}</td>
                        <td className="px-3 py-2 font-mono text-xs text-[#8fa3ad]">{member.inviteCode ?? "unknown"}</td>
                        <td className="px-3 py-2 text-xs text-[#aebec3]">{member.roles.map((role) => role.name).join(", ") || "none"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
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

function BreakdownPanel({ points, title }: { points: CohortBreakdownPoint[]; title: string }) {
  return (
    <Panel title={title}>
      {points.length > 0 ? (
        <BreakdownTable points={points} />
      ) : (
        <EmptyState text="このコホートの内訳はまだありません。" />
      )}
    </Panel>
  );
}

function BreakdownTable({ points }: { points: Array<CohortBreakdownPoint | CohortChannelPoint> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="text-xs uppercase text-[#8fa3ad]">
          <tr className="border-b border-white/10">
            <th className="py-2 pr-3 font-medium">Segment</th>
            <th className="px-3 py-2 font-medium">Joined</th>
            <th className="px-3 py-2 font-medium">Activated</th>
            <th className="px-3 py-2 font-medium">D7</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr className="border-b border-white/5" key={point.id}>
              <td className="py-2 pr-3 text-[#d7e8e4]">{point.label}</td>
              <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(point.joined)}</td>
              <td className="px-3 py-2 text-[#d7e8e4]">{percent(point.activationRate)}</td>
              <td className="px-3 py-2 text-[#d7e8e4]">{percent(point.d7Retention)}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
