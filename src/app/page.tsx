import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck, Sparkles, Workflow } from "lucide-react";
import { auth } from "@/auth";
import { loginWithDiscord } from "@/app/actions/auth";

export default async function Home() {
  const session = await auth();
  if (session?.user) redirect("/dashboard");

  return (
    <main className="min-h-screen bg-[#071012] text-[#e6f4f1]">
      <div className="mx-auto grid min-h-screen w-full max-w-6xl items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_420px]">
        <section className="max-w-2xl">
          <p className="text-sm font-semibold text-teal-300">DiscordBotJp Analytics</p>
          <h1 className="mt-4 text-4xl font-semibold leading-tight sm:text-5xl">
            Discord コミュニティを、運営判断できるデータに変える。
          </h1>
          <p className="mt-5 text-base leading-8 text-[#aebec3]">
            メッセージ本文を保存せず、発言・ボイス・流入・維持率・監査ログを統合します。
            サーバー管理者は Discord ログインだけで、自分が管理できるギルドの分析にアクセスできます。
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            <Feature icon={<ShieldCheck size={18} />} label="本文保存なし" />
            <Feature icon={<Workflow size={18} />} label="Bot/WebApp 連携" />
            <Feature icon={<Sparkles size={18} />} label="改善インサイト" />
          </div>
        </section>

        <section className="rounded-lg border border-white/10 bg-white/[0.04] p-6 shadow-2xl shadow-black/30">
          <h2 className="text-lg font-semibold">Discord でログイン</h2>
          <p className="mt-3 text-sm leading-6 text-[#aebec3]">
            `identify`、`email`、`guilds` スコープでログインします。管理権限のあるサーバーだけを表示します。
          </p>
          <form action={loginWithDiscord} className="mt-6">
            <button
              type="submit"
              className="flex h-11 w-full items-center justify-center rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300"
            >
              Discord で続行
            </button>
          </form>
          <div className="mt-5 rounded-lg border border-amber-300/20 bg-amber-300/10 p-3 text-xs leading-5 text-amber-100">
            Bot 招待はログイン後のサーバー一覧から行います。分析データは Bot が参加した時点から収集されます。
          </div>
          <div className="mt-4 flex gap-4 text-xs text-[#8fa3ad]">
            <Link className="transition hover:text-teal-300" href="/privacy">
              Privacy
            </Link>
            <Link className="transition hover:text-teal-300" href="/terms">
              Terms
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}

function Feature({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.035] px-3 py-3 text-sm text-[#d7e8e4]">
      <span className="text-teal-300">{icon}</span>
      {label}
    </div>
  );
}
