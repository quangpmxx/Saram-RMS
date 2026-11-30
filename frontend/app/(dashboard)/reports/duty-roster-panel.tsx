"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { clientApi } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/lib/toast-context";

interface Option {
  value: string;
  label: string;
}

interface DutyRoster {
  week_start: string;
  cells: Record<string, string[]>;
  people: Option[];
  teams: Option[];
  can_edit: boolean;
  updated_at: string | null;
  updated_by_name: string | null;
}

const WEEKDAYS = [
  { day: 1, label: "Thứ 2" },
  { day: 2, label: "Thứ 3" },
  { day: 3, label: "Thứ 4" },
  { day: 4, label: "Thứ 5" },
  { day: 5, label: "Thứ 6" },
  { day: 6, label: "Thứ 7" },
];
const SHIFTS = [
  { key: "morning", label: "Sáng" },
  { key: "noon", label: "Trưa" },
  { key: "evening", label: "Tối" },
];
const SUNDAY_SHIFTS = [
  { key: "morning", label: "Sáng" },
  { key: "afternoon", label: "Chiều" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(dateOnly: string, days: number): string {
  return new Date(new Date(`${dateOnly}T00:00:00.000Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

function shortDate(dateOnly: string): string {
  const [, m, d] = dateOnly.split("-");
  return `${Number(d)}/${Number(m)}`;
}

/**
 * Lịch trực (2026-11-30, yêu cầu user — theo mẫu bảng tuần user đang dùng):
 * Thứ 2–7 ca Sáng/Trưa/Tối, Chủ nhật Sáng/Chiều. Mỗi ô chọn nhiều người (hiện
 * biệt danh) hoặc cả nhóm. Sửa: quyền duty.edit (Admin, Quản lý, Leader).
 */
export function DutyRosterPanel() {
  const toast = useToast();
  const [weekStart, setWeekStart] = useState<string | null>(null);
  const [data, setData] = useState<DutyRoster | null>(null);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    async (week: string | null) => {
      setLoading(true);
      try {
        const res = await clientApi<DutyRoster>(`/duty-roster${week ? `?week_start=${week}` : ""}`);
        setData(res);
        setWeekStart(res.week_start);
        setEditing(false);
      } catch {
        toast.error("Không tải được lịch trực, vui lòng thử lại.");
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  // Lần đầu mở tab: tải tuần hiện tại.
  useEffect(() => {
    let cancelled = false;
    clientApi<DutyRoster>("/duty-roster")
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setWeekStart(res.week_start);
      })
      .catch(() => !cancelled && toast.error("Không tải được lịch trực, vui lòng thử lại."));
    return () => {
      cancelled = true;
    };
  }, [toast]);

  const labelOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const o of [...(data?.teams ?? []), ...(data?.people ?? [])]) map.set(o.value, o.label);
    return map;
  }, [data]);

  const cells = editing ? draft : (data?.cells ?? {});

  function names(key: string): string {
    return (cells[key] ?? [])
      .map((v) => labelOf.get(v))
      .filter(Boolean)
      .join(" + ");
  }

  function addValue(key: string, value: string) {
    if (!value) return;
    setDraft((prev) => {
      const list = prev[key] ?? [];
      return list.includes(value) ? prev : { ...prev, [key]: [...list, value] };
    });
  }

  function removeValue(key: string, value: string) {
    setDraft((prev) => ({ ...prev, [key]: (prev[key] ?? []).filter((v) => v !== value) }));
  }

  async function handleSave() {
    if (!weekStart) return;
    setSaving(true);
    try {
      const res = await clientApi<DutyRoster>("/duty-roster", {
        method: "PUT",
        body: JSON.stringify({ week_start: weekStart, cells: draft }),
      });
      setData(res);
      setEditing(false);
      toast.success("Đã lưu lịch trực.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Không lưu được lịch trực.");
    } finally {
      setSaving(false);
    }
  }

  function cellContent(key: string) {
    if (!editing) {
      return names(key) || <span className="text-slate-300">—</span>;
    }
    const chosen = cells[key] ?? [];
    return (
      <div className="flex flex-wrap items-center justify-center gap-1">
        {chosen.map((v) => (
          <span
            key={v}
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-medium",
              v.startsWith("t:") ? "bg-violet-100 text-violet-700" : "bg-brand-100 text-brand-800",
            )}
          >
            {labelOf.get(v) ?? "?"}
            <button
              type="button"
              title="Bỏ"
              onClick={() => removeValue(key, v)}
              className="rounded-full p-0.5 hover:bg-black/10"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <select
          value=""
          onChange={(e) => addValue(key, e.target.value)}
          className="rounded border border-dashed border-slate-300 bg-white px-1 py-0.5 text-xs text-slate-500 outline-none focus:border-brand-500"
        >
          <option value="">+ Thêm</option>
          <optgroup label="Nhóm">
            {data?.teams
              .filter((o) => !chosen.includes(o.value))
              .map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
          </optgroup>
          <optgroup label="Nhân viên">
            {data?.people
              .filter((o) => !chosen.includes(o.value))
              .map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
          </optgroup>
        </select>
      </div>
    );
  }

  const isCurrentWeekLoaded = !!weekStart;

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={loading || editing || !isCurrentWeekLoaded}
          onClick={() => weekStart && void load(addDays(weekStart, -7))}
          title="Tuần trước"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </Button>
        <span className="min-w-28 text-center text-sm font-semibold text-slate-800">
          {weekStart ? `${shortDate(weekStart)} – ${shortDate(addDays(weekStart, 6))}` : "…"}
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={loading || editing || !isCurrentWeekLoaded}
          onClick={() => weekStart && void load(addDays(weekStart, 7))}
          title="Tuần sau"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
        <Button type="button" variant="outline" size="xs" disabled={loading || editing} onClick={() => void load(null)}>
          Tuần này
        </Button>

        <div className="ml-auto flex items-center gap-2">
          {data?.updated_at && !editing && (
            <span className="text-xs text-slate-400">
              Sửa lần cuối: {data.updated_by_name ?? "—"}, {new Date(data.updated_at).toLocaleString("vi-VN")}
            </span>
          )}
          {data?.can_edit && !editing && (
            <Button
              type="button"
              size="xs"
              disabled={loading}
              onClick={() => {
                setDraft(data.cells);
                setEditing(true);
              }}
            >
              Sửa lịch
            </Button>
          )}
          {editing && (
            <>
              <Button type="button" variant="outline" size="xs" disabled={saving} onClick={() => setEditing(false)}>
                Hủy
              </Button>
              <Button type="button" size="xs" disabled={saving} onClick={() => void handleSave()}>
                {saving ? "Đang lưu..." : "Lưu"}
              </Button>
            </>
          )}
        </div>
      </div>

      <div className={cn("overflow-x-auto", loading && "opacity-60")}>
        <table className="w-full min-w-[640px] border-collapse text-center text-sm">
          <thead>
            <tr className="bg-slate-100 text-slate-800">
              <th className="w-24 border border-slate-300 px-2 py-2" />
              {SHIFTS.map((s) => (
                <th key={s.key} className="border border-slate-300 px-2 py-2 font-semibold">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {WEEKDAYS.map((w, i) => (
              <tr key={w.day} className={i % 2 === 0 ? "bg-sky-50" : "bg-white"}>
                <th className="border border-slate-300 px-2 py-2 font-semibold text-slate-800">{w.label}</th>
                {SHIFTS.map((s) => (
                  <td key={s.key} className="border border-slate-300 px-2 py-2 text-slate-800">
                    {cellContent(`${w.day}_${s.key}`)}
                  </td>
                ))}
              </tr>
            ))}
            <tr className="bg-indigo-50">
              <th className="border border-slate-300 px-2 py-2 font-semibold text-slate-800">Chủ nhật</th>
              <td colSpan={3} className="border border-slate-300 px-2 py-2 text-slate-800">
                <div className="flex flex-col items-center gap-1.5">
                  {SUNDAY_SHIFTS.map((s) => (
                    <div key={s.key} className="flex flex-wrap items-center justify-center gap-1.5">
                      <span className="font-medium">{s.label}:</span>
                      {cellContent(`7_${s.key}`)}
                    </div>
                  ))}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
}
