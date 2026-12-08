"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Palette, Smartphone, X } from "lucide-react";
import { createPortal } from "react-dom";
import { clientApi } from "@/lib/api-client";
import { useAppRealtime } from "@/lib/realtime";
import { useSetPageTitle } from "@/lib/page-title-context";
import type { LeadSource, Team } from "@/lib/types";
import type { ZaloAccount } from "./zalo-types";
import { ZaloInbox } from "./zalo-inbox";
import { ZaloAccounts } from "./zalo-accounts";
import { ZaloAppearance } from "./zalo-appearance";
import { hashPin, useZaloPrefs } from "./zalo-prefs";
import { cn } from "@/lib/cn";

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

  const [settingsTab, setSettingsTab] = useState<"accounts" | "appearance">("accounts");
  const [prefs] = useZaloPrefs();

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
      {mounted && prefs.locked && prefs.lockHash ? (
        <ZaloLockScreen lockHash={prefs.lockHash} />
      ) : (
      <ZaloInbox
        accounts={accounts}
        canCreateLead={canCreateLead}
        sources={sources}
        teams={teams}
        ownTeamId={ownTeamId}
        initialPhone={searchParams.get("phone")}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      )}
      {mounted && settingsOpen &&
        createPortal(
          <div className="fixed inset-0 z-[55] flex justify-end bg-slate-900/40 backdrop-blur-[2px]" onClick={() => setSettingsOpen(false)}>
            <div
              className="flex h-full w-full max-w-5xl flex-col bg-slate-50 shadow-2xl zalo-drawer-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Cài đặt</h2>
                  <div className="mt-2 inline-flex gap-1 rounded-xl bg-slate-100 p-1">
                    {(
                      [
                        { key: "accounts", label: "Tài khoản Zalo", icon: Smartphone },
                        { key: "appearance", label: "Giao diện", icon: Palette },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.key}
                        type="button"
                        onClick={() => setSettingsTab(t.key)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
                          settingsTab === t.key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800",
                        )}
                      >
                        <t.icon className="size-4" />
                        {t.label}
                      </button>
                    ))}
                  </div>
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
                {settingsTab === "accounts" ? (
                  <ZaloAccounts accounts={accounts} canManage={canManage} onChanged={reloadAccounts} />
                ) : (
                  <ZaloAppearance />
                )}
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

/** Khoá màn hình Zalo Hub (Cài đặt › Giao diện): nhập mật khẩu số đã đặt trên máy này. */
function ZaloLockScreen({ lockHash }: { lockHash: string }) {
  const [, update] = useZaloPrefs();
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [wrong, setWrong] = useState(false);

  const unlock = async (value: string) => {
    if (value.length < 4) return;
    if ((await hashPin(value)) === lockHash) update({ locked: false });
    else if (value.length >= 8) setWrong(true);
  };

  const forgot = async () => {
    if (!window.confirm("Quên mật khẩu: đăng xuất phần mềm để mở khoá (mật khẩu khoá sẽ bị xoá). Tiếp tục?")) return;
    update({ locked: false, lockHash: null });
    await clientApi("/logout", { method: "POST" }).catch(() => undefined);
    router.replace("/login");
    router.refresh();
  };

  return (
    <div className="flex h-[calc(100dvh-6.5rem)] min-h-[520px] flex-col items-center justify-center gap-5 rounded-2xl bg-gradient-to-b from-slate-50 to-blue-50/50 ring-1 ring-slate-200/80">
      <div className="grid size-16 place-items-center rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
        <Lock className="size-8 text-blue-600" />
      </div>
      <div className="text-center">
        <p className="font-semibold text-slate-800">Zalo Hub đang khoá</p>
        <p className="text-sm text-slate-500">Nhập mật khẩu để xem tin nhắn</p>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void (async () => {
            if ((await hashPin(pin)) === lockHash) update({ locked: false });
            else {
              setWrong(true);
              setPin("");
            }
          })();
        }}
      >
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          maxLength={8}
          value={pin}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, "");
            setPin(v);
            setWrong(false);
            void unlock(v);
          }}
          className={cn(
            "h-12 w-56 rounded-xl bg-white text-center text-2xl tracking-[0.5em] text-slate-900 shadow-sm outline-none ring-1 focus:ring-2",
            wrong ? "ring-red-400 focus:ring-red-400" : "ring-slate-200 focus:ring-blue-500",
          )}
        />
      </form>
      {wrong && <p className="-mt-2 text-sm text-red-600">Mật khẩu chưa đúng</p>}
      <button type="button" onClick={forgot} className="text-xs text-slate-400 hover:text-slate-700">
        Quên mật khẩu?
      </button>
    </div>
  );
}
