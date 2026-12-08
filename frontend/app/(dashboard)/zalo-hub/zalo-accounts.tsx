"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Pencil, Plus, QrCode, RefreshCw, Trash2, UserRound } from "lucide-react";
import { clientApi } from "@/lib/api-client";
import { useToast } from "@/lib/toast-context";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Field, Input, Select } from "@/components/ui/form";
import { cn } from "@/lib/cn";
import { ZALO_STATUS_LABEL, formatDuration, type ZaloAccount } from "./zalo-types";

interface StaffOption {
  id: string;
  name: string;
  role: string;
}

/**
 * Quản lý tài khoản Zalo: thêm bằng quét QR, kết nối lại, đổi người phụ trách, giao người
 * chăm sóc chung (zalo.manage). Người phụ trách tự quét QR lại được cho tài khoản của mình.
 */
export function ZaloAccounts({
  accounts,
  canManage,
  onChanged,
}: {
  accounts: ZaloAccount[];
  canManage: boolean;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [staff, setStaff] = useState<StaffOption[]>([]);
  const [editing, setEditing] = useState<ZaloAccount | "new" | null>(null);
  const [qrFor, setQrFor] = useState<string | null>(null);

  useEffect(() => {
    if (canManage) clientApi<StaffOption[]>("/zalo-hub/staff").then(setStaff).catch(() => undefined);
  }, [canManage]);

  // Đang chờ quét QR: hỏi lại mỗi 3 giây (phòng khi lỡ sự kiện realtime).
  useEffect(() => {
    if (!qrFor) return;
    const t = setInterval(onChanged, 3000);
    return () => clearInterval(t);
  }, [qrFor, onChanged]);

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

  const qrAccount = accounts.find((a) => a.id === qrFor) ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3 rounded-2xl bg-blue-50/70 p-4 ring-1 ring-blue-100">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-600 text-white shadow-md shadow-blue-600/25">
          <QrCode className="size-5" />
        </div>
        <div className="min-w-0 flex-1 text-sm text-slate-600">
          <div className="font-semibold text-slate-900">Liên kết bằng mã QR</div>
          Mở Zalo trên điện thoại → quét mã. Không mở Zalo Web (chat.zalo.me) của cùng tài khoản ở trình duyệt khác vì RMS sẽ bị
          ngắt; dùng Zalo trên điện thoại vẫn bình thường.
        </div>
        {canManage && (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="mr-1 inline size-4" />
            Thêm tài khoản Zalo
          </Button>
        )}
      </div>

      {accounts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          {canManage ? "Chưa có tài khoản Zalo nào. Bấm “Thêm tài khoản Zalo”." : "Bạn chưa được giao tài khoản Zalo nào."}
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {accounts.map((a) => {
            const st = ZALO_STATUS_LABEL[a.status] ?? ZALO_STATUS_LABEL.error;
            const ok = a.status === "connected";
            return (
              <div key={a.id} className="flex flex-col rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 transition hover:shadow-md">
                <div className="flex items-start gap-3">
                  <div className="relative shrink-0">
                    {a.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.avatar_url} alt="" className="size-12 rounded-full object-cover ring-1 ring-slate-200" />
                    ) : (
                      <span className="grid size-12 place-items-center rounded-full bg-gradient-to-br from-sky-400 to-blue-600 text-base font-bold text-white">
                        {a.label.trim().charAt(0).toUpperCase() || "Z"}
                      </span>
                    )}
                    <span
                      className={cn(
                        "absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full ring-2 ring-white",
                        ok ? "bg-emerald-500" : a.status === "pending_qr" ? "bg-amber-400" : "bg-red-500",
                      )}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold text-slate-900">{a.label}</div>
                    <div className="truncate text-sm text-slate-500">{a.zalo_name ?? "Chưa đăng nhập"}</div>
                    <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", st.className)}>{st.text}</span>
                  </div>
                  <div className="flex shrink-0 gap-0.5">
                    {canManage && (
                      <button type="button" title="Sửa" onClick={() => setEditing(a)} className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                        <Pencil className="size-4" />
                      </button>
                    )}
                    {canManage && (
                      <button type="button" title="Gỡ" onClick={() => remove(a)} className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600">
                        <Trash2 className="size-4" />
                      </button>
                    )}
                  </div>
                </div>

                {a.last_error && !ok && (
                  <div className="mt-3 flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                    {a.last_error}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-4 gap-2 rounded-xl bg-slate-50 p-2.5 text-center">
                  <Stat label="Chưa đọc" value={a.unread_conversations} />
                  <Stat label="Chờ trả lời" value={a.waiting_conversations} warn={a.waiting_conversations > 0} />
                  <Stat label="Tin đến 7 ngày" value={a.inbound_7d} />
                  <Stat label="Phản hồi TB" value={a.avg_response_minutes_7d === null ? "—" : formatDuration(a.avg_response_minutes_7d)} />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">
                    <UserRound className="size-3" />
                    {a.owner.name}
                  </span>
                  {a.members.map((m) => (
                    <span key={m.id} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                      {m.name}
                    </span>
                  ))}
                  {a.members.length === 0 && <span className="text-slate-400">Chưa giao ai chăm sóc chung</span>}
                </div>

                {a.can_login && !ok && (
                  <div className="mt-3 flex gap-2 border-t border-slate-100 pt-3">
                    {a.zalo_uid && (
                      <Button size="sm" variant="outline" onClick={() => login(a.id, false)}>
                        <RefreshCw className="mr-1 inline size-3.5" />
                        Kết nối lại
                      </Button>
                    )}
                    <Button size="sm" onClick={() => login(a.id, true)}>
                      <QrCode className="mr-1 inline size-3.5" />
                      Quét QR
                    </Button>
                  </div>
                )}
                {a.can_login && ok && (
                  <button
                    type="button"
                    onClick={() => login(a.id, true)}
                    className="mt-3 self-start text-xs text-slate-400 hover:text-blue-600"
                  >
                    Đăng nhập lại bằng QR
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editing && (
        <AccountForm
          account={editing === "new" ? null : editing}
          staff={staff}
          onClose={() => setEditing(null)}
          onSaved={(newId) => {
            setEditing(null);
            onChanged();
            if (newId) setQrFor(newId);
          }}
        />
      )}

      {qrFor && (
        <Modal
          title="Quét mã QR bằng Zalo trên điện thoại"
          description="Mở Zalo → biểu tượng mã QR → quét mã dưới đây, rồi bấm Đăng nhập trên điện thoại."
          footer={
            <Button variant="outline" onClick={() => setQrFor(null)}>
              Đóng
            </Button>
          }
        >
          <div className="flex flex-col items-center gap-3 py-2">
            {qrAccount?.status === "connected" ? (
              <p className="text-sm font-semibold text-emerald-600">
                Đã kết nối {qrAccount.zalo_name ? `“${qrAccount.zalo_name}”` : ""}. Bạn có thể đóng cửa sổ này.
              </p>
            ) : qrAccount?.qr_image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={qrAccount.qr_image} alt="Mã QR đăng nhập Zalo" className="size-64 rounded-lg ring-1 ring-slate-200" />
            ) : (
              <p className="text-sm text-slate-500">Đang lấy mã QR…</p>
            )}
            {qrAccount?.last_error && qrAccount.status !== "connected" && (
              <p className="text-center text-sm text-slate-600">{qrAccount.last_error}</p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

function AccountForm({
  account,
  staff,
  onClose,
  onSaved,
}: {
  account: ZaloAccount | null;
  staff: StaffOption[];
  onClose: () => void;
  onSaved: (newId: string | null) => void;
}) {
  const toast = useToast();
  const [label, setLabel] = useState(account?.label ?? "");
  const [ownerId, setOwnerId] = useState(account?.owner.id ?? "");
  const [memberIds, setMemberIds] = useState<string[]>(account?.members.map((m) => m.id) ?? []);
  const [memberPick, setMemberPick] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!label.trim() || !ownerId) {
      toast.error("Nhập tên gợi nhớ và chọn người phụ trách");
      return;
    }
    setSaving(true);
    try {
      if (account) {
        await clientApi(`/zalo-hub/accounts/${account.id}`, {
          method: "PATCH",
          body: JSON.stringify({ label, owner_id: ownerId, member_ids: memberIds.filter((id) => id !== ownerId) }),
        });
        toast.success("Đã lưu");
        onSaved(null);
      } else {
        const res = await clientApi<{ id: string }>("/zalo-hub/accounts", {
          method: "POST",
          body: JSON.stringify({ label, owner_id: ownerId }),
        });
        onSaved(res.id);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const nameOf = (id: string) => staff.find((s) => s.id === id)?.name ?? "…";

  return (
    <Modal
      title={account ? "Sửa tài khoản Zalo" : "Thêm tài khoản Zalo"}
      description={account ? undefined : "Lưu xong sẽ hiện mã QR để quét bằng Zalo của tài khoản này."}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Huỷ
          </Button>
          <Button onClick={save} disabled={saving}>
            {account ? "Lưu" : "Lưu và lấy mã QR"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Tên gợi nhớ">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="vd: Zalo tuyển dụng – Lan" maxLength={120} />
        </Field>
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
        {account && (
          <Field label="Người được chăm sóc chung" hint="Những người này xem và trả lời tin của tài khoản Zalo này.">
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {memberIds.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                    {nameOf(id)}
                    <button type="button" className="text-slate-400 hover:text-red-600" onClick={() => setMemberIds(memberIds.filter((m) => m !== id))}>
                      ×
                    </button>
                  </span>
                ))}
                {memberIds.length === 0 && <span className="text-xs text-slate-400">Chưa có ai</span>}
              </div>
              <Select
                value={memberPick}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id && !memberIds.includes(id)) setMemberIds([...memberIds, id]);
                  setMemberPick("");
                }}
              >
                <option value="">+ Thêm người…</option>
                {staff
                  .filter((s) => s.id !== ownerId && !memberIds.includes(s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            </div>
          </Field>
        )}
      </div>
    </Modal>
  );
}

function Stat({ label, value, warn }: { label: string; value: number | string; warn?: boolean }) {
  return (
    <div>
      <div className={cn("text-base font-bold tabular-nums", warn ? "text-amber-600" : "text-slate-900")}>{value}</div>
      <div className="text-[10px] leading-tight text-slate-500">{label}</div>
    </div>
  );
}
