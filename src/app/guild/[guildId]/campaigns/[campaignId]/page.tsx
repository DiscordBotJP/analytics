import Link from "next/link";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { MetricCard } from "@/components/metric-card";
import { requireUser, assertGuildAccess } from "@/lib/auth-access";
import { getInviteCampaignDrilldown } from "@/lib/campaign-drilldowns";
import { compactNumber, formatHours, percent } from "@/lib/utils";

export default async function CampaignDrilldownPage({
  params,
}: {
  params: Promise<{ guildId: string; campaignId: string }>;
}) {
  const user = await requireUser();
  const { guildId, campaignId } = await params;
  await assertGuildAccess(user.id, guildId);

  const drilldown = await getInviteCampaignDrilldown(guildId, campaignId);
  if (!drilldown) notFound();

  return (
    <AppShell userLabel={user.name ?? user.email ?? user.username}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <Link className="inline-flex items-center gap-2 text-sm font-semibold text-teal-300" href={`/guild/${guildId}#acquisition`}>
              <ArrowLeft size={15} aria-hidden="true" />
              {drilldown.guild.name}
            </Link>
            <p className="mt-4 text-sm font-semibold text-sky-300">{drilldown.guild.plan} · Invite campaign drilldown</p>
            <h1 className="mt-1 text-2xl font-semibold">{drilldown.campaign.name}</h1>
            <p className="mt-1 text-sm text-[#aebec3]">
              {drilldown.campaign.source ?? "source n/a"} · {drilldown.campaign.owner ?? "owner n/a"} · last {drilldown.windowDays} days
            </p>
          </div>
        </div>

        {!drilldown.allowed ? (
          <Panel title="Premium Campaign Drilldown">
            <Locked text="Invite campaign drilldowns are available on Pro and Business." />
          </Panel>
        ) : (
          <>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard label="Joins" value={compactNumber(drilldown.totals.joins)} detail={`${compactNumber(drilldown.totals.invites)} invite codes`} />
              <MetricCard label="Activation" value={percent(drilldown.totals.activationRate)} detail={`${compactNumber(drilldown.totals.activated)} activated`} tone="sky" />
              <MetricCard label="D7 Retention" value={percent(drilldown.totals.d7Retention)} detail={`${compactNumber(drilldown.totals.retainedD7)}/${compactNumber(drilldown.totals.day7Eligible)} eligible`} tone="amber" />
              <MetricCard label="Current Uses" value={compactNumber(drilldown.totals.currentUses)} detail="latest synced Discord invite uses" tone="rose" />
            </section>

            {drilldown.campaign.notes ? (
              <Panel title="Campaign Notes">
                <p className="text-sm leading-6 text-[#aebec3]">{drilldown.campaign.notes}</p>
              </Panel>
            ) : null}

            <section className="grid gap-4 xl:grid-cols-[1fr_0.9fr]">
              <Panel title="Invite Codes">
                {drilldown.invites.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-sm">
                      <thead className="text-xs uppercase text-[#8fa3ad]">
                        <tr className="border-b border-white/10">
                          <th className="py-2 pr-3 font-medium">Code</th>
                          <th className="px-3 py-2 font-medium">Joins</th>
                          <th className="px-3 py-2 font-medium">Activation</th>
                          <th className="px-3 py-2 font-medium">D7</th>
                          <th className="px-3 py-2 font-medium">Channel</th>
                          <th className="px-3 py-2 font-medium">Inviter</th>
                        </tr>
                      </thead>
                      <tbody>
                        {drilldown.invites.map((invite) => (
                          <tr className="border-b border-white/5" key={invite.code}>
                            <td className="py-2 pr-3 font-mono text-xs text-teal-200">{invite.code}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{compactNumber(invite.joins)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{percent(invite.activationRate)}</td>
                            <td className="px-3 py-2 text-[#d7e8e4]">{percent(invite.d7Retention)}</td>
                            <td className="px-3 py-2 text-xs text-[#8fa3ad]">{invite.channelName ?? invite.channelId ?? "unknown"}</td>
                            <td className="px-3 py-2 font-mono text-xs text-[#8fa3ad]">{invite.inviterId ?? "unknown"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState text="この campaign に割り当てられた invite code はありません。" />
                )}
              </Panel>

              <Panel title="First Action Channels">
                {drilldown.channels.length > 0 ? (
                  <div className="space-y-2">
                    {drilldown.channels.map((channel) => (
                      <div className="rounded-lg border border-white/10 bg-[#071012] p-3" key={channel.id}>
                        <div className="flex items-center justify-between gap-3">
                          <Link className="truncate font-semibold text-teal-200 hover:text-teal-100" href={`/guild/${guildId}/channels/${channel.id}`}>
                            #{channel.label}
                          </Link>
                          <span className="text-xs text-[#8fa3ad]">{compactNumber(channel.firstActions)} first actions</span>
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-[#aebec3]">
                          <span>{compactNumber(channel.members)} members</span>
                          <span>{compactNumber(channel.messages)} messages</span>
                          <span>{formatHours(channel.voiceSeconds)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState text="初回行動に結びついたチャンネルはまだありません。" />
                )}
              </Panel>
            </section>

            <Panel title="Members">
              {drilldown.members.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="text-xs uppercase text-[#8fa3ad]">
                      <tr className="border-b border-white/10">
                        <th className="py-2 pr-3 font-medium">Member</th>
                        <th className="px-3 py-2 font-medium">Joined</th>
                        <th className="px-3 py-2 font-medium">Invite</th>
                        <th className="px-3 py-2 font-medium">First action</th>
                        <th className="px-3 py-2 font-medium">D7</th>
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
                          <td className="px-3 py-2 font-mono text-xs text-[#8fa3ad]">{member.inviteCode ?? "unknown"}</td>
                          <td className="px-3 py-2 text-[#d7e8e4]">
                            {member.firstActionAt ? `${member.firstActionType} · ${member.hoursToFirstAction}h` : "silent"}
                          </td>
                          <td className="px-3 py-2 text-[#d7e8e4]">{member.retainedD7 === null ? "maturing" : member.retainedD7 ? "yes" : "no"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState text="この campaign から参加したメンバーはまだ同期されていません。" />
              )}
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
