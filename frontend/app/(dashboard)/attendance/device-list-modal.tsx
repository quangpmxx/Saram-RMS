"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { ApiError, clientApi } from "@/lib/api-client";
import type { AccountDeviceItem, Office } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Ho_Chi_Minh",
  });
}

/** Mã máy ngắn — khớp cột "Mã máy" ở bảng Check in GPS. */
function shortDeviceId(id: string): string {
  return id.replace(/-/g, "").slice(-8).toUpperCase().replace(/^(.{4})/, "$1-");
}

/**
 * Danh sách điện thoại/máy tính bảng theo nhân viên (2026-12-04): máy nào mở
 * app bằng tài khoản lần đầu thì ghi nhận là máy của người đó.
 */
export function DeviceListModal({ office, onClose }: { office?: Office; onClose: () => void }) {
  const [devices, setDevices] = useState<AccountDeviceItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    clientApi<AccountDeviceItem[]>(`/checkin/devices${office ? `?office=${office}` : ""}`)
      .then((result) => {
        if (!cancelled) setDevices(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Không tải được danh sách thiết bị");
      });
    return () => {
      cancelled = true;
    };
  }, [office]);

  // Gom theo nhân viên (backend đã sắp theo tên rồi theo lần đầu thấy).
  const groups: Array<{ accountId: string; fullName: string; items: AccountDeviceItem[] }> = [];
  for (const d of devices ?? []) {
    const last = groups[groups.length - 1];
    if (last && last.accountId === d.account_id) last.items.push(d);
    else groups.push({ accountId: d.account_id, fullName: d.full_name, items: [d] });
  }

  return (
    <Modal
      title="Thiết bị nhân viên"
      maxWidth="max-w-4xl"
      footer={
        <Button type="button" variant="outline" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : !devices ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />
          Đang tải...
        </div>
      ) : groups.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">Chưa ghi nhận thiết bị nào</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-brand-50 text-xs font-semibold text-brand-900 uppercase">
              <tr>
                <th className="px-3 py-2">Nhân viên</th>
                <th className="px-3 py-2">Mã máy</th>
                <th className="px-3 py-2">Loại máy</th>
                <th className="px-3 py-2">Lần đầu</th>
                <th className="px-3 py-2">Lần cuối</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) =>
                group.items.map((d, index) => (
                  <tr key={d.id} className={index === 0 ? "border-t border-slate-200" : ""}>
                    {index === 0 && (
                      <td rowSpan={group.items.length} className="px-3 py-2 align-top font-medium text-slate-900">
                        {group.fullName}
                        <span className="block text-xs font-normal text-slate-500">{group.items.length} thiết bị</span>
                      </td>
                    )}
                    <td className="px-3 py-2">
                      <span className="font-mono font-semibold whitespace-nowrap text-slate-700" title="Mã riêng của máy — cùng mã là cùng 1 máy">
                        {shortDeviceId(d.device_id)}
                      </span>
                      {d.shared_with.length > 0 && (
                        <span
                          className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-600"
                          title="Cùng 1 máy đã mở app bằng nhiều tài khoản"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                          Máy này cũng dùng tài khoản: {d.shared_with.join(", ")}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{[d.device, d.browser].filter(Boolean).join(" · ")}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-600">{formatDateTime(d.first_seen_at)}</td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-600">{formatDateTime(d.last_seen_at)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
