"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { OFFICE_LABEL, type Office } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/lib/toast-context";

interface WorkTime {
  office: string;
  location_configured: boolean;
  work_start_time: string | null;
  duty_start_time: string | null;
}

/**
 * Đặt giờ đi làm cố định theo văn phòng (2026-11-30). Check in sau giờ này là
 * đi muộn: không tự tick công ở bảng thủ công, chỉ hiện ở bảng "Chấm công
 * phần mềm". Người trực ca Sáng (T2–T7, lấy từ Lịch trực ở trang Báo cáo) dùng
 * giờ riêng. Quyền checkin.manage.
 */
export function WorkTimeModal({ office, onClose }: { office: Office; onClose: () => void }) {
  const toast = useToast();
  const [data, setData] = useState<WorkTime | null>(null);
  const [startTime, setStartTime] = useState("");
  const [dutyTime, setDutyTime] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    clientApi<WorkTime>(`/checkin/work-time?office=${office}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setStartTime(res.work_start_time ?? "");
        setDutyTime(res.duty_start_time ?? "");
      })
      .catch(() => !cancelled && setError("Không tải được giờ đi làm, vui lòng thử lại."));
    return () => {
      cancelled = true;
    };
  }, [office]);

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      await clientApi(`/checkin/work-time?office=${office}`, {
        method: "PUT",
        body: JSON.stringify({ work_start_time: startTime || null, duty_start_time: dutyTime || null }),
      });
      toast.success("Đã lưu giờ đi làm.");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không lưu được, vui lòng thử lại.");
    } finally {
      setSaving(false);
    }
  }

  const disabled = !data?.location_configured;

  return (
    <Modal
      title={`Giờ đi làm — ${OFFICE_LABEL[office]}`}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Đóng
          </Button>
          <Button type="button" onClick={() => void handleSave()} disabled={saving || disabled}>
            {saving ? "Đang lưu..." : "Lưu"}
          </Button>
        </>
      }
    >
      {!data && !error && <p className="text-sm text-slate-400">Đang tải...</p>}
      {data && disabled && (
        <p className="text-sm text-amber-700">
          Văn phòng này chưa cài vị trí Check in. Cài vị trí trước (Cài đặt tài khoản → Cài đặt Check in).
        </p>
      )}
      {data && !disabled && (
        <div className="flex flex-col gap-3">
          <Field label="Giờ đi làm">
            <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
          </Field>
          <Field label="Giờ đi làm của người trực ca Sáng (Thứ 2 – Thứ 7)">
            <Input type="time" value={dutyTime} onChange={(e) => setDutyTime(e.target.value)} />
          </Field>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </Modal>
  );
}
