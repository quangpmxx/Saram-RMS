"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus, QrCode, RefreshCw, Trash2 } from "lucide-react";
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
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          Đăng nhập Zalo của công ty bằng quét mã QR. Không mở Zalo Web (chat.zalo.me) của cùng tài khoản ở trình duyệt
          khác — RMS sẽ bị ngắt. Dùng Zalo trên điện thoại bình thường.
        </p>
        {canManage && (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="mr-1 inline size-4" />
            Thêm tài khoản Zalo
          </Button>
        )}
      </div>

      {accounts.length === 0 ? (
        <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 ring-1 ring-slate-200">
          {canManage ? "Chưa có tài khoản Zalo nào. Bấm “Thêm tài khoản Zalo”." : "Bạn chưa được giao tài khoản Zalo nào."}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-3 py-2">Tài khoản</th>
                <th className="px-3 py-2">Trạng thái</th>
                <th className="px-3 py-2">Phụ trách / chăm sóc chung</th>
                <th className="px-3 py-2 text-right">Chưa đọc</th>
                <th className="px-3 py-2 text-right">Chờ trả lời</th>
                <th className="px-3 py-2 text-right">Tin đến 7 ngày</th>
                <th className="px-3 py-2 text-right">Phản hồi TB</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accounts.map((a) => {
                const st = ZALO_STATUS_LABEL[a.status] ?? ZALO_STATUS_LABEL.error;
                return (
                  <tr key={a.id} className="align-top">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {a.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={a.avatar_url} alt="" className="size-8 rounded-full object-cover" />
                        ) : (
                          <span className="grid size-8 place-items-center rounded-full bg-blue-100 text-xs font-bold text-blue-700">Z</span>
                        )}
                        <div>
                          <div className="font-semibold text-slate-800">{a.label}</div>
                          <div className="text-xs text-slate-500">{a.zalo_name ?? "Chưa đăng nhập"}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", st.className)}>{st.text}</span>
                      {a.last_error && a.status !== "connected" && (
                        <div className="mt-1 max-w-[260px] text-xs text-slate-500">{a.last_error}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      <div className="font-semibold text-slate-800">{a.owner.name}</div>
                      {a.members.length > 0 && <div>+ {a.members.map((m) => m.name).join(", ")}</div>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.unread_conversations}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", a.waiting_conversations > 0 && "font-semibold text-amber-600")}>
                      {a.waiting_conversations}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{a.inbound_7d}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {a.avg_response_minutes_7d === null ? "—" : formatDuration(a.avg_response_minutes_7d)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        {a.can_login && a.status !== "connected" && a.zalo_uid && (
                          <Button size="xs" variant="outline" title="Kết nối lại bằng phiên đã lưu" onClick={() => login(a.id, false)}>
                            <RefreshCw className="size-3.5" />
                          </Button>
                        )}
                        {a.can_login && (
                          <Button size="xs" variant="outline" title="Quét QR đăng nhập" onClick={() => login(a.id, true)}>
                            <QrCode className="size-3.5" />
                          </Button>
                        )}
                        {canManage && (
                          <Button size="xs" variant="ghost" title="Sửa" onClick={() => setEditing(a)}>
                            <Pencil className="size-3.5" />
                          </Button>
                        )}
                        {canManage && (
                          <Button size="xs" variant="danger" title="Gỡ" onClick={() => remove(a)}>
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
