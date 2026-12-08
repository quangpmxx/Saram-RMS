"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  ExternalLink,
  ImagePlus,
  Link2,
  Link2Off,
  MessageCircleMore,
  MessageSquareDot,
  MessagesSquare,
  PanelRight,
  Pin,
  Search,
  SendHorizontal,
  Settings,
  Star,
  UserPlus,
  UserRound,
  UserRoundPlus,
  UserRoundX,
  Users,
} from "lucide-react";
import { clientApi, clientApiBlob, clientApiUpload } from "@/lib/api-client";
import { useAppRealtime, useRealtimeReconnect } from "@/lib/realtime";
import { useToast } from "@/lib/toast-context";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import type { LeadSource, Team } from "@/lib/types";
import {
  formatDuration,
  formatMsgTime,
  type ZaloAccount,
  type ZaloConversation,
  type ZaloLeadSuggestion,
  type ZaloMessage,
} from "./zalo-types";
import { useZaloPrefs } from "./zalo-prefs";

const FILTERS = [
  { key: "all", label: "Tất cả hội thoại", icon: MessagesSquare },
  { key: "personal", label: "Hội thoại cá nhân (không có nhóm)", icon: UserRound },
  { key: "unread", label: "Chưa đọc", icon: MessageSquareDot },
  { key: "waiting", label: "Chờ trả lời", icon: Clock },
  { key: "important", label: "Quan trọng", icon: Star },
  { key: "unlinked", label: "Chưa liên kết hồ sơ", icon: UserRoundX },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

interface Props {
  accounts: ZaloAccount[];
  canCreateLead: boolean;
  sources: LeadSource[];
  teams: Team[];
  ownTeamId: string | null;
  initialPhone: string | null;
  onOpenSettings: () => void;
}

/** Hộp thư kiểu Zalo: danh sách hội thoại · tin nhắn · (bật/tắt) hồ sơ ứng viên. */
export function ZaloInbox({ accounts, canCreateLead, sources, teams, ownTeamId, initialPhone, onOpenSettings }: Props) {
  const toast = useToast();
  const [accountId, setAccountId] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [q, setQ] = useState("");
  const [conversations, setConversations] = useState<ZaloConversation[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [startChat, setStartChat] = useState(Boolean(initialPhone));
  const [showProfile, setShowProfile] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [prefs] = useZaloPrefs();
  const compact = prefs.density === "compact";

  const loadList = useCallback(async () => {
    const params = new URLSearchParams({ filter });
    if (accountId) params.set("account_id", accountId);
    if (q.trim()) params.set("q", q.trim());
    try {
      setConversations(await clientApi<ZaloConversation[]>(`/zalo-hub/conversations?${params}`));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoadingList(false);
    }
  }, [accountId, filter, q, toast]);

  useEffect(() => {
    const t = setTimeout(loadList, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [loadList, q]);

  // Gộp nhiều sự kiện liền nhau thành 1 lượt tải lại.
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [messagesVersion, setMessagesVersion] = useState(0);
  useAppRealtime(
    useCallback(
      (e) => {
        if (e.module !== "zalo" || e.entity !== "conversation") return;
        if (reloadTimer.current) clearTimeout(reloadTimer.current);
        reloadTimer.current = setTimeout(loadList, 400);
        if (e.entity_id === selectedId) setMessagesVersion((v) => v + 1);
      },
      [loadList, selectedId],
    ),
  );
  useRealtimeReconnect(loadList);

  // Cập nhật "chờ … phút" mỗi phút.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  const selected = conversations.find((c) => c.id === selectedId) ?? null;
  const connected = accounts.filter((a) => a.status === "connected");
  const broken = accounts.filter((a) => a.status !== "connected");
  const scope = accountId ? accounts.filter((a) => a.id === accountId) : accounts;
  const badges: Partial<Record<FilterKey, number>> = {
    unread: scope.reduce((s, a) => s + a.unread_conversations, 0),
    waiting: scope.reduce((s, a) => s + a.waiting_conversations, 0),
  };
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const onConversationChanged = (c: ZaloConversation) =>
    setConversations((list) => list.map((x) => (x.id === c.id ? c : x)));

  return (
    <div className="flex h-[calc(100dvh-6.5rem)] min-h-[520px] overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/80">
      {/* ───────────── Cột 1: hội thoại ───────────── */}
      <aside
        className={cn(
          "flex w-full flex-col border-r border-slate-200/80 bg-white md:w-[340px] md:shrink-0",
          selectedId && "hidden md:flex",
        )}
      >
        <div className="flex items-center gap-2 px-3 pb-2 pt-3">
          <span className="shrink-0 text-sm font-semibold text-slate-700">Tài khoản</span>
          <AccountPicker accounts={accounts} value={accountId} onChange={setAccountId} />
        </div>

        <div className="flex items-center gap-1.5 px-3 pb-2.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Tìm kiếm"
              className="h-9 w-full rounded-lg bg-slate-100 pl-9 pr-3 text-sm text-slate-800 outline-none ring-blue-500/40 placeholder:text-slate-400 focus:bg-white focus:ring-2"
            />
          </div>
          <IconButton title="Nhắn số điện thoại mới" onClick={() => setStartChat(true)} disabled={!connected.length}>
            <UserRoundPlus className="size-[18px]" />
          </IconButton>
          <IconButton title="Cài đặt — liên kết tài khoản Zalo" onClick={onOpenSettings}>
            <Settings className="size-[18px]" />
            {broken.length > 0 && <span className="absolute right-1 top-1 size-2 rounded-full bg-red-500 ring-2 ring-white" />}
          </IconButton>
        </div>

        {/* Bộ lọc dạng biểu tượng */}
        <div className="flex items-center justify-between border-y border-slate-100 px-2">
          {FILTERS.map((f) => {
            const active = filter === f.key;
            const badge = badges[f.key];
            return (
              <button
                key={f.key}
                type="button"
                title={f.label}
                aria-label={f.label}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "group relative grid h-11 flex-1 place-items-center transition-colors",
                  active ? "text-blue-600" : "text-slate-400 hover:text-slate-700",
                )}
              >
                <span className={cn("relative grid size-8 place-items-center rounded-lg transition", active ? "bg-blue-50" : "group-hover:bg-slate-100")}>
                  <f.icon className={cn("size-[18px]", f.key === "important" && active && "fill-blue-600")} />
                  {!!badge && (
                    <span className="absolute -right-1.5 -top-1 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] font-bold leading-4 text-white">
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </span>
                <span className={cn("absolute inset-x-3 bottom-0 h-0.5 rounded-full transition", active ? "bg-blue-600" : "bg-transparent")} />
              </button>
            );
          })}
        </div>

        {broken.length > 0 && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="mx-3 mt-2 flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-left text-xs text-red-700 hover:bg-red-100"
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>
              {broken.length} tài khoản Zalo chưa kết nối — <b>mở Cài đặt</b>
            </span>
          </button>
        )}

        <div className="flex-1 overflow-y-auto px-1.5 py-1.5">
          {loadingList ? (
            <ListSkeleton />
          ) : conversations.length === 0 ? (
            <EmptyList hasAccounts={accounts.length > 0} filtered={filter !== "all" || !!q.trim()} onOpenSettings={onOpenSettings} />
          ) : (
            conversations.map((c) => {
              const acc = accountById.get(c.zalo_account.id);
              const active = c.id === selectedId;
              const unread = c.unread_count > 0;
              if (compact) {
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    title={c.last_message_text ?? undefined}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors",
                      active ? "bg-blue-50" : "hover:bg-slate-50",
                    )}
                  >
                    <ContactAvatar name={c.contact.name} url={c.contact.avatar_url} size="size-7 text-xs" />
                    <span className={cn("min-w-0 flex-1 truncate text-sm", unread ? "font-bold text-slate-900" : "text-slate-700")}>
                      {c.lead?.name ?? c.contact.name}
                    </span>
                    {c.waiting_since && <span title="Chờ trả lời" className="size-2 shrink-0 rounded-full bg-amber-400" />}
                    {c.important && <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />}
                    {unread ? <CountPill n={c.unread_count} /> : <span className="shrink-0 text-[11px] text-slate-400">{formatMsgTime(c.last_message_at)}</span>}
                  </button>
                );
              }
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors",
                    active ? "bg-blue-50" : "hover:bg-slate-50",
                  )}
                >
                  <div className="relative shrink-0">
                    <ContactAvatar name={c.contact.name} url={c.contact.avatar_url} size="size-12" />
                    {unread && (
                      <span className="absolute -bottom-0.5 -right-0.5 min-w-5 rounded-full bg-red-500 px-1 text-center text-[10px] font-bold leading-5 text-white ring-2 ring-white">
                        {c.unread_count > 99 ? "99+" : c.unread_count}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {c.pinned && <Pin className="size-3 shrink-0 rotate-45 text-slate-400" />}
                      <span className={cn("truncate text-[15px]", unread ? "font-bold text-slate-900" : "font-semibold text-slate-800")}>
                        {c.lead?.name ?? c.contact.name}
                      </span>
                      {c.important && <Star className="size-3.5 shrink-0 fill-amber-400 text-amber-400" />}
                      <span className={cn("ml-auto shrink-0 text-xs", unread ? "font-semibold text-blue-600" : "text-slate-400")}>
                        {formatMsgTime(c.last_message_at)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className={cn("min-w-0 flex-1 truncate text-sm", unread ? "font-semibold text-slate-800" : "text-slate-500")}>
                        {c.last_message_text ?? " "}
                      </span>
                      {!accountId && accounts.length > 1 && acc && <MiniAccountAvatar account={acc} />}
                    </div>
                    {(c.waiting_since || !c.lead) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {c.waiting_since && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                            <Clock className="size-3" />
                            chờ {formatDuration(Math.max(0, now - new Date(c.waiting_since).getTime()) / 60000)}
                          </span>
                        )}
                        {!c.lead && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">chưa liên kết</span>}
                      </div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* ───────────── Cột 2 + 3 ───────────── */}
      {selected ? (
        <>
          <ChatPanel
            key={selected.id}
            conversation={selected}
            account={accountById.get(selected.zalo_account.id) ?? null}
            version={messagesVersion}
            showProfile={showProfile}
            onToggleProfile={() => setShowProfile((v) => !v)}
            onBack={() => setSelectedId(null)}
            onChanged={onConversationChanged}
          />
          {showProfile && (
            <LeadPanel
              key={`lead-${selected.id}`}
              conversation={selected}
              canCreateLead={canCreateLead}
              sources={sources}
              teams={teams}
              ownTeamId={ownTeamId}
              onChanged={onConversationChanged}
            />
          )}
        </>
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-3 bg-gradient-to-b from-slate-50 to-blue-50/40 md:flex">
          <div className="grid size-20 place-items-center rounded-3xl bg-white shadow-sm ring-1 ring-slate-200">
            <MessageCircleMore className="size-10 text-blue-500" />
          </div>
          <div className="text-center">
            <p className="font-semibold text-slate-700">Chào mừng đến Zalo Hub</p>
            <p className="mt-1 text-sm text-slate-500">Chọn một hội thoại bên trái để bắt đầu trò chuyện</p>
          </div>
        </div>
      )}

      {startChat && (
        <StartChatModal
          accounts={connected}
          initialPhone={initialPhone ?? ""}
          onClose={() => setStartChat(false)}
          onOpened={async (id) => {
            setStartChat(false);
            await loadList();
            setSelectedId(id);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------- phần nhỏ

function IconButton({
  title,
  onClick,
  disabled,
  active,
  children,
}: {
  title: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "relative grid size-9 shrink-0 place-items-center rounded-lg border transition disabled:cursor-not-allowed disabled:opacity-40",
        active ? "border-blue-200 bg-blue-50 text-blue-600" : "border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900",
      )}
    >
      {children}
    </button>
  );
}

const AVATAR_TINTS = [
  "from-sky-400 to-blue-600",
  "from-violet-400 to-purple-600",
  "from-emerald-400 to-teal-600",
  "from-amber-400 to-orange-600",
  "from-rose-400 to-pink-600",
  "from-cyan-400 to-sky-600",
];

function ContactAvatar({ name, url, size = "size-10" }: { name: string; url: string | null; size?: string }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className={cn(size, "shrink-0 rounded-full object-cover ring-1 ring-slate-200")} referrerPolicy="no-referrer" />;
  }
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      className={cn(
        size,
        "grid shrink-0 place-items-center rounded-full bg-gradient-to-br text-sm font-bold text-white",
        AVATAR_TINTS[h % AVATAR_TINTS.length],
      )}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

function MiniAccountAvatar({ account }: { account: ZaloAccount }) {
  return (
    <span title={`Qua ${account.label}`} className="shrink-0">
      <ContactAvatar name={account.label} url={account.avatar_url} size="size-5 text-[9px]" />
    </span>
  );
}

function StatusDot({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "absolute -bottom-0.5 -right-0.5 size-3 rounded-full ring-2 ring-white",
        status === "connected" ? "bg-emerald-500" : status === "pending_qr" ? "bg-amber-400" : "bg-red-500",
      )}
    />
  );
}

function AccountPicker({ accounts, value, onChange }: { accounts: ZaloAccount[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const current = accounts.find((a) => a.id === value) ?? null;
  const totalUnread = accounts.reduce((s, a) => s + a.unread_conversations, 0);

  return (
    <div ref={ref} className="relative min-w-0 flex-1">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex h-10 w-full items-center gap-2 rounded-lg border bg-white px-2.5 text-left text-sm transition",
          open ? "border-blue-500 ring-2 ring-blue-500/20" : "border-slate-200 hover:border-slate-300",
        )}
      >
        {current ? (
          <span className="relative">
            <ContactAvatar name={current.label} url={current.avatar_url} size="size-6 text-[10px]" />
            <StatusDot status={current.status} />
          </span>
        ) : (
          <Users className="size-[18px] text-slate-500" />
        )}
        <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{current?.label ?? "Tất cả tài khoản"}</span>
        <ChevronDown className={cn("size-4 shrink-0 text-slate-400 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute left-0 right-0 top-11 z-30 max-h-80 overflow-y-auto rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200">
          <PickerRow active={!value} onClick={() => (onChange(""), setOpen(false))}>
            <span className="grid size-8 place-items-center rounded-full bg-slate-100">
              <Users className="size-4 text-slate-500" />
            </span>
            <span className="min-w-0 flex-1 font-medium">Tất cả tài khoản</span>
            {totalUnread > 0 && <CountPill n={totalUnread} />}
          </PickerRow>
          {accounts.map((a) => (
            <PickerRow key={a.id} active={a.id === value} onClick={() => (onChange(a.id), setOpen(false))}>
              <span className="relative">
                <ContactAvatar name={a.label} url={a.avatar_url} size="size-8 text-xs" />
                <StatusDot status={a.status} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{a.label}</span>
                <span className="block truncate text-xs text-slate-500">
                  {a.status === "connected" ? (a.zalo_name ?? "Đang kết nối") : "Chưa kết nối"}
                </span>
              </span>
              {a.unread_conversations > 0 && <CountPill n={a.unread_conversations} />}
            </PickerRow>
          ))}
        </div>
      )}
    </div>
  );
}

function PickerRow({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm text-slate-800",
        active ? "bg-blue-50 text-blue-700" : "hover:bg-slate-50",
      )}
    >
      {children}
    </button>
  );
}

function CountPill({ n }: { n: number }) {
  return <span className="rounded-full bg-red-500 px-1.5 text-[11px] font-bold leading-5 text-white">{n > 99 ? "99+" : n}</span>;
}

function ListSkeleton() {
  return (
    <div className="space-y-1 p-1">
      {Array.from({ length: 7 }).map((_, i) => (
        <div key={i} className="flex animate-pulse items-center gap-3 rounded-xl px-2 py-2.5">
          <div className="size-12 rounded-full bg-slate-100" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-2/3 rounded bg-slate-100" />
            <div className="h-3 w-5/6 rounded bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyList({ hasAccounts, filtered, onOpenSettings }: { hasAccounts: boolean; filtered: boolean; onOpenSettings: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <div className="grid size-14 place-items-center rounded-2xl bg-slate-50 ring-1 ring-slate-200">
        <MessagesSquare className="size-7 text-slate-300" />
      </div>
      {hasAccounts ? (
        <p className="text-sm text-slate-500">{filtered ? "Không có hội thoại nào khớp bộ lọc" : "Chưa có hội thoại nào. Tin nhắn mới sẽ hiện ở đây."}</p>
      ) : (
        <>
          <p className="text-sm text-slate-500">Chưa có tài khoản Zalo nào được liên kết</p>
          <Button size="sm" variant="outline" onClick={onOpenSettings}>
            <Settings className="mr-1.5 inline size-4" />
            Mở Cài đặt
          </Button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------- tin nhắn

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Hôm nay";
  if (d.toDateString() === yesterday.toDateString()) return "Hôm qua";
  return d.toLocaleDateString("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" });
}

function timeOnly(iso: string): string {
  return new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function ChatPanel({
  conversation,
  account,
  version,
  showProfile,
  onToggleProfile,
  onBack,
  onChanged,
}: {
  conversation: ZaloConversation;
  account: ZaloAccount | null;
  version: number;
  showProfile: boolean;
  onToggleProfile: () => void;
  onBack: () => void;
  onChanged: (c: ZaloConversation) => void;
}) {
  const toast = useToast();
  const [messages, setMessages] = useState<ZaloMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [prefs] = useZaloPrefs();
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const id = conversation.id;

  const loadLatest = useCallback(async () => {
    try {
      const res = await clientApi<{ has_more: boolean; items: ZaloMessage[] }>(`/zalo-hub/conversations/${id}/messages`);
      setMessages((old) => {
        const first = res.items[0]?.sent_at;
        const older = first ? old.filter((m) => m.sent_at < first && !res.items.some((n) => n.id === m.id)) : [];
        return [...older, ...res.items];
      });
      setHasMore((prev) => prev || res.has_more);
      void clientApi(`/zalo-hub/conversations/${id}/read`, { method: "POST" }).catch(() => undefined);
      requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: "end" }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    const t = setTimeout(() => void loadLatest(), 0);
    return () => clearTimeout(t);
  }, [loadLatest, version]);

  // Ô nhập tự cao theo nội dung (tối đa ~6 dòng).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const loadOlder = async () => {
    const before = messages[0]?.sent_at;
    if (!before) return;
    const res = await clientApi<{ has_more: boolean; items: ZaloMessage[] }>(
      `/zalo-hub/conversations/${id}/messages?before=${encodeURIComponent(before)}`,
    );
    setMessages((old) => [...res.items, ...old]);
    setHasMore(res.has_more);
  };

  /** Ảnh chờ gửi (chọn tệp hoặc dán) — gửi kèm chữ trong ô nhập làm chú thích. */
  const [pendingImage, setPendingImage] = useState<{ file: File; url: string } | null>(null);
  /** Dán có cả hình lẫn chữ khi cài đặt "Hỏi mỗi lần". */
  const [pasteChoice, setPasteChoice] = useState<{ file: File; text: string } | null>(null);

  const pickImage = (file: File) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      toast.error("Chỉ gửi được ảnh JPG, PNG hoặc WEBP");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Ảnh tối đa 10MB");
      return;
    }
    setPendingImage((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return { file, url: URL.createObjectURL(file) };
    });
    inputRef.current?.focus();
  };
  const clearImage = () =>
    setPendingImage((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return null;
    });

  const insertText = (t: string) => setText((old) => (old ? `${old}${t}` : t));

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
    if (!file) return; // chỉ có chữ → dán bình thường
    const pasted = e.clipboardData.getData("text/plain");
    e.preventDefault();
    if (!pasted.trim() || prefs.pasteMode === "image") return pickImage(file);
    if (prefs.pasteMode === "text") return insertText(pasted);
    if (prefs.pasteMode === "both") {
      insertText(pasted);
      return pickImage(file);
    }
    setPasteChoice({ file, text: pasted });
  };

  const send = async () => {
    const t = text.trim();
    if ((!t && !pendingImage) || sending) return;
    setSending(true);
    try {
      if (pendingImage) {
        const fd = new FormData();
        fd.append("file", pendingImage.file);
        if (t) fd.append("text", t);
        try {
          const bmp = await createImageBitmap(pendingImage.file);
          fd.append("width", String(bmp.width));
          fd.append("height", String(bmp.height));
          bmp.close();
        } catch {
          /* không đọc được kích thước — vẫn gửi */
        }
        await clientApiUpload(`/zalo-hub/conversations/${id}/images`, fd);
        clearImage();
      } else {
        await clientApi(`/zalo-hub/conversations/${id}/messages`, { method: "POST", body: JSON.stringify({ text: t }) });
      }
      setText("");
      await loadLatest();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const toggle = async (field: "pinned" | "important") => {
    try {
      await clientApi(`/zalo-hub/conversations/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ [field]: !conversation[field] }),
      });
      onChanged({ ...conversation, [field]: !conversation[field] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const offline = !!account && account.status !== "connected";
  const title = conversation.lead?.name ?? conversation.contact.name;

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200/80 bg-white px-3 md:px-4">
        <button type="button" onClick={onBack} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 md:hidden">
          <ArrowLeft className="size-5" />
        </button>
        <ContactAvatar name={conversation.contact.name} url={conversation.contact.avatar_url} size="size-10" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-bold text-slate-900">
            {title}
            {conversation.contact.phone && <span className="font-medium text-slate-500"> / {conversation.contact.phone}</span>}
          </div>
          <div className="flex items-center gap-1.5 truncate text-xs text-slate-500">
            <span className={cn("size-1.5 rounded-full", offline ? "bg-red-500" : "bg-emerald-500")} />
            qua {conversation.zalo_account.label}
            {conversation.lead && conversation.lead.name !== conversation.contact.name && <span>· Zalo: {conversation.contact.name}</span>}
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          <HeaderButton title={conversation.pinned ? "Bỏ ghim" : "Ghim hội thoại"} active={conversation.pinned} onClick={() => toggle("pinned")}>
            <Pin className={cn("size-[18px]", conversation.pinned && "fill-current")} />
          </HeaderButton>
          <HeaderButton title={conversation.important ? "Bỏ đánh dấu quan trọng" : "Đánh dấu quan trọng"} active={conversation.important} onClick={() => toggle("important")}>
            <Star className={cn("size-[18px]", conversation.important && "fill-amber-400 text-amber-500")} />
          </HeaderButton>
          <HeaderButton title={showProfile ? "Ẩn hồ sơ ứng viên" : "Hiện hồ sơ ứng viên"} active={showProfile} onClick={onToggleProfile} className="hidden xl:grid">
            <PanelRight className="size-[18px]" />
          </HeaderButton>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto bg-slate-100/70 px-3 py-4 md:px-6">
        {hasMore && (
          <div className="mb-3 text-center">
            <button
              type="button"
              onClick={loadOlder}
              className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-blue-600 shadow-sm ring-1 ring-slate-200 hover:bg-blue-50"
            >
              Xem tin cũ hơn
            </button>
          </div>
        )}
        {loading && <p className="text-center text-sm text-slate-400">Đang tải…</p>}
        {!loading && messages.length === 0 && (
          <div className="mx-auto mt-10 max-w-xs rounded-2xl bg-white/80 p-4 text-center text-sm text-slate-500 shadow-sm">
            Chưa có tin nhắn nào trong RMS. Tin mới sẽ hiện ở đây.
          </div>
        )}
        <div className="space-y-1">
          {messages.map((m, i) => {
            const prev = messages[i - 1];
            const newDay = !prev || new Date(prev.sent_at).toDateString() !== new Date(m.sent_at).toDateString();
            const sameSender = !!prev && !newDay && prev.direction === m.direction;
            return (
              <Fragment key={m.id}>
                {newDay && (
                  <div className="my-3 flex justify-center">
                    <span className="rounded-full bg-slate-400/20 px-3 py-0.5 text-[11px] font-medium text-slate-600">{dayLabel(m.sent_at)}</span>
                  </div>
                )}
                <MessageBubble m={m} grouped={sameSender} />
              </Fragment>
            );
          })}
        </div>
        <div ref={bottomRef} />
      </div>

      <footer className="shrink-0 border-t border-slate-200/80 bg-white">
        {offline && (
          <p className="flex items-center gap-1.5 bg-red-50 px-4 py-1.5 text-xs text-red-700">
            <AlertCircle className="size-3.5" />
            Tài khoản Zalo này đang mất kết nối — tin chưa gửi được. Mở Cài đặt để kết nối lại.
          </p>
        )}
        <div className="flex items-center gap-1 px-3 pt-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) pickImage(f);
            }}
          />
          <button
            type="button"
            title="Chọn ảnh (hoặc dán ảnh vào ô nhập)"
            onClick={() => fileRef.current?.click()}
            disabled={sending || offline}
            className="grid size-9 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40"
          >
            <ImagePlus className="size-5" />
          </button>
          {pasteChoice && (
            <div className="ml-2 flex items-center gap-1 rounded-full bg-blue-50 py-1 pl-3 pr-1 text-xs text-blue-800 ring-1 ring-blue-200">
              Dán:
              {(
                [
                  ["Hình", true, false],
                  ["Chữ", false, true],
                  ["Cả hai", true, true],
                ] as const
              ).map(([label, img, txt]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    if (txt) insertText(pasteChoice.text);
                    if (img) pickImage(pasteChoice.file);
                    setPasteChoice(null);
                  }}
                  className="rounded-full bg-white px-2.5 py-0.5 font-semibold shadow-sm hover:bg-blue-100"
                >
                  {label}
                </button>
              ))}
              <button type="button" onClick={() => setPasteChoice(null)} className="px-1.5 text-blue-400 hover:text-blue-700" aria-label="Huỷ">
                ×
              </button>
            </div>
          )}
        </div>
        {pendingImage && (
          <div className="px-4 pt-2">
            <div className="relative inline-block">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pendingImage.url} alt="Ảnh chờ gửi" className="max-h-28 rounded-xl ring-1 ring-slate-200" />
              <button
                type="button"
                onClick={clearImage}
                aria-label="Bỏ ảnh"
                className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-slate-800 text-sm text-white shadow hover:bg-red-600"
              >
                ×
              </button>
            </div>
          </div>
        )}
        <div className="flex items-end gap-2 px-4 pb-3 pt-1">
          <textarea
            ref={inputRef}
            rows={1}
            value={text}
            placeholder={pendingImage ? "Thêm chú thích cho ảnh (tuỳ chọn)" : `Nhập tin nhắn tới ${title}`}
            onChange={(e) => setText(e.target.value)}
            onPaste={onPaste}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              const ctrl = e.ctrlKey || e.metaKey;
              const sendNow = prefs.sendKey === "enter" ? !e.shiftKey && !ctrl : ctrl;
              if (sendNow) {
                e.preventDefault();
                void send();
              } else if (prefs.sendKey === "enter" && ctrl) {
                // Ctrl+Enter khi gửi bằng Enter → xuống dòng.
                e.preventDefault();
                insertText("\n");
              }
            }}
            className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent py-2 text-[15px] text-slate-800 outline-none placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={send}
            disabled={sending || (!text.trim() && !pendingImage) || offline}
            title={prefs.sendKey === "enter" ? "Gửi (Enter)" : "Gửi (Ctrl + Enter)"}
            className={cn(
              "grid size-10 shrink-0 place-items-center rounded-full transition",
              (text.trim() || pendingImage) && !offline ? "bg-blue-600 text-white shadow-md shadow-blue-600/30 hover:bg-blue-700" : "text-slate-300",
            )}
          >
            <SendHorizontal className="size-5" />
          </button>
        </div>
      </footer>
    </section>
  );
}

function HeaderButton({
  title,
  active,
  onClick,
  className,
  children,
}: {
  title: string;
  active?: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={cn(
        "grid size-9 place-items-center rounded-lg transition",
        active ? "text-blue-600 hover:bg-blue-50" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
        className,
      )}
    >
      {children}
    </button>
  );
}

function MessageBubble({ m, grouped }: { m: ZaloMessage; grouped: boolean }) {
  const out = m.direction === "out";
  const recalled = m.status === "recalled";
  const failed = m.status === "failed";
  const imageOnly = m.kind === "image" && !m.text;
  return (
    <div className={cn("flex", out ? "justify-end" : "justify-start", !grouped && "pt-2")}>
      <div className={cn("flex max-w-[75%] flex-col", out ? "items-end" : "items-start")}>
        <div
          className={cn(
            "relative rounded-2xl text-[15px] leading-relaxed shadow-sm",
            imageOnly ? "overflow-hidden p-1" : "px-3.5 pb-1.5 pt-2",
            out ? "bg-blue-100 text-slate-900 ring-1 ring-blue-200/70" : "bg-white text-slate-800 ring-1 ring-slate-200/70",
            out ? (grouped ? "rounded-tr-md" : "") : grouped ? "rounded-tl-md" : "",
            recalled && "opacity-50",
            failed && "bg-red-50 ring-red-200",
          )}
        >
          {m.kind === "image" && m.attachment?.url && <MessageImage att={m.attachment} />}
          {m.kind === "file" && m.attachment?.url && (
            <a
              href={m.attachment.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm font-medium text-blue-700 ring-1 ring-slate-200 hover:bg-slate-100"
            >
              📎 <span className="truncate">{m.attachment.name ?? "Tệp"}</span>
            </a>
          )}
          {m.kind === "link" && m.attachment?.url ? (
            <a href={m.attachment.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all text-blue-700 underline">
              {m.text}
              <ExternalLink className="size-3.5 shrink-0" />
            </a>
          ) : m.kind === "sticker" ? (
            <span className="italic text-slate-500">[Sticker]</span>
          ) : (
            m.text && <p className={cn("whitespace-pre-wrap break-words", m.kind === "image" && "mt-1 px-2.5")}>{m.text}</p>
          )}
          <div
            className={cn(
              "flex items-center justify-end gap-1 text-[11px] text-slate-500",
              imageOnly ? "absolute bottom-2 right-2 rounded-full bg-black/45 px-1.5 py-0.5 text-white" : "mt-0.5",
            )}
          >
            {recalled && <span>đã thu hồi ·</span>}
            <span>{timeOnly(m.sent_at)}</span>
            {out && !recalled && <MessageStatus status={m.status} />}
          </div>
        </div>
        {out && !grouped && (
          <span className="mt-0.5 px-1 text-[10px] text-slate-400">{m.sent_by ?? "gửi từ điện thoại"}</span>
        )}
        {failed && m.error && <div className="mt-0.5 px-1 text-[11px] text-red-600">{m.error}</div>}
      </div>
    </div>
  );
}

function MessageStatus({ status }: { status: string }) {
  if (status === "queued") return <Clock className="size-3" aria-label="Đang gửi" />;
  if (status === "failed") return <AlertCircle className="size-3 text-red-600" aria-label="Lỗi" />;
  if (status === "seen") return <CheckCheck className="size-3.5 text-blue-600" aria-label="Đã xem" />;
  if (status === "delivered") return <CheckCheck className="size-3.5" aria-label="Đã nhận" />;
  return <Check className="size-3.5" aria-label="Đã gửi" />;
}

/** Ảnh Zalo: đường dẫn công khai của Zalo; ảnh RMS gửi: tải kèm phiên đăng nhập. */
function MessageImage({ att }: { att: NonNullable<ZaloMessage["attachment"]> }) {
  const [src, setSrc] = useState<string | null>(att.local ? null : (att.thumb ?? att.url));
  useEffect(() => {
    if (!att.local || !att.url) return;
    let revoked = false;
    let objectUrl: string | null = null;
    clientApiBlob(att.url)
      .then((b) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(b);
        setSrc(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [att.local, att.url]);
  if (!src) return <div className="grid h-40 w-56 animate-pulse place-items-center rounded-xl bg-slate-100 text-xs text-slate-400">Ảnh</div>;
  return (
    <a href={att.local ? src : (att.url ?? src)} target="_blank" rel="noreferrer" className="block">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Ảnh" className="max-h-72 max-w-full rounded-xl object-cover" referrerPolicy="no-referrer" />
    </a>
  );
}

// ---------------------------------------------------------------------------- hồ sơ ứng viên

function LeadPanel({
  conversation,
  canCreateLead,
  sources,
  teams,
  ownTeamId,
  onChanged,
}: {
  conversation: ZaloConversation;
  canCreateLead: boolean;
  sources: LeadSource[];
  teams: Team[];
  ownTeamId: string | null;
  onChanged: (c: ZaloConversation) => void;
}) {
  const toast = useToast();
  const [suggestions, setSuggestions] = useState<ZaloLeadSuggestion[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const id = conversation.id;
  const lead = conversation.lead;

  useEffect(() => {
    if (lead) return;
    clientApi<ZaloLeadSuggestion[]>(`/zalo-hub/conversations/${id}/lead-suggestions`)
      .then(setSuggestions)
      .catch(() => setSuggestions([]));
  }, [id, lead]);

  const link = async (leadId: string | null) => {
    setBusy(true);
    try {
      const c = await clientApi<ZaloConversation>(`/zalo-hub/conversations/${id}/link`, {
        method: leadId ? "POST" : "DELETE",
        ...(leadId ? { body: JSON.stringify({ lead_id: leadId }) } : {}),
      });
      onChanged(c);
      toast.success(leadId ? "Đã liên kết hồ sơ" : "Đã bỏ liên kết");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const saveNote = async () => {
    if (!note.trim()) return;
    setBusy(true);
    try {
      await clientApi(`/zalo-hub/conversations/${id}/note`, { method: "POST", body: JSON.stringify({ content: note }) });
      setNote("");
      toast.success("Đã ghi chú vào hồ sơ");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="hidden w-[300px] shrink-0 flex-col overflow-y-auto border-l border-slate-200/80 bg-white xl:flex">
      {/* Thẻ người chat */}
      <div className="flex flex-col items-center gap-2 border-b border-slate-100 bg-gradient-to-b from-blue-50/70 to-white px-4 pb-4 pt-6 text-center">
        <ContactAvatar name={conversation.contact.name} url={conversation.contact.avatar_url} size="size-16 text-xl" />
        <div>
          <div className="font-bold text-slate-900">{conversation.contact.name}</div>
          <div className="text-sm text-slate-500">{conversation.contact.phone ?? "Chưa rõ số điện thoại"}</div>
        </div>
      </div>

      <div className="space-y-3 p-4">
        <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Hồ sơ ứng viên</h3>
        {lead ? (
          <>
            <div className="rounded-xl bg-emerald-50/60 p-3 ring-1 ring-emerald-200/70">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700">
                <Link2 className="size-3.5" /> Đã liên kết
              </div>
              <Link href={`/candidates/${lead.id}`} className="group flex items-center gap-1 font-semibold text-slate-900 hover:text-blue-700">
                <span className="truncate">{lead.name}</span>
                <ExternalLink className="size-3.5 shrink-0 opacity-0 transition group-hover:opacity-100" />
              </Link>
              <div className="text-sm text-slate-600">{lead.phone}</div>
              <button
                type="button"
                disabled={busy}
                onClick={() => link(null)}
                className="mt-2 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600"
              >
                <Link2Off className="size-3.5" />
                Bỏ liên kết
              </button>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-600" htmlFor="zalo-note">
                Ghi chú chăm sóc
              </label>
              <Textarea
                id="zalo-note"
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="vd: Đã tư vấn đơn hàng X, hẹn PV thứ 5"
              />
              <Button size="sm" className="w-full" onClick={saveNote} disabled={busy || !note.trim()}>
                Lưu vào hồ sơ
              </Button>
              <p className="text-[11px] text-slate-400">Lưu vào lịch sử ghi chú của hồ sơ, có chữ [Zalo] ở đầu.</p>
            </div>
          </>
        ) : (
          <>
            {suggestions === null ? (
              <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
            ) : suggestions.length > 0 ? (
              <div className="space-y-1.5">
                <div className="text-xs text-slate-500">Hồ sơ có cùng số điện thoại:</div>
                {suggestions.map((s) => (
                  <div key={s.id} className="flex items-center gap-2 rounded-xl p-2.5 ring-1 ring-slate-200 transition hover:ring-blue-300">
                    <div className="min-w-0 flex-1">
                      <Link href={`/candidates/${s.id}`} className="block truncate text-sm font-semibold text-slate-800 hover:text-blue-700">
                        {s.name}
                      </Link>
                      <div className="truncate text-xs text-slate-500">{s.assigned_to ?? "Chưa giao"}</div>
                    </div>
                    <Button size="xs" variant="outline" disabled={busy} onClick={() => link(s.id)}>
                      Liên kết
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500">
                {conversation.contact.phone
                  ? "Không thấy hồ sơ nào có cùng số (trong phạm vi bạn xem được)."
                  : "Chưa biết số điện thoại người chat — hỏi số để tìm hồ sơ."}
              </div>
            )}
            {canCreateLead && (
              <Button size="sm" variant="outline" className="w-full" onClick={() => setCreating(true)}>
                <UserPlus className="mr-1.5 inline size-4" />
                Tạo data từ hội thoại
              </Button>
            )}
          </>
        )}
      </div>
      {creating && (
        <CreateLeadModal
          conversation={conversation}
          sources={sources}
          teams={teams}
          ownTeamId={ownTeamId}
          onClose={() => setCreating(false)}
          onCreated={(c) => {
            setCreating(false);
            onChanged(c);
          }}
        />
      )}
    </aside>
  );
}

function CreateLeadModal({
  conversation,
  sources,
  teams,
  ownTeamId,
  onClose,
  onCreated,
}: {
  conversation: ZaloConversation;
  sources: LeadSource[];
  teams: Team[];
  ownTeamId: string | null;
  onClose: () => void;
  onCreated: (c: ZaloConversation) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(conversation.contact.name);
  const [phone, setPhone] = useState(conversation.contact.phone ?? "");
  const [sourceId, setSourceId] = useState(sources.find((s) => /zalo/i.test(s.name))?.id ?? "");
  const [teamId, setTeamId] = useState(ownTeamId ?? "");
  const [mktNote, setMktNote] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim() || !phone.trim() || !sourceId || !teamId) {
      toast.error("Nhập đủ tên, SĐT, nguồn và nhóm");
      return;
    }
    setSaving(true);
    try {
      const res = await clientApi<{ conversation: ZaloConversation; duplicate_warning: { message?: string } | null }>(
        `/zalo-hub/conversations/${conversation.id}/create-lead`,
        {
          method: "POST",
          body: JSON.stringify({
            full_name: name.trim(),
            phone_number: phone.trim(),
            source_id: sourceId,
            team_id: teamId,
            mkt_note: mktNote.trim() || undefined,
          }),
        },
      );
      if (res.duplicate_warning) toast.warning(res.duplicate_warning.message ?? "Số này đã có trong hệ thống — data được xếp theo luật trùng số");
      else toast.success("Đã tạo data và liên kết hội thoại");
      onCreated(res.conversation);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Tạo data từ hội thoại Zalo"
      description="Kiểm trùng số như khi thêm data thủ công."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={save} disabled={saving}>
            Tạo data
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Tên lao động">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={150} />
        </Field>
        <Field label="Số điện thoại">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} inputMode="tel" />
        </Field>
        <Field label="Nguồn">
          <Select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            <option value="">— Chọn —</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Nhóm">
          <Select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">— Chọn —</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Ghi chú (tuỳ chọn)">
          <Textarea rows={2} value={mktNote} onChange={(e) => setMktNote(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function StartChatModal({
  accounts,
  initialPhone,
  onClose,
  onOpened,
}: {
  accounts: ZaloAccount[];
  initialPhone: string;
  onClose: () => void;
  onOpened: (conversationId: string) => void;
}) {
  const toast = useToast();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [phone, setPhone] = useState(initialPhone);
  const [busy, setBusy] = useState(false);

  const open = async () => {
    if (!accountId || !phone.trim()) return;
    setBusy(true);
    try {
      const res = await clientApi<{ conversation_id: string }>("/zalo-hub/start-chat", {
        method: "POST",
        body: JSON.stringify({ account_id: accountId, phone }),
      });
      onOpened(res.conversation_id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Nhắn Zalo theo số điện thoại"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={open} disabled={busy || !accountId || !phone.trim()}>
            {busy ? "Đang tìm…" : "Mở hội thoại"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {accounts.length === 0 ? (
          <p className="text-sm text-red-600">Không có tài khoản Zalo nào đang kết nối.</p>
        ) : (
          <Field label="Nhắn bằng tài khoản Zalo">
            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Số điện thoại">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="09xxxxxxxx" autoFocus />
        </Field>
      </div>
    </Modal>
  );
}
