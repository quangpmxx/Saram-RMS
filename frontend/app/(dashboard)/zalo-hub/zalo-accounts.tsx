"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock3, Download, History, Link2, Pencil, QrCode, RefreshCw, Search, Trash2, UserRound, XCircle } from "lucide-react";
import { clientApi, clientApiBlob } from "@/lib/api-client";
import { useToast } from "@/lib/toast-context";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Field, Input, Select } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import { ZALO_STATUS_LABEL, formatDuration, type ZaloAccount } from "./zalo-types";

export interface StaffOption {
  id: string;
  name: string;
  role: string;
}

export function useStaffOptions(enabled: boolean): StaffOption[] {
  const [staff, setStaff] = useState<StaffOption[]>([]);
  useEffect(() => {
    if (enabled) clientApi<StaffOption[]>("/zalo-hub/staff").then(setStaff).catch(() => undefined);
  }, [enabled]);
  return staff;
}

function AccountAvatar({ a, size = "size-12" }: { a: ZaloAccount; size?: string }) {
  if (a.avatar_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={a.avatar_url} alt="" className={cn(size, "shrink-0 rounded-full object-cover ring-1 ring-slate-200")} referrerPolicy="no-referrer" />;
  }
  return (
    <span className={cn(size, "grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-sky-400 to-blue-600 font-bold text-white")}>
      {a.label.trim().charAt(0).toUpperCase() || "Z"}
    </span>
  );
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function StatusIcon({ status }: { status: string }) {
  const label = ZALO_STATUS_LABEL[status]?.text ?? status;
  if (status === "connected") return <CheckCircle2 className="size-6 text-emerald-500" aria-label={label} />;
  if (status === "pending_qr") return <Clock3 className="size-6 text-amber-500" aria-label={label} />;
  return <XCircle className="size-6 text-red-500" aria-label={label} />;
}

// ============================================================================ Liên kết tài khoản

/**
 * Cài đặt › Liên kết tài khoản: bảng tài khoản Zalo (biệt danh, SĐT, bạn bè, trạng thái),
 * Thêm liên kết (quét QR ngay), Liên kết từ xa (người phụ trách tự quét trên máy mình), Xuất Excel.
 */
export function ZaloLinkAccounts({
  accounts,
  canManage,
  canLinkOwn,
  onChanged,
}: {
  accounts: ZaloAccount[];
  canManage: boolean;
  /** Tự liên kết Zalo của mình (zalo.link_own) — phụ trách luôn là chính mình. */
  canLinkOwn: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const staff = useStaffOptions(canManage);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState<"qr" | "remote" | null>(null);
  const [renaming, setRenaming] = useState<ZaloAccount | null>(null);
  const [qrFor, setQrFor] = useState<string | null>(null);

  // Đang chờ quét QR: hỏi lại mỗi 3 giây (phòng khi lỡ sự kiện realtime).
  useEffect(() => {
    if (!qrFor) return;
    const t = setInterval(onChanged, 3000);
    return () => clearInterval(t);
  }, [qrFor, onChanged]);

  const rows = useMemo(() => {
    const kw = q.trim().toLowerCase();
    return accounts.filter(
      (a) =>
        (!status || (status === "error" ? a.status === "error" || a.status === "disconnected" : a.status === status)) &&
        (!kw || [a.label, a.zalo_name ?? "", a.zalo_phone ?? ""].some((s) => s.toLowerCase().includes(kw))),
    );
  }, [accounts, status, q]);

  const login = async (id: string, qr: boolean) => {
    try {
      await clientApi(`/zalo-hub/accounts/${id}/login`, { method: "POST", body: JSON.stringify({ qr }) });
      if (qr) setQrFor(id);
      else toast.success("Đang kết nối lại…");
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const syncOld = async (id: string) => {
    try {
      await clientApi(`/zalo-hub/accounts/${id}/sync`, { method: "POST" });
      toast.success("Đã gửi yêu cầu — mở Zalo trên điện thoại và bấm Đồng ý");
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const remove = async (a: ZaloAccount) => {
    if (!window.confirm(`Gỡ tài khoản Zalo "${a.label}" khỏi RMS? Tin nhắn cũ vẫn giữ tới hạn 6 tháng.`)) return;
    try {
      await clientApi(`/zalo-hub/accounts/${a.id}`, { method: "DELETE" });
      toast.success("Đã gỡ tài khoản Zalo");
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const exportExcel = async () => {
    try {
      const blob = await clientApiBlob("/zalo-hub/accounts/export");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "tai-khoan-zalo.xlsx";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const qrAccount = accounts.find((a) => a.id === qrFor) ?? null;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Liên kết tài khoản</h2>
        <p className="mt-1 text-sm leading-relaxed text-slate-600">
          Liên kết các tài khoản Zalo của công ty bằng quét mã QR — không cần mật khẩu Zalo.
          <br />
          Không mở Zalo Web (chat.zalo.me) của cùng tài khoản ở trình duyệt khác vì RMS sẽ bị ngắt; dùng Zalo trên điện thoại vẫn bình thường.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-full bg-blue-600 text-[11px] font-black italic text-white">Zalo</span>
          <span className="text-base font-bold text-slate-900">Danh sách tài khoản</span>
          <span className="rounded-full bg-slate-100 px-2 text-xs font-semibold text-slate-600">{accounts.length}</span>
        </div>
        <Select uiSize="sm" value={status} onChange={(e) => setStatus(e.target.value)} className="w-44">
          <option value="">Tất cả trạng thái</option>
          <option value="connected">Đang kết nối</option>
          <option value="pending_qr">Chờ quét QR</option>
          <option value="error">Mất kết nối / lỗi</option>
        </Select>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input uiSize="sm" className="w-56 pl-8" placeholder="Tìm kiếm tên tài khoản" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Button size="sm" variant="secondary" onClick={exportExcel} disabled={!accounts.length}>
          <Download className="mr-1 inline size-4" />
          Xuất Excel
        </Button>
        {canManage && (
            <Button size="sm" variant="outline" onClick={() => setAdding("remote")} title="Tạo tài khoản cho nhân viên — người đó tự quét QR trên máy mình">
              Liên kết từ xa
            </Button>
        )}
        {(canManage || canLinkOwn) && (
            <Button size="sm" onClick={() => setAdding("qr")}>
              {canManage ? "Thêm liên kết" : "Liên kết Zalo của tôi"}
            </Button>
        )}
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[13px] font-semibold text-slate-700">
              <th className="w-14 px-4 py-3 text-center">STT</th>
              <th className="px-4 py-3">Tên đăng nhập</th>
              <th className="w-28 px-4 py-3 text-center">Bạn bè</th>
              <th className="w-28 px-4 py-3 text-center">Trạng thái</th>
              <th className="w-36 px-4 py-3 text-center">Hành động</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                  {accounts.length === 0
                    ? canManage || canLinkOwn
                      ? `Chưa có tài khoản Zalo nào — bấm “${canManage ? "Thêm liên kết" : "Liên kết Zalo của tôi"}”.`
                      : "Bạn chưa được giao tài khoản Zalo nào."
                    : "Không có tài khoản nào khớp bộ lọc"}
                </td>
              </tr>
            )}
            {rows.map((a, i) => {
              const ok = a.status === "connected";
              return (
                <tr key={a.id} className="transition-colors hover:bg-slate-50/70">
                  <td className="px-4 py-4 text-center text-base font-semibold text-slate-700">{i + 1}</td>
                  <td className="px-4 py-4">
                    <div className="flex items-center gap-4">
                      <AccountAvatar a={a} />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900">{a.zalo_name ?? "Chưa đăng nhập"}</span>
                          {a.can_edit && (
                            <button
                              type="button"
                              title="Đổi biệt danh"
                              onClick={() => setRenaming(a)}
                              className="rounded p-0.5 text-blue-600 hover:bg-blue-50"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="text-[13px] text-red-500">Biệt danh : {a.label}</div>
                        <div className="text-[13px] text-slate-700">Số điện thoại : {a.zalo_phone ?? "—"}</div>
                        <div className="text-[13px] text-slate-700">Cập nhật lúc : {formatDateTime(a.updated_at)}</div>
                        <div className="flex items-center gap-1 text-[13px] text-slate-500">
                          <UserRound className="size-3.5" /> {a.owner.name}
                          {a.members.length > 0 && <span>+ {a.members.length} người chăm sóc chung</span>}
                        </div>
                        {a.last_error && <div className={`max-w-md text-xs ${ok ? "text-slate-500" : "text-amber-700"}`}>{a.last_error}</div>}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-4 text-center tabular-nums text-slate-700">{a.friend_count ?? "—"}</td>
                  <td className="px-4 py-4">
                    <div className="flex justify-center" title={ZALO_STATUS_LABEL[a.status]?.text}>
                      <StatusIcon status={a.status} />
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <div className="flex items-center justify-center gap-1">
                      {a.can_edit && (
                        <ActionButton title="Gỡ tài khoản" tone="red" onClick={() => remove(a)}>
                          <Trash2 className="size-[18px]" />
                        </ActionButton>
                      )}
                      {a.can_login && !ok && a.zalo_uid && (
                        <ActionButton title="Kết nối lại" onClick={() => login(a.id, false)}>
                          <RefreshCw className="size-[18px]" />
                        </ActionButton>
                      )}
                      {a.can_login && ok && (
                        <ActionButton title="Đồng bộ tin nhắn cũ (30 ngày) từ điện thoại" onClick={() => syncOld(a.id)}>
                          <History className="size-[18px]" />
                        </ActionButton>
                      )}
                      {a.can_login && (
                        <ActionButton title={ok ? "Liên kết lại bằng QR" : "Quét QR để liên kết"} tone={ok ? undefined : "blue"} onClick={() => login(a.id, true)}>
                          {ok ? <Link2 className="size-[18px]" /> : <QrCode className="size-[18px]" />}
                        </ActionButton>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {adding && (
        <NewAccountForm
          remote={adding === "remote"}
          self={!canManage}
          staff={staff}
          onClose={() => setAdding(null)}
          onSaved={(id) => {
            const remote = adding === "remote";
            setAdding(null);
            onChanged();
            if (remote) toast.success("Đã tạo — nhân viên phụ trách vào Zalo Hub › Cài đặt bấm Quét QR trên máy của mình");
            else setQrFor(id);
          }}
        />
      )}
      {renaming && (
        <RenameForm
          account={renaming}
          onClose={() => setRenaming(null)}
          onSaved={() => {
            setRenaming(null);
            onChanged();
          }}
        />
      )}
      {qrFor && <QrModal account={qrAccount} onClose={() => setQrFor(null)} />}
    </div>
  );
}

function ActionButton({ title, tone, onClick, children }: { title: string; tone?: "red" | "blue"; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={cn(
        "grid size-9 place-items-center rounded-lg transition",
        tone === "red" ? "text-red-500 hover:bg-red-50" : tone === "blue" ? "text-blue-600 hover:bg-blue-50" : "text-slate-600 hover:bg-slate-100",
      )}
    >
      {children}
    </button>
  );
}

function QrModal({ account, onClose }: { account: ZaloAccount | null; onClose: () => void }) {
  return (
    <Modal
      title="Quét mã QR bằng Zalo trên điện thoại"
      description="Mở Zalo → biểu tượng mã QR → quét mã dưới đây, rồi bấm Đăng nhập trên điện thoại."
      footer={
        <Button variant="outline" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      <div className="flex flex-col items-center gap-3 py-2">
        {account?.status === "connected" ? (
          <div className="flex flex-col items-center gap-2 py-6">
            <CheckCircle2 className="size-12 text-emerald-500" />
            <p className="text-sm font-semibold text-emerald-600">Đã liên kết {account.zalo_name ? `“${account.zalo_name}”` : ""}</p>
          </div>
        ) : account?.qr_image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={account.qr_image} alt="Mã QR đăng nhập Zalo" className="size-64 rounded-xl ring-1 ring-slate-200" />
        ) : (
          <div className="grid size-64 animate-pulse place-items-center rounded-xl bg-slate-100 text-sm text-slate-400">Đang lấy mã QR…</div>
        )}
        {account?.last_error && <p className="text-center text-sm text-slate-600">{account.last_error}</p>}
      </div>
    </Modal>
  );
}

function NewAccountForm({
  remote,
  self,
  staff,
  onClose,
  onSaved,
}: {
  remote: boolean;
  /** Tự liên kết Zalo của mình — không chọn người phụ trách. */
  self: boolean;
  staff: StaffOption[];
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const toast = useToast();
  const [label, setLabel] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!label.trim() || (!self && !ownerId)) {
      toast.error(self ? "Nhập biệt danh" : "Nhập biệt danh và chọn nhân viên phụ trách");
      return;
    }
    setSaving(true);
    try {
      const res = await clientApi<{ id: string }>("/zalo-hub/accounts", {
        method: "POST",
        // Tự liên kết: máy chủ luôn đặt người phụ trách là chính mình.
        body: JSON.stringify({ label, owner_id: self ? undefined : ownerId, remote }),
      });
      onSaved(res.id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      title={remote ? "Liên kết từ xa" : self ? "Liên kết Zalo của tôi" : "Thêm liên kết"}
      description={
        remote
          ? "Tạo tài khoản cho nhân viên. Người phụ trách tự vào Zalo Hub › Cài đặt bấm Quét QR trên máy của mình."
          : "Lưu xong sẽ hiện mã QR để quét bằng Zalo của tài khoản này."
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={save} disabled={saving}>
            {remote ? "Tạo" : "Lưu và lấy mã QR"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Biệt danh">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="vd: Lan tuyển dụng" maxLength={120} autoFocus />
        </Field>
        {!self && (
        <Field label="Nhân viên phụ trách">
          <Select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
            <option value="">— Chọn —</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        )}
      </div>
    </Modal>
  );
}

function RenameForm({ account, onClose, onSaved }: { account: ZaloAccount; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [label, setLabel] = useState(account.label);
  const save = async () => {
    if (!label.trim()) return;
    try {
      await clientApi(`/zalo-hub/accounts/${account.id}`, { method: "PATCH", body: JSON.stringify({ label }) });
      toast.success("Đã đổi biệt danh");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <Modal
      title="Đổi biệt danh"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={save}>Lưu</Button>
        </>
      }
    >
      <Field label="Biệt danh">
        <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} autoFocus />
      </Field>
    </Modal>
  );
}

// ============================================================================ Quản lý nhân viên

/** Cài đặt › Quản lý nhân viên: ai phụ trách, ai được chăm sóc chung từng tài khoản Zalo. */
export function ZaloStaffSettings({
  accounts,
  canManage,
  onChanged,
}: {
  accounts: ZaloAccount[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const staff = useStaffOptions(canManage);

  const save = async (a: ZaloAccount, patch: { owner_id?: string; member_ids?: string[] }) => {
    try {
      await clientApi(`/zalo-hub/accounts/${a.id}`, { method: "PATCH", body: JSON.stringify(patch) });
      toast.success("Đã lưu");
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Quản lý nhân viên</h2>
        <p className="mt-1 text-sm text-slate-600">
          Người phụ trách và người được <b>chăm sóc chung</b> thấy, trả lời tin của tài khoản Zalo đó. Người có quyền quản lý Zalo thấy mọi tài khoản.
        </p>
      </div>
      <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-[13px] font-semibold text-slate-700">
              <th className="px-4 py-3">Tài khoản Zalo</th>
              <th className="w-56 px-4 py-3">Phụ trách</th>
              <th className="px-4 py-3">Chăm sóc chung</th>
              <th className="w-28 px-4 py-3 text-right">Chờ trả lời</th>
              <th className="w-28 px-4 py-3 text-right">Phản hồi TB</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {accounts.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-12 text-center text-slate-500">
                  Chưa có tài khoản Zalo nào
                </td>
              </tr>
            )}
            {accounts.map((a) => {
              const memberIds = a.members.map((m) => m.id);
              return (
                <tr key={a.id} className="align-top">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <AccountAvatar a={a} size="size-9 text-sm" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900">{a.label}</div>
                        <div className="truncate text-xs text-slate-500">{a.zalo_name ?? "Chưa đăng nhập"}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {canManage ? (
                      <Select uiSize="sm" value={a.owner.id} onChange={(e) => save(a, { owner_id: e.target.value })}>
                        {!staff.some((s) => s.id === a.owner.id) && <option value={a.owner.id}>{a.owner.name}</option>}
                        {staff.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <span className="font-medium text-slate-800">{a.owner.name}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {a.members.map((m) => (
                        <span key={m.id} className="inline-flex items-center gap-1 rounded-full bg-blue-50 py-0.5 pl-2.5 pr-1.5 text-xs font-medium text-blue-800 ring-1 ring-blue-100">
                          {m.name}
                          {canManage && (
                            <button
                              type="button"
                              aria-label={`Bỏ ${m.name}`}
                              className="grid size-4 place-items-center rounded-full text-blue-400 hover:bg-blue-100 hover:text-red-600"
                              onClick={() => save(a, { member_ids: memberIds.filter((id) => id !== m.id) })}
                            >
                              ×
                            </button>
                          )}
                        </span>
                      ))}
                      {a.members.length === 0 && !canManage && <span className="text-xs text-slate-400">Chưa có ai</span>}
                      {canManage && (
                        <select
                          value=""
                          onChange={(e) => e.target.value && save(a, { member_ids: [...memberIds, e.target.value] })}
                          className="h-7 rounded-full border border-dashed border-slate-300 bg-white px-2 text-xs text-slate-500 outline-none hover:border-blue-400"
                        >
                          <option value="">+ Thêm người</option>
                          {staff
                            .filter((s) => s.id !== a.owner.id && !memberIds.includes(s.id))
                            .map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                        </select>
                      )}
                    </div>
                  </td>
                  <td className={cn("px-4 py-3 text-right tabular-nums", a.waiting_conversations > 0 && "font-semibold text-amber-600")}>
                    {a.waiting_conversations}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                    {a.avg_response_minutes_7d === null ? "—" : formatDuration(a.avg_response_minutes_7d)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
