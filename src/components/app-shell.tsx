import Link from "next/link";
import { BarChart3, Bot, LogOut } from "lucide-react";
import { logout } from "@/app/actions/auth";

export function AppShell({
  children,
  userLabel,
}: {
  children: React.ReactNode;
  userLabel?: string | null;
}) {
  return (
    <div className="min-h-screen bg-[#071012] text-[#e6f4f1]">
      <header className="border-b border-white/10 bg-[#071012]/90">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <Link href="/dashboard" className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-lg bg-teal-400 text-slate-950">
              <BarChart3 size={20} aria-hidden="true" />
            </span>
            <span className="truncate text-sm font-semibold sm:text-base">DiscordBotJp Analytics</span>
          </Link>
          <div className="flex items-center gap-3">
            <span className="hidden max-w-48 truncate text-sm text-[#93a7ad] sm:block">{userLabel}</span>
            <form action={logout}>
              <button
                className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 text-[#c8d7d3] transition hover:border-white/25 hover:bg-white/5"
                type="submit"
                title="ログアウト"
              >
                <LogOut size={16} aria-hidden="true" />
                <span className="sr-only">ログアウト</span>
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">{children}</main>
      <footer className="mx-auto w-full max-w-7xl px-4 pb-8 text-xs text-[#72868d] sm:px-6">
        <div className="flex items-center gap-2">
          <Bot size={14} aria-hidden="true" />
          Metadata-first analytics. Discord message content is not stored by default.
        </div>
      </footer>
    </div>
  );
}
