"use client";

import { useActionState, useState } from "react";
import { Copy, KeyRound, RotateCcw } from "lucide-react";
import { createApiToken, type ApiTokenActionState } from "@/app/actions/api-tokens";

export type ListedApiToken = {
  id: string;
  name: string;
  tokenPrefix: string;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
};

export function ApiTokenManager({
  guildId,
  apiTokens,
  enabled,
  revokeAction,
}: {
  guildId: string;
  apiTokens: ListedApiToken[];
  enabled: boolean;
  revokeAction: (formData: FormData) => Promise<void>;
}) {
  const [state, formAction, pending] = useActionState<ApiTokenActionState, FormData>(createApiToken, {});
  const [copied, setCopied] = useState(false);

  async function copyToken() {
    if (!state.token) return;
    await navigator.clipboard.writeText(state.token);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className="space-y-4">
      {enabled ? (
        <form action={formAction} className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <input type="hidden" name="guildId" value={guildId} />
          <label className="block text-sm">
            <span className="text-[#aebec3]">Token name</span>
            <input
              className="mt-2 h-10 w-full rounded-lg border border-white/10 bg-[#071012] px-3 text-[#e6f4f1]"
              name="name"
              placeholder="warehouse sync"
              required
            />
          </label>
          <button
            className="mt-7 inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-teal-400 px-4 text-sm font-semibold text-slate-950 transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={pending}
            type="submit"
          >
            <KeyRound size={15} aria-hidden="true" />
            Generate
          </button>
        </form>
      ) : (
        <div className="rounded-lg border border-white/10 bg-[#071012] p-3 text-sm leading-6 text-[#aebec3]">
          API tokens are available on Business. Pro still includes CSV export.
        </div>
      )}

      {state.error ? (
        <div className="rounded-lg border border-amber-300/25 bg-amber-300/10 p-3 text-sm text-amber-100">
          {state.error}
        </div>
      ) : null}

      {state.token ? (
        <div className="rounded-lg border border-teal-300/25 bg-teal-300/10 p-3">
          <p className="text-sm font-semibold text-teal-100">Copy this token now. It will not be shown again.</p>
          <div className="mt-3 flex gap-2">
            <input
              className="h-10 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#071012] px-3 font-mono text-xs text-[#e6f4f1]"
              readOnly
              value={state.token}
            />
            <button
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-[#d7e8e4] transition hover:border-white/25 hover:bg-white/5"
              onClick={copyToken}
              type="button"
            >
              <Copy size={14} aria-hidden="true" />
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        {apiTokens.length === 0 ? (
          <p className="text-sm text-[#8fa3ad]">No API tokens yet.</p>
        ) : (
          apiTokens.map((token) => (
            <div
              className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#071012] p-3 sm:flex-row sm:items-center sm:justify-between"
              key={token.id}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{token.name}</p>
                <p className="mt-1 font-mono text-xs text-[#8fa3ad]">
                  {maskToken(token.tokenPrefix)} · {token.revokedAt ? "revoked" : token.lastUsedAt ? `used ${new Date(token.lastUsedAt).toLocaleDateString("ja-JP")}` : "never used"}
                </p>
              </div>
              {!token.revokedAt ? (
                <form action={revokeAction}>
                  <input type="hidden" name="guildId" value={guildId} />
                  <input type="hidden" name="tokenId" value={token.id} />
                  <button
                    className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-3 text-sm text-[#c8d7d3] transition hover:border-rose-300/40 hover:bg-rose-300/10 hover:text-rose-100"
                    type="submit"
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    Revoke
                  </button>
                </form>
              ) : null}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function maskToken(prefix: string) {
  return `djpa_${prefix}_...`;
}
