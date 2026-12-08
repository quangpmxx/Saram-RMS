"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Link2, Lock, Palette, Users } from "lucide-react";
import { clientApi } from "@/lib/api-client";
import { useAppRealtime } from "@/lib/realtime";
import { useSetPageTitle } from "@/lib/page-title-context";
import type { LeadSource, Team } from "@/lib/types";
import type { ZaloAccount } from "./zalo-types";
import { ZaloInbox } from "./zalo-inbox";
import { ZaloLinkAccounts, ZaloStaffSettings } from "./zalo-accounts";
import { ZaloAppearance } from "./zalo-appearance";
import { hashPin, useZaloPrefs } from "./zalo-prefs";
import { cn } from "@/lib/cn";

/**
 * Zalo Hub: hộp thư; nút bánh răng mở trang Cài đặt (menu trái: Liên kết tài khoản, Quản lý nhân
 * viên, Giao diện) — user 2026-12-08.
 */
export function ZaloHubClient({
  initialAccounts,
  canManage,
  canLinkOwn,
  canCreateLead,
  sources,
  teams,
  ownTeamId,
}: {
  initialAccounts: ZaloAccount[];
  canManage: boolean;
  canLinkOwn: boolean;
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
    searchParams.get("tab") === "accounts" || ((canManage || canLinkOwn) && initialAccounts.length === 0),
  );

  const [settingsTab, setSettingsTab] = useState<SettingsTab>("accounts");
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

  if (mounted && prefs.locked && prefs.lockHash) return <ZaloLockScreen lockHash={prefs.lockHash} />;

  if (settingsOpen) {
    return (
      <div className="flex h-[calc(100dvh-6.5rem)] min-h-[520px] overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
        <nav className="flex w-60 shrink-0 flex-col gap-1 border-r border-slate-200/80 p-3">
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="mb-2 inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <ArrowLeft className="size-4" />
            Về hộp thư
          </button>
          <div className="px-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Cài đặt</div>
          {SETTINGS_MENU.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setSettingsTab(m.key)}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[15px] font-medium transition",
                settingsTab === m.key ? "bg-blue-600 text-white shadow-md shadow-blue-600/20" : "text-slate-700 hover:bg-slate-100",
              )}
            >
              <m.icon className="size-[18px]" />
              {m.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto bg-slate-50/60 p-6">
          {settingsTab === "accounts" && <ZaloLinkAccounts accounts={accounts} canManage={canManage} canLinkOwn={canLinkOwn} onChanged={reloadAccounts} />}
          {settingsTab === "staff" && <ZaloStaffSettings accounts={accounts} canManage={canManage} onChanged={reloadAccounts} />}
          {settingsTab === "appearance" && <ZaloAppearance />}
        </div>
      </div>
    );
  }

  return (
    <ZaloInbox
      accounts={accounts}
      canCreateLead={canCreateLead}
      sources={sources}
      teams={teams}
      ownTeamId={ownTeamId}
      initialPhone={searchParams.get("phone")}
      onOpenSettings={() => setSettingsOpen(true)}
    />
  );
}

const SETTINGS_MENU = [
  { key: "accounts", label: "Liên kết tài khoản", icon: Link2 },
  { key: "staff", label: "Quản lý nhân viên", icon: Users },
  { key: "appearance", label: "Giao diện", icon: Palette },
] as const;
type SettingsTab = (typeof SETTINGS_MENU)[number]["key"];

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
