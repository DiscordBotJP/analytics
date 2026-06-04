import Link from "next/link";
import { AlertCircle, Bot, CheckCircle2, ExternalLink, Rocket, ShieldCheck, TriangleAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { requireUser, getManageableGuilds } from "@/lib/auth-access";
import { getDiscordCdnIcon, getDiscordInviteUrl } from "@/lib/discord";
import {
  getLaunchReadiness,
  LAUNCH_READINESS_STATUS_LABELS,
  type LaunchReadinessCategory,
  type LaunchReadinessItem,
  type LaunchReadinessStatus,
} from "@/lib/launch-readiness";

const LAUNCH_CATEGORY_LABELS: Record<LaunchReadinessCategory, string> = {
  discord: "Discord",
  billing: "Billing",
  legal: "Legal",
  operations: "Operations",
  data: "Data",
  security: "Security",
};

const LAUNCH_STATUS_STYLES: Record<LaunchReadinessStatus, string> = {
  ready: "border-emerald-300/25 bg-emerald-300/10 text-emerald-100",
  watch: "border-amber-300/25 bg-amber-300/10 text-amber-100",
  missing: "border-rose-300/25 bg-rose-300/10 text-rose-100",
};

export default async function DashboardPage() {
  const user = await requireUser();
  const guilds = await getManageableGuilds(user.id);
  const showLaunchReadiness = process.env.NODE_ENV !== "production" || process.env.SHOW_LAUNCH_READINESS === "true";
  const launchReadiness = showLaunchReadiness ? await getLaunchReadiness() : null;

  return (
    <AppShell userLabel={user.name ?? user.email ?? user.username}>
      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-teal-300">Guilds</p>
            <h1 className="mt-2 text-3xl font-semibold">管理/共有サーバー</h1>
          </div>
          <p className="max-w-xl text-sm leading-6 text-[#aebec3]">
            Discord 側で Owner / Manage Server 権限を持つサーバー、または管理者が共有したロールのサーバーを表示しています。
          </p>
        </section>

        {launchReadiness ? (
          <section className="rounded-lg border border-white/10 bg-white/[0.035] p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-teal-300">
                  <Rocket size={16} aria-hidden="true" />
                  Launch Readiness
                </p>
                <h2 className="mt-2 text-xl font-semibold">有償公開チェック</h2>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-[#aebec3]">
                  Discord ログイン、Bot招待、Stripe課金、法務URL、運用ジョブ、監視の公開前状態をまとめています。
                </p>
              </div>
              <div className="grid min-w-64 grid-cols-3 gap-2 text-center text-xs">
                <ReadinessCount label="Ready" value={launchReadiness.ready} />
                <ReadinessCount label="Watch" value={launchReadiness.watch} />
                <ReadinessCount label="Missing" value={launchReadiness.missing} />
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-3">
                <div className="grid h-16 w-16 place-items-center rounded-lg border border-teal-300/20 bg-teal-300/10 text-lg font-semibold text-teal-100">
                  {launchReadiness.score}
                </div>
                <div>
                  <p className="text-sm font-semibold">Launch score</p>
                  <p className="text-xs text-[#8fa3ad]">{launchReadiness.total} checks, watch counts as half-ready.</p>
                </div>
              </div>
              <a
                href="/api/launch-readiness"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-white/10 px-3 text-sm font-semibold text-[#d8e7e3] transition hover:border-white/25 hover:bg-white/5"
              >
                API
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>

            <div className="mt-5 divide-y divide-white/10 border-y border-white/10">
              {launchReadiness.items.map((entry) => (
                <LaunchReadinessRow entry={entry} key={entry.id} />
              ))}
            </div>
          </section>
        ) : null}

        {guilds.length === 0 ? (
          <section className="rounded-lg border border-white/10 bg-white/[0.035] p-8">
            <h2 className="text-lg font-semibold">対象サーバーがありません</h2>
            <p className="mt-3 text-sm text-[#aebec3]">
              Discord のサーバー管理権限を持つアカウント、または共有ロールを持つアカウントでログインしてください。
            </p>
          </section>
        ) : (
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {guilds.map((guild) => {
              const icon = getDiscordCdnIcon(guild.id, guild.icon);
              return (
                <article
                  className="rounded-lg border border-white/10 bg-white/[0.035] p-4 transition hover:border-teal-300/40"
                  key={guild.id}
                >
                  <div className="flex items-start gap-3">
                    <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-[#132025] text-sm font-semibold text-teal-200">
                      {icon ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={icon} alt="" className="h-full w-full object-cover" />
                      ) : (
                        guild.name.slice(0, 2)
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-base font-semibold">{guild.name}</h2>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 rounded-md border border-teal-300/25 bg-teal-300/10 px-2 py-1 text-teal-100">
                          <ShieldCheck size={12} aria-hidden="true" />
                          {guild.allowedRoleAccess ? "共有ロール" : "管理可"}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-[#c8d7d3]">
                          <Bot size={12} aria-hidden="true" />
                          {guild.botInstalled ? "Bot 接続済み" : "Bot 未接続"}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex gap-2">
                    {guild.botInstalled ? (
                      <Link
                        href={`/guild/${guild.id}`}
                        className="flex h-10 flex-1 items-center justify-center rounded-lg bg-teal-400 px-3 text-sm font-semibold text-slate-950 transition hover:bg-teal-300"
                      >
                        分析を見る
                      </Link>
                    ) : (
                      <a
                        href={getDiscordInviteUrl(guild.id)}
                        className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-sky-400 px-3 text-sm font-semibold text-slate-950 transition hover:bg-sky-300"
                      >
                        Bot を追加
                        <ExternalLink size={14} aria-hidden="true" />
                      </a>
                    )}
                    <Link
                      href={`/guild/${guild.id}`}
                      className="grid h-10 w-10 place-items-center rounded-lg border border-white/10 text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
                      title="詳細"
                    >
                      <ExternalLink size={15} aria-hidden="true" />
                      <span className="sr-only">詳細</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </div>
    </AppShell>
  );
}

function ReadinessCount({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.035] px-3 py-2">
      <p className="text-lg font-semibold text-[#f4fffc]">{value}</p>
      <p className="mt-1 text-[#8fa3ad]">{label}</p>
    </div>
  );
}

function LaunchReadinessRow({ entry }: { entry: LaunchReadinessItem }) {
  const Icon = entry.status === "ready" ? CheckCircle2 : entry.status === "watch" ? TriangleAlert : AlertCircle;

  return (
    <div className="grid gap-3 py-4 lg:grid-cols-[170px_180px_1fr] lg:items-start">
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${LAUNCH_STATUS_STYLES[entry.status]}`}
        >
          <Icon size={13} aria-hidden="true" />
          {LAUNCH_READINESS_STATUS_LABELS[entry.status]}
        </span>
      </div>
      <div>
        <p className="text-sm font-semibold">{entry.label}</p>
        <p className="mt-1 text-xs text-[#8fa3ad]">{LAUNCH_CATEGORY_LABELS[entry.category]}</p>
      </div>
      <div className="text-sm leading-6 text-[#c8d7d3]">
        <p>{entry.detail}</p>
        {entry.action ? <p className="mt-1 text-xs text-[#9db1b7]">{entry.action}</p> : null}
      </div>
    </div>
  );
}
