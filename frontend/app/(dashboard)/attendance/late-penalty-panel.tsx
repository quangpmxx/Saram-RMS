"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlarmClock, Ban, Coins, Search, Settings2, ShieldCheck, UserX } from "lucide-react";
import { clientApi } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import type { Office } from "@/lib/types";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/lib/toast-context";

interface Settings {
  /** Phạt 1 lần đi muộn dưới 1 tiếng. */
  late_amount: number;
  absent_amount: number;
  updated_at: string | null;
}

interface Row {
  account_id: string;
  full_name: string;
  nickname: string | null;
  avatar_url: string | null;
  date: string;
  type: "late" | "absent";
  checked_in_at: string | null;
  late_minutes: number | null;
  /** Muộn từ 1 tiếng → nghỉ nửa buổi (½ công), không phạt tiền. */
  half_day: boolean;
  amount: number;
  waived: boolean;
  reason: string | null;
}

interface EmployeeSummary {
  account_id: string;
  full_name: string;
  nickname: string | null;
  avatar_url: string | null;
  late_count: number;
  late_minutes_total: number;
  half_day_count: number;
  absent_count: number;
  waived_count: number;
  total_amount: number;
}

interface ListResponse {
  rows: Row[];
  employees: EmployeeSummary[];
  totals: {
    amount: number;
    late_count: number;
    half_day_count: number;
    absent_count: number;
    waived_count: number;
    people: number;
  };
  settings: Settings;
  absent_checked_until: string | null;
}

const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

function money(n: number): string {
  return `${n.toLocaleString("vi-VN")}đ`;
}

function dayLabel(dateOnly: string): { date: string; weekday: string } {
  const [, m, d] = dateOnly.split("-");
  const wd = new Date(`${dateOnly}T00:00:00.000Z`).getUTCDay();
  return { date: `${d}/${m}`, weekday: WEEKDAY[wd] };
}

function timeVn(iso: string): string {
  return new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
}

function displayName(r: { full_name: string; nickname: string | null }): string {
  return r.nickname?.trim() ? `${r.nickname} · ${r.full_name}` : r.full_name;
}

/**
 * Trang con "Phạt đi muộn" (2026-11-30, yêu cầu user) — chỉ quyền late_penalty.manage
 * (mặc định Admin, Quản lý). Lượt phạt tự tính ở backend từ Check in GPS:
 * đi muộn (theo mức phút) + ngày làm việc không check in. Người quản lý nhập
 * Lý do và bật Miễn phạt cho từng lượt.
 */
