"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ApiError } from "@/lib/api-client";
import { useToast } from "@/lib/toast-context";
import { formatMoney, salesImportApi, type SalesImport, type SalesImportPreview } from "@/lib/payroll-api";

const errText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback);
const thClass = "border-b border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-slate-600 whitespace-nowrap";
const tdClass = "border-b border-slate-100 px-3 py-1.5 text-sm text-slate-700 whitespace-nowrap";

/**
 * Tải doanh số Sale từ file chốt công của kế toán (2026-12-07): mỗi lao động trên 6 công được
 * tính hoa hồng cho Sale của họ — CT × mức CT + TV × mức TV. Tên sale phần mềm không nhận ra
 * thì kế toán chọn ở ô thả xuống; lần sau tên đó tự nhận theo lựa chọn này.
 */
export function SalesImportModal({
  payrollId,
  current,
  onClose,
  onSaved,
}: {
  payrollId: string;
  current: SalesImport | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<SalesImportPreview | null>(null);
  const [rateCt, setRateCt] = useState(String(current?.rate_ct ?? 100000));
  const [rateTv, setRateTv] = useState(String(current?.rate_tv ?? 70000));
  const [picked, setPicked] = useState<Record<string, string>>({});

  async function readFile(file: File | null) {
    if (!file) return;
    setBusy(true);
    try {
      const p = await salesImportApi.preview(payrollId, file);
      setPreview(p);
      setRateCt(String(p.rate_ct));
      setRateTv(String(p.rate_tv));
      setPicked(Object.fromEntries(p.groups.map((g) => [g.name, g.account_id ?? ""])));
    } catch (e) {
      toast.error(errText(e, "Không đọc được file"));
    } finally {
      setBusy(false);
    }
  }

  const ct = Number(rateCt) || 0;
  const tv = Number(rateTv) || 0;
  const groups = preview?.groups ?? [];
  const unmatched = groups.filter((g) => !picked[g.name] && g.ct + g.tv > 0);
  // Người được chọn nhưng không có phiếu trong bảng lương này → doanh số không vào lương.
  const noSlip = new Set((preview?.accounts ?? []).filter((a) => !a.has_slip).map((a) => a.id));
  const lost = groups.filter((g) => picked[g.name] && noSlip.has(picked[g.name]) && g.ct + g.tv > 0);
  const total = groups.reduce((t, g) => t + (picked[g.name] ? g.ct * ct + g.tv * tv : 0), 0);

  async function save() {
    if (!preview) return;
    if (unmatched.length && !window.confirm(`Còn ${unmatched.length} tên sale chưa chọn nhân viên — phần doanh số đó sẽ không được tính. Vẫn lưu?`)) return;
    setBusy(true);
    try {
      await salesImportApi.save(payrollId, {
        file_name: preview.file_name,
        rate_ct: Math.round(ct),
        rate_tv: Math.round(tv),
        groups: groups.map((g) => ({ ...g, account_id: picked[g.name] || null })),
      });
      toast.success("Đã lưu doanh số Sale và tính lại bảng lương");
      onSaved();
    } catch (e) {
      toast.error(errText(e, "Không lưu được"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Tải doanh số Sale từ Excel"
      description='File chốt công của kế toán, cần 3 cột "SALE", "TỔNG CÔNG", "Loại hình" (CT / TV). Lao động trên 6 công mới được tính hoa hồng.'
      maxWidth="max-w-3xl"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>Huỷ</Button>
          <Button disabled={busy || !preview} onClick={save}>Lưu và tính lại</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="File Excel" uiSize="sm" className="min-w-0 grow">
            <Input uiSize="sm" type="file" accept=".xlsx" disabled={busy} onChange={(e) => void readFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Mức 1 LĐ chính thức (CT)" uiSize="sm" className="w-44">
            <Input uiSize="sm" inputMode="numeric" value={rateCt} onChange={(e) => setRateCt(e.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field label="Mức 1 LĐ thời vụ (TV)" uiSize="sm" className="w-44">
            <Input uiSize="sm" inputMode="numeric" value={rateTv} onChange={(e) => setRateTv(e.target.value.replace(/\D/g, ""))} />
          </Field>
        </div>

        {busy && !preview && <p className="text-sm text-slate-500">Đang đọc file…</p>}

        {preview && (
          <>
            <p className="text-sm text-slate-600">
              {preview.total_rows} lao động trong file · {preview.total_rows - preview.not_counted} người trên 6 công được tính
              {preview.unknown_type > 0 && <span className="text-amber-700"> · {preview.unknown_type} dòng loại hình không phải CT/TV (không tính)</span>}
            </p>
            {lost.length > 0 && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {lost.map((g) => g.name).join(", ")}: nhân viên được chọn chưa có phiếu trong bảng lương này (không chấm công, chưa có lương) — doanh số sẽ không vào lương. Chọn lại người, hoặc bật chấm công / đặt lương cho người đó rồi bấm “Tính lại”.
              </p>
            )}
            {unmatched.length > 0 && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                Phần mềm chưa nhận ra {unmatched.length} tên sale — chọn nhân viên ở ô màu vàng. Lần sau tên đó sẽ tự nhận.
              </p>
            )}
            <div className="max-h-[50vh] overflow-auto rounded-xl border border-slate-200">
              <table className="w-full">
                <thead className="sticky top-0">
                  <tr>
                    <th className={thClass}>Sale trong file</th>
                    <th className={thClass}>Nhân viên</th>
                    <th className={`${thClass} text-right`}>CT</th>
                    <th className={`${thClass} text-right`}>TV</th>
                    <th className={`${thClass} text-right`}>Doanh số</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => {
                    const value = picked[g.name] ?? "";
                    return (
                      <tr key={g.name}>
                        <td className={`${tdClass} font-medium text-slate-900`} title={`${g.rows} lao động trong file`}>{g.name}</td>
                        <td className={tdClass}>
                          <Select uiSize="sm" className={!value ? "bg-amber-50" : ""} value={value} onChange={(e) => setPicked({ ...picked, [g.name]: e.target.value })}>
                            <option value="">— Chọn nhân viên —</option>
                            {preview.accounts.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
                          </Select>
                        </td>
                        <td className={`${tdClass} text-right tabular-nums`}>{g.ct}</td>
                        <td className={`${tdClass} text-right tabular-nums`}>{g.tv}</td>
                        <td className={`${tdClass} text-right font-medium tabular-nums`}>{value ? formatMoney(g.ct * ct + g.tv * tv) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td className={`${tdClass} font-semibold`} colSpan={4}>Tổng doanh số Sale</td>
                    <td className={`${tdClass} text-right font-semibold tabular-nums`}>{formatMoney(total)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
