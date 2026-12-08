"use client";

import { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Inbox, Settings2 } from "lucide-react";
import { clientApi } from "@/lib/api-client";
import { useAppRealtime } from "@/lib/realtime";
import { useSetPageTitle } from "@/lib/page-title-context";
import { cn } from "@/lib/cn";
import type { LeadSource, Team } from "@/lib/types";
import type { ZaloAccount } from "./zalo-types";
import { ZaloInbox } from "./zalo-inbox";
import { ZaloAccounts } from "./zalo-accounts";

type TabKey = "inbox" | "accounts";

export function ZaloHubClient({
  initialAccounts,
  canManage,
  canCreateLead,
  sources,
  teams,
  ownTeamId,
}: {
  initialAccounts: ZaloAccount[];
  canManage: boolean;
  canCreateLead: boolean;
  sources: LeadSource[];
  teams: Team[];
  ownTeamId: string | null;
}) {
  useSetPageTitle("Zalo Hub");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab: TabKey = searchParams.get("tab") === "accounts" ? "accounts" : "inbox";
  const [accounts, setAccounts] = useState(initialAccounts);

  const reloadAccounts = useCallback(() => {
    clientApi<ZaloAccount[]>("/zalo-hub/accounts").then(setAccounts).catch(() => undefined);
  }, []);

  useAppRealtime(
    useCallback(
      (e) => {
        if (e.module === "zalo" && e.entity === "account") reloadAccounts();
      },
      [reloadAccounts],
    ),
  );

  const go = (next: TabKey) => router.replace(`${pathname}?tab=${next}`, { scroll: false });
  const needAttention = accounts.filter((a) => a.status !== "connected").length;

  return (
    <div className="space-y-3">
      <div className="flex gap-1.5">
        {(
          [
            { key: "inbox", label: "Hộp thư", icon: Inbox },
            { key: "accounts", label: "Tài khoản Zalo", icon: Settings2 },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => go(t.key)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition",
              tab === t.key ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200" : "text-slate-500 hover:bg-white hover:text-slate-800",
            )}
          >
            <t.icon className="size-4" />
            {t.label}
            {t.key === "accounts" && needAttention > 0 && (
              <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">{needAttention}</span>
            )}
          </button>
        ))}
      </div>
      {tab === "inbox" ? (
        <ZaloInbox
          accounts={accounts}
          canCreateLead={canCreateLead}
          sources={sources}
          teams={teams}
          ownTeamId={ownTeamId}
          initialPhone={searchParams.get("phone")}
        />
      ) : (
        <ZaloAccounts accounts={accounts} canManage={canManage} onChanged={reloadAccounts} />
      )}
    </div>
  );
}