export function LatePenaltyPanel({ office }: { office?: Office }) {
  const toast = useToast();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<"all" | "late" | "absent">("all");
  const [hideWaived, setHideWaived] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [accountFilter, setAccountFilter] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const fetchData = useCallback(
    () =>
      clientApi<ListResponse>(
        `/late-penalty?year=${year}&month=${month}${office ? `&office=${office}` : ""}`,
      ),
    [year, month, office],
  );

  useEffect(() => {
    let cancelled = false;
    fetchData()
      .then((res) => !cancelled && setData(res))
      .catch(() => !cancelled && toast.error("Không tải được dữ liệu phạt, vui lòng thử lại."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [fetchData, toast]);

  async function reload() {
    setLoading(true);
    try {
      setData(await fetchData());
    } catch {
      toast.error("Không tải được dữ liệu phạt, vui lòng thử lại.");
    } finally {
      setLoading(false);
    }
  }

  async function saveNote(row: Row, patch: { reason?: string; waived?: boolean }) {
    const k = `${row.account_id}_${row.date}`;
    setSavingKey(k);
    try {
      await clientApi("/late-penalty/note", {
        method: "PUT",
        body: JSON.stringify({ account_id: row.account_id, date: row.date, ...patch }),
      });
      await reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không lưu được.");
    } finally {
      setSavingKey(null);
    }
  }

  const rows = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return (data?.rows ?? []).filter(
      (r) =>
        (typeFilter === "all" || r.type === typeFilter) &&
        (!hideWaived || !r.waived) &&
        (!accountFilter || r.account_id === accountFilter) &&
        (!kw || displayName(r).toLowerCase().includes(kw)),
    );
  }, [data, typeFilter, hideWaived, accountFilter, keyword]);

  const notConfigured = data && data.settings.late_amount === 0 && data.settings.absent_amount === 0;
  const yearOptions = [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1];
  const filteredEmployee = data?.employees.find((e) => e.account_id === accountFilter);

  return (
    <div className="space-y-4">
      {/* Thanh công cụ */}
      <Card className="p-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <Field label="Tháng" uiSize="xs" className="w-24">
            <Select uiSize="xs" value={month} onChange={(e) => { setLoading(true); setMonth(Number(e.target.value)); }}>
              {MONTHS.map((m) => (
                <option key={m} value={m}>
                  Tháng {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Năm" uiSize="xs" className="w-20">
            <Select uiSize="xs" value={year} onChange={(e) => { setLoading(true); setYear(Number(e.target.value)); }}>
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(
              [
                ["all", "Tất cả"],
                ["late", "Đi muộn"],
                ["absent", "Không check in"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setTypeFilter(value)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  typeFilter === value ? "bg-white text-brand-700 shadow-sm" : "text-slate-500 hover:text-slate-700",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              uiSize="xs"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Tìm nhân viên"
              className="w-40 pl-7"
            />
          </div>
          <label className="flex items-center gap-1.5 pb-1 text-xs text-slate-600">
            <input type="checkbox" checked={hideWaived} onChange={(e) => setHideWaived(e.target.checked)} />
            Ẩn lượt đã miễn
          </label>
          <div className="ml-auto">
            <Button type="button" size="xs" onClick={() => setShowSettings(true)}>
              <Settings2 className="h-3.5 w-3.5" strokeWidth={2} />
              Mức phạt
            </Button>
          </div>
        </div>
      </Card>

      {notConfigured && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          <span>Chưa đặt mức phạt — tiền phạt đang là 0đ.</span>
          <Button type="button" size="xs" variant="outline" onClick={() => setShowSettings(true)}>
            Đặt mức phạt
          </Button>
        </div>
      )}

      {/* Thẻ tổng */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          icon={<Coins className="h-4 w-4" />}
          tone="rose"
          label="Tổng tiền phạt"
          value={money(data?.totals.amount ?? 0)}
          sub={`${data?.totals.people ?? 0} người phải nộp`}
        />
        <StatCard
          icon={<AlarmClock className="h-4 w-4" />}
          tone="amber"
          label="Lượt đi muộn"
          value={String(data?.totals.late_count ?? 0)}
          sub={`${data?.totals.half_day_count ?? 0} lượt từ 1 tiếng (nghỉ nửa buổi)`}
        />
        <StatCard
          icon={<UserX className="h-4 w-4" />}
          tone="slate"
          label="Ngày không check in"
          value={String(data?.totals.absent_count ?? 0)}
          sub={
            data?.absent_checked_until
              ? `Đã xét đến hết ${dayLabel(data.absent_checked_until).date}`
              : "Tháng chưa tới"
          }
        />
        <StatCard
          icon={<ShieldCheck className="h-4 w-4" />}
          tone="emerald"
          label="Lượt được miễn"
          value={String(data?.totals.waived_count ?? 0)}
          sub="Không tính tiền"
        />
      </div>

      <div className={cn("grid gap-4 xl:grid-cols-[1fr_320px]", loading && "opacity-60 transition-opacity")}>
        {/* Bảng chi tiết */}
        <Card className="overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-800">
              Chi tiết các ngày
              {filteredEmployee && (
                <span className="ml-2 font-normal text-slate-500">— {displayName(filteredEmployee)}</span>
              )}
            </h3>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              {accountFilter && (
                <button type="button" className="text-brand-600 hover:underline" onClick={() => setAccountFilter(null)}>
                  Xem tất cả
                </button>
              )}
              <span>{rows.length} lượt</span>
            </div>
          </div>
          <div className="max-h-[calc(100vh-380px)] min-h-60 overflow-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Ngày</th>
                  <th className="px-3 py-2.5 text-left font-medium">Nhân viên</th>
                  <th className="px-3 py-2.5 text-left font-medium">Loại</th>
                  <th className="px-3 py-2.5 text-center font-medium">Giờ check in</th>
                  <th className="px-3 py-2.5 text-center font-medium">Muộn</th>
                  <th className="px-3 py-2.5 text-right font-medium">Tiền phạt</th>
                  <th className="px-3 py-2.5 text-left font-medium">Lý do</th>
                  <th className="px-4 py-2.5 text-center font-medium">Miễn phạt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => {
                  const k = `${r.account_id}_${r.date}`;
                  const dl = dayLabel(r.date);
                  return (
                    <tr key={k} className={cn("transition-colors hover:bg-sky-50/60", r.waived && "bg-slate-50/70")}>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className="font-medium text-slate-800">{dl.date}</span>
                        <span className="ml-1.5 text-xs text-slate-400">{dl.weekday}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => setAccountFilter(r.account_id)}
                          className="flex items-center gap-2 text-left hover:text-brand-700"
                          title="Chỉ xem người này"
                        >
                          <Avatar fullName={r.full_name} avatarUrl={r.avatar_url} className="h-7 w-7 text-[10px]" />
                          <span className="leading-tight">
                            <span className="block font-medium text-slate-800">{r.nickname?.trim() || r.full_name}</span>
                            {r.nickname?.trim() && <span className="block text-[11px] text-slate-400">{r.full_name}</span>}
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        {r.type === "late" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">
                            <AlarmClock className="h-3 w-3" /> Đi muộn
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-700">
                            <Ban className="h-3 w-3" /> Không check in
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-center text-slate-600">
                        {r.checked_in_at ? timeVn(r.checked_in_at) : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {r.late_minutes ? (
                          <span className="font-semibold text-amber-700">{r.late_minutes} phút</span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {r.half_day ? (
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2 py-0.5 text-xs font-semibold",
                              r.waived ? "bg-slate-100 text-slate-400 line-through" : "bg-indigo-100 text-indigo-700",
                            )}
                            title="Muộn từ 1 tiếng: chấm ½ công ở bảng chấm công, không phạt tiền"
                          >
                            Nghỉ nửa buổi
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "font-semibold",
                              r.waived ? "text-slate-400 line-through" : r.amount > 0 ? "text-rose-600" : "text-slate-400",
                            )}
                          >
                            {money(r.amount)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <ReasonInput
                          key={`${k}_${r.reason ?? ""}`}
                          initial={r.reason ?? ""}
                          disabled={savingKey === k}
                          onSave={(reason) => void saveNote(r, { reason })}
                        />
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <Switch
                          checked={r.waived}
                          disabled={savingKey === k}
                          onChange={(waived) => void saveNote(r, { waived })}
                        />
                      </td>
                    </tr>
                  );
                })}
                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-14 text-center text-sm text-slate-400">
                      Không có lượt phạt nào trong phạm vi đang lọc 🎉
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Tổng theo nhân viên */}
        <Card className="overflow-hidden p-0">
          <div className="border-b border-slate-100 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-800">Tổng theo nhân viên</h3>
            <p className="text-xs text-slate-400">Bấm tên để xem chi tiết người đó</p>
          </div>
          <div className="max-h-[calc(100vh-380px)] min-h-60 divide-y divide-slate-100 overflow-auto">
            {(data?.employees ?? []).map((e) => (
              <button
                key={e.account_id}
                type="button"
                onClick={() => setAccountFilter(accountFilter === e.account_id ? null : e.account_id)}
                className={cn(
                  "flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-sky-50/60",
                  accountFilter === e.account_id && "bg-brand-50",
                )}
              >
                <Avatar fullName={e.full_name} avatarUrl={e.avatar_url} className="h-8 w-8 text-[11px]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{e.nickname?.trim() || e.full_name}</p>
                  <p className="text-[11px] text-slate-500">
                    {e.late_count > 0 && (
                      <span className="text-amber-700">
                        {e.late_count} lần muộn ({e.late_minutes_total}p)
                        {e.half_day_count > 0 && `, ${e.half_day_count} lần nửa buổi`}
                      </span>
                    )}
                    {e.late_count > 0 && e.absent_count > 0 && " · "}
                    {e.absent_count > 0 && <span className="text-rose-700">{e.absent_count} ngày vắng</span>}
                    {e.waived_count > 0 && <span className="text-emerald-700"> · miễn {e.waived_count}</span>}
                  </p>
                </div>
                <span className={cn("text-sm font-semibold whitespace-nowrap", e.total_amount > 0 ? "text-rose-600" : "text-slate-400")}>
                  {money(e.total_amount)}
                </span>
              </button>
            ))}
            {!loading && (data?.employees.length ?? 0) === 0 && (
              <p className="py-14 text-center text-sm text-slate-400">Chưa có ai bị phạt</p>
            )}
          </div>
        </Card>
      </div>

      {showSettings && data && (
        <SettingsModal
          initial={data.settings}
          onClose={() => setShowSettings(false)}
          onSaved={() => {
            setShowSettings(false);
            void reload();
          }}
        />
      )}
    </div>
  );
}

function StatCard({
  icon,
  tone,
  label,
  value,
  sub,
}: {
  icon: React.ReactNode;
  tone: "rose" | "amber" | "slate" | "emerald";
  label: string;
  value: string;
  sub: string;
}) {
  const tones = {
    rose: "bg-rose-100 text-rose-600",
    amber: "bg-amber-100 text-amber-600",
    slate: "bg-slate-100 text-slate-600",
    emerald: "bg-emerald-100 text-emerald-600",
  };
  return (
    <Card className="flex items-center gap-3 p-4">
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tones[tone])}>{icon}</span>
      <div className="min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className="truncate text-xl font-bold text-slate-900">{value}</p>
        <p className="truncate text-[11px] text-slate-400">{sub}</p>
      </div>
    </Card>
  );
}

function Switch({ checked, disabled, onChange }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:opacity-50",
        checked ? "bg-emerald-500" : "bg-slate-300",
      )}
    >
      <span
        className={cn(
          "inline-block h-4 w-4 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-4.5" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

/** Ô lý do: gõ rồi Enter hoặc bấm ra ngoài để lưu. */
function ReasonInput({ initial, disabled, onSave }: { initial: string; disabled?: boolean; onSave: (v: string) => void }) {
  const [value, setValue] = useState(initial);
  function commit() {
    if (value.trim() !== initial.trim()) onSave(value);
  }
  return (
    <input
      value={value}
      disabled={disabled}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setValue(initial);
      }}
      placeholder="Thêm lý do…"
      maxLength={500}
      className="w-full min-w-40 rounded-md border border-transparent bg-transparent px-2 py-1 text-sm text-slate-700 outline-none placeholder:text-slate-300 hover:border-slate-200 focus:border-brand-400 focus:bg-white"
    />
  );
}

/** Popup "Mức phạt" (2026-11-30, luật 2 mốc): muộn dưới 1 tiếng = 1 số tiền/lần; từ 1 tiếng = nghỉ nửa buổi. */
function SettingsModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: Settings;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [lateAmount, setLateAmount] = useState(initial.late_amount ? String(initial.late_amount) : "");
  const [absent, setAbsent] = useState(initial.absent_amount ? String(initial.absent_amount) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setError(null);
    setSaving(true);
    try {
      await clientApi("/late-penalty/settings", {
        method: "PUT",
        body: JSON.stringify({ late_amount: Number(lateAmount || 0), absent_amount: Number(absent || 0) }),
      });
      toast.success("Đã lưu mức phạt.");
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không lưu được.");
    } finally {
      setSaving(false);
    }
  }

  const moneyInput = (value: string, onChange: (v: string) => void) => (
    <div className="relative w-36 shrink-0">
      <Input
        uiSize="sm"
        inputMode="numeric"
        value={value ? Number(value).toLocaleString("vi-VN") : ""}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        placeholder="0"
        className="pr-6 text-right"
      />
      <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-slate-400">đ</span>
    </div>
  );

  return (
    <Modal
      title="Mức phạt"
      maxWidth="max-w-lg"
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            Đóng
          </Button>
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? "Đang lưu..." : "Lưu"}
          </Button>
        </>
      }
    >
      <div className="overflow-hidden rounded-xl border border-slate-200 text-sm text-slate-700">
        <div className="flex items-center gap-3 px-4 py-3">
          <AlarmClock className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="flex-1">
            Đi muộn <b>dưới 1 tiếng</b>
            <span className="block text-xs text-slate-400">mỗi lần</span>
          </span>
          {moneyInput(lateAmount, setLateAmount)}
        </div>
        <div className="flex items-center gap-3 border-t border-slate-100 px-4 py-3">
          <AlarmClock className="h-4 w-4 shrink-0 text-indigo-600" />
          <span className="flex-1">
            Đi muộn <b>từ 1 tiếng trở lên</b>
          </span>
          <span className="inline-flex w-36 shrink-0 justify-center rounded-full bg-indigo-100 px-2 py-1 text-xs font-semibold text-indigo-700">
            Nghỉ nửa buổi (½ công)
          </span>
        </div>
        <div className="flex items-center gap-3 border-t border-slate-100 px-4 py-3">
          <Ban className="h-4 w-4 shrink-0 text-rose-600" />
          <span className="flex-1">
            <b>Không check in</b>
            <span className="block text-xs text-slate-400">mỗi ngày Thứ 2 – Thứ 7</span>
          </span>
          {moneyInput(absent, setAbsent)}
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error}
        </p>
      )}
    </Modal>
  );
}
