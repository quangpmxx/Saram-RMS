"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  ImagePlus,
  Link2,
  Link2Off,
  MessageSquarePlus,
  Pin,
  Search,
  Send,
  Star,
  UserPlus,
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

const FILTERS = [
  { key: "all", label: "Tất cả" },
  { key: "unread", label: "Chưa đọc" },
  { key: "waiting", label: "Chờ trả lời" },
  { key: "important", label: "Quan trọng" },
  { key: "unlinked", label: "Chưa liên kết" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

interface Props {
  accounts: ZaloAccount[];
  canCreateLead: boolean;
  sources: LeadSource[];
  teams: Team[];
  ownTeamId: string | null;
  initialPhone: string | null;
}

/** Hộp thư 3 cột: hội thoại · tin nhắn · hồ sơ ứng viên. Điện thoại: 1 cột, bấm để mở. */
export function ZaloInbox({ accounts, canCreateLead, sources, teams, ownTeamId, initialPhone }: Props) {
  const toast = useToast();
  const [accountId, setAccountId] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [q, setQ] = useState("");
  const [conversations, setConversations] = useState<ZaloConversation[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [startChat, setStartChat] = useState(Boolean(initialPhone));
  const [now, setNow] = useState(() => Date.now());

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

  const onConversationChanged = (c: ZaloConversation) =>
    setConversations((list) => list.map((x) => (x.id === c.id ? c : x)));

  return (
    <div className="flex h-[calc(100dvh-9.5rem)] min-h-[480px] overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
      {/* Cột 1: danh sách hội thoại */}
      <aside className={cn("flex w-full flex-col border-r border-slate-200 md:w-80 md:shrink-0", selectedId && "hidden md:flex")}>
        <div className="space-y-2 border-b border-slate-100 p-2.5">
          <div className="flex gap-1.5">
            <Select uiSize="sm" value={accountId} onChange={(e) => setAccountId(e.target.value)} className="min-w-0 flex-1">
              <option value="">Tất cả tài khoản Zalo</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.status === "connected" ? "● " : "○ "}
                  {a.label}
                </option>
              ))}
            </Select>
            <Button size="sm" variant="outline" title="Nhắn số điện thoại mới" onClick={() => setStartChat(true)} disabled={!connected.length}>
              <MessageSquarePlus className="size-4" />
            </Button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 size-4 text-slate-400" />
            <Input uiSize="sm" className="pl-8" placeholder="Tìm tên, SĐT…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="-mx-0.5 flex gap-1 overflow-x-auto px-0.5">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold",
                  filter === f.key ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {loadingList ? (
            <p className="p-4 text-center text-sm text-slate-400">Đang tải…</p>
          ) : conversations.length === 0 ? (
            <p className="p-4 text-center text-sm text-slate-400">
              {accounts.length ? "Không có hội thoại nào" : "Bạn chưa được giao tài khoản Zalo nào"}
            </p>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={cn(
                  "flex w-full gap-2.5 border-b border-slate-50 px-3 py-2.5 text-left hover:bg-slate-50",
                  c.id === selectedId && "bg-blue-50 hover:bg-blue-50",
                )}
              >
                <ContactAvatar name={c.contact.name} url={c.contact.avatar_url} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className={cn("truncate text-sm", c.unread_count ? "font-bold text-slate-900" : "font-medium text-slate-700")}>
                      {c.lead?.name ?? c.contact.name}
                    </span>
                    {c.pinned && <Pin className="size-3 shrink-0 text-slate-400" />}
                    {c.important && <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />}
                    <span className="ml-auto shrink-0 text-[11px] text-slate-400">{formatMsgTime(c.last_message_at)}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className={cn("truncate text-xs", c.unread_count ? "font-semibold text-slate-800" : "text-slate-500")}>
                      {c.last_message_text ?? ""}
                    </span>
                    {c.unread_count > 0 && (
                      <span className="ml-auto shrink-0 rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">{c.unread_count}</span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11px]">
                    {!accountId && accounts.length > 1 && <span className="text-slate-400">{c.zalo_account.label}</span>}
                    {c.waiting_since && (
                      <span className="inline-flex items-center gap-0.5 font-semibold text-amber-600">
                        <Clock className="size-3" />
                        chờ {formatDuration(Math.max(0, now - new Date(c.waiting_since).getTime()) / 60000)}
                      </span>
                    )}
                    {!c.lead && <span className="text-slate-400">· chưa liên kết</span>}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Cột 2 + 3 */}
      {selected ? (
        <>
          <ChatPanel
            key={selected.id}
            conversation={selected}
            account={accounts.find((a) => a.id === selected.zalo_account.id) ?? null}
            version={messagesVersion}
            onBack={() => setSelectedId(null)}
            onChanged={onConversationChanged}
          />
          <LeadPanel
            key={`lead-${selected.id}`}
            conversation={selected}
            canCreateLead={canCreateLead}
            sources={sources}
            teams={teams}
            ownTeamId={ownTeamId}
            onChanged={onConversationChanged}
          />
        </>
      ) : (
        <div className="hidden flex-1 place-items-center text-sm text-slate-400 md:grid">Chọn một hội thoại để xem tin nhắn</div>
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

function ContactAvatar({ name, url, size = "size-10" }: { name: string; url: string | null; size?: string }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className={cn(size, "shrink-0 rounded-full object-cover")} referrerPolicy="no-referrer" />;
  }
  return (
    <span className={cn(size, "grid shrink-0 place-items-center rounded-full bg-blue-100 text-sm font-bold text-blue-700")}>
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

// ---------------------------------------------------------------------------- tin nhắn

function ChatPanel({
  conversation,
  account,
  version,
  onBack,
  onChanged,
}: {
  conversation: ZaloConversation;
  account: ZaloAccount | null;
  version: number;
  onBack: () => void;
  onChanged: (c: ZaloConversation) => void;
}) {
  const toast = useToast();
  const [messages, setMessages] = useState<ZaloMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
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

  const loadOlder = async () => {
    const before = messages[0]?.sent_at;
    if (!before) return;
    const res = await clientApi<{ has_more: boolean; items: ZaloMessage[] }>(
      `/zalo-hub/conversations/${id}/messages?before=${encodeURIComponent(before)}`,
    );
    setMessages((old) => [...res.items, ...old]);
    setHasMore(res.has_more);
  };

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    try {
      await clientApi(`/zalo-hub/conversations/${id}/messages`, { method: "POST", body: JSON.stringify({ text: t }) });
      setText("");
      await loadLatest();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const sendImage = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Ảnh tối đa 10MB");
      return;
    }
    setSending(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      try {
        const bmp = await createImageBitmap(file);
        fd.append("width", String(bmp.width));
        fd.append("height", String(bmp.height));
        bmp.close();
      } catch {
        /* không đọc được kích thước — vẫn gửi */
      }
      await clientApiUpload(`/zalo-hub/conversations/${id}/images`, fd);
      await loadLatest();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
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

  const offline = account && account.status !== "connected";

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-2 border-b border-slate-200 px-3 py-2">
        <button type="button" onClick={onBack} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 md:hidden">
          <ArrowLeft className="size-5" />
        </button>
        <ContactAvatar name={conversation.contact.name} url={conversation.contact.avatar_url} size="size-9" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-slate-800">{conversation.contact.name}</div>
          <div className="truncate text-xs text-slate-500">
            {conversation.contact.phone ?? "Chưa rõ SĐT"} · qua {conversation.zalo_account.label}
          </div>
        </div>
        <button type="button" title="Ghim" onClick={() => toggle("pinned")} className="rounded-lg p-1.5 hover:bg-slate-100">
          <Pin className={cn("size-4", conversation.pinned ? "fill-slate-600 text-slate-600" : "text-slate-400")} />
        </button>
        <button type="button" title="Quan trọng" onClick={() => toggle("important")} className="rounded-lg p-1.5 hover:bg-slate-100">
          <Star className={cn("size-4", conversation.important ? "fill-amber-400 text-amber-400" : "text-slate-400")} />
        </button>
      </header>

      <div className="flex-1 space-y-1.5 overflow-y-auto bg-slate-50 px-3 py-3">
        {hasMore && (
          <div className="text-center">
            <button type="button" onClick={loadOlder} className="text-xs font-semibold text-blue-600 hover:underline">
              Xem tin cũ hơn
            </button>
          </div>
        )}
        {loading && <p className="text-center text-sm text-slate-400">Đang tải…</p>}
        {!loading && messages.length === 0 && (
          <p className="text-center text-sm text-slate-400">Chưa có tin nhắn nào trong RMS. Tin mới sẽ hiện ở đây.</p>
        )}
        {messages.map((m) => (
          <MessageBubble key={m.id} m={m} />
        ))}
        <div ref={bottomRef} />
      </div>

      <footer className="border-t border-slate-200 p-2">
        {offline && (
          <p className="mb-1.5 flex items-center gap-1 text-xs text-red-600">
            <AlertCircle className="size-3.5" />
            Tài khoản Zalo này đang mất kết nối — tin chưa gửi được.
          </p>
        )}
        <div className="flex items-end gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void sendImage(f);
            }}
          />
          <Button variant="ghost" size="sm" title="Gửi ảnh" onClick={() => fileRef.current?.click()} disabled={sending || !!offline}>
            <ImagePlus className="size-5" />
          </Button>
          <Textarea
            rows={1}
            value={text}
            placeholder="Nhập tin nhắn… (Enter để gửi, Shift+Enter xuống dòng)"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            className="max-h-40 min-h-[40px] flex-1 resize-none"
          />
          <Button size="sm" onClick={send} disabled={sending || !text.trim() || !!offline} title="Gửi">
            <Send className="size-4" />
          </Button>
        </div>
      </footer>
    </section>
  );
}

function MessageBubble({ m }: { m: ZaloMessage }) {
  const out = m.direction === "out";
  const recalled = m.status === "recalled";
  return (
    <div className={cn("flex", out ? "justify-end" : "justify-start")}>
      <div className={cn("max-w-[78%] space-y-0.5", out && "items-end text-right")}>
        <div
          className={cn(
            "inline-block whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-left text-sm",
            out ? "bg-blue-600 text-white" : "bg-white text-slate-800 ring-1 ring-slate-200",
            recalled && "opacity-50",
            m.status === "failed" && "bg-red-100 text-red-800",
          )}
        >
          {m.kind === "image" && m.attachment?.url && <MessageImage att={m.attachment} />}
          {m.kind === "file" && m.attachment?.url && (
            <a href={m.attachment.url} target="_blank" rel="noreferrer" className="underline">
              📎 {m.attachment.name ?? "Tệp"}
            </a>
          )}
          {m.kind === "link" && m.attachment?.url ? (
            <a href={m.attachment.url} target="_blank" rel="noreferrer" className="underline">
              {m.text}
            </a>
          ) : m.kind === "sticker" ? (
            <span className="italic opacity-75">[Sticker]</span>
          ) : (
            m.text && <span className={cn(m.kind === "image" && "mt-1 block")}>{m.text}</span>
          )}
        </div>
        <div className="flex items-center justify-end gap-1 px-1 text-[10px] text-slate-400" style={{ justifyContent: out ? "flex-end" : "flex-start" }}>
          {out && m.sent_by && <span>{m.sent_by} ·</span>}
          {out && !m.sent_by && <span>từ điện thoại ·</span>}
          <span>{formatMsgTime(m.sent_at)}</span>
          {recalled && <span>· đã thu hồi</span>}
          {out && !recalled && <MessageStatus status={m.status} />}
        </div>
        {m.status === "failed" && m.error && <div className="px-1 text-[11px] text-red-600">{m.error}</div>}
      </div>
    </div>
  );
}

function MessageStatus({ status }: { status: string }) {
  if (status === "queued") return <span title="Đang gửi">· đang gửi…</span>;
  if (status === "failed") return <span className="text-red-600">· lỗi</span>;
  if (status === "seen") return <CheckCheck className="size-3 text-blue-500" aria-label="Đã xem" />;
  if (status === "delivered") return <CheckCheck className="size-3" aria-label="Đã nhận" />;
  return <Check className="size-3" aria-label="Đã gửi" />;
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
  if (!src) return <span className="text-xs opacity-75">[Ảnh]</span>;
  return (
    <a href={att.local ? src : (att.url ?? src)} target="_blank" rel="noreferrer">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Ảnh" className="max-h-64 max-w-full rounded-lg" referrerPolicy="no-referrer" />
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
    <aside className="hidden w-80 shrink-0 flex-col gap-3 overflow-y-auto border-l border-slate-200 p-3 xl:flex">
      <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Hồ sơ ứng viên</h3>
      {lead ? (
        <div className="space-y-3">
          <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <Link href={`/candidates/${lead.id}`} className="font-semibold text-blue-700 hover:underline">
              {lead.name}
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
          <Field label="Ghi chú chăm sóc" hint="Lưu vào lịch sử ghi chú của hồ sơ (có chữ [Zalo] ở đầu).">
            <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="vd: Đã tư vấn đơn hàng X, hẹn PV thứ 5" />
          </Field>
          <Button size="sm" onClick={saveNote} disabled={busy || !note.trim()}>
            Lưu ghi chú
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-500">Hội thoại chưa liên kết hồ sơ nào.</p>
          {suggestions === null ? (
            <p className="text-xs text-slate-400">Đang tìm hồ sơ cùng số…</p>
          ) : suggestions.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-600">Hồ sơ cùng SĐT {conversation.contact.phone}:</div>
              {suggestions.map((s) => (
                <div key={s.id} className="flex items-center gap-2 rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200">
                  <div className="min-w-0 flex-1">
                    <Link href={`/candidates/${s.id}`} className="block truncate text-sm font-semibold text-slate-800 hover:underline">
                      {s.name}
                    </Link>
                    <div className="text-xs text-slate-500">{s.assigned_to ?? "Chưa giao"}</div>
                  </div>
                  <Button size="xs" variant="outline" disabled={busy} onClick={() => link(s.id)}>
                    <Link2 className="mr-1 inline size-3.5" />
                    Liên kết
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              {conversation.contact.phone ? "Không thấy hồ sơ nào (trong phạm vi bạn xem được) có cùng số." : "Chưa biết SĐT người chat — hỏi số để tìm hồ sơ."}
            </p>
          )}
          {canCreateLead && (
            <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
              <UserPlus className="mr-1 inline size-4" />
              Tạo data từ hội thoại
            </Button>
          )}
        </div>
      )}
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
