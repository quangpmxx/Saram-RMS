"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import { clientApi } from "@/lib/api-client";
import { useAppRealtime } from "@/lib/realtime";
import { useSetPageTitle } from "@/lib/page-title-context";
import type { LeadSource, Team } from "@/lib/types";
import type { ZaloAccount } from "./zalo-types";
import { ZaloInbox } from "./zalo-inbox";
import { ZaloAccounts } from "./zalo-accounts";

/**
 * Zalo Hub: một màn hộp thư; liên kết/quản lý tài khoản Zalo nằm trong "Cài đặt" (nút bánh răng
 * ở đầu danh sách hội thoại) — user 2026-12-08.
 */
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
  const searchParams = useSearchParams();
  const [accounts, setAccounts] = useState(initialAccounts);
  const mounted = useSyncExternalStore(subscribeNoop, () => true, () => false);
  // Chưa có tài khoản nào mà được quản lý → mở sẵn Cài đặt để liên kết.
  const [settingsOpen, setSettingsOpen] = useState(
    searchParams.get("tab") === "accounts" || (canManage && initialAccounts.length === 0),
  );

  const reloadAccounts = useCallback(() => {
    clientApi<ZaloAccount[]>("/zalo-hub/accounts").then(setAccounts).catch(() => undefined);
  }, []);

  useAppRealtime(
    useCallback(
      (e) => {
        if (e.module === "zalo") reloadAccounts();
      },
      [reloadAccounts],
    ),
  );

  return (
    <>
      <ZaloInbox
        accounts={accounts}
        canCreateLead={canCreateLead}
        sources={sources}
        teams={teams}
        ownTeamId={ownTeamId}
        initialPhone={searchParams.get("phone")}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      {mounted && settingsOpen &&
        createPortal(
          <div className="fixed inset-0 z-[55] flex justify-end bg-slate-900/40 backdrop-blur-[2px]" onClick={() => setSettingsOpen(false)}>
            <div
              className="flex h-full w-full max-w-5xl flex-col bg-slate-50 shadow-2xl zalo-drawer-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Cài đặt Zalo</h2>
                  <p className="text-xs text-slate-500">Liên kết tài khoản Zalo, người phụ trách và người chăm sóc chung</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="ml-auto grid size-9 place-items-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  aria-label="Đóng"
                >
                  <X className="size-5" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-5">
                <ZaloAccounts accounts={accounts} canManage={canManage} onChanged={reloadAccounts} />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

function subscribeNoop() {
  return () => {};
}
