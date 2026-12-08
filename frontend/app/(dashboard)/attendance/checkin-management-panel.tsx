"use client";

import { useCan } from "@/lib/capability-context";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Circle, Loader2, MapPin, ShieldCheck, RotateCcw, Smartphone } from "lucide-react";
import { DeviceListModal } from "./device-list-modal";
import { ApiError, clientApi } from "@/lib/api-client";
import type {
  AccountRole,
  CheckinListResult,
  CheckinRecordStatus,
  CheckinStatusFilter,
  Office,
  Team,
  TeamMember,
} from "@/lib/types";
import { ACCOUNT_ROLE_LABEL } from "@/lib/types";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { SortableTh, sortRows, type SortState } from "@/components/ui/sortable-th";
import { useToast } from "@/lib/toast-context";

/** Admin và Quản lý không phải Check in; mọi vị trí khác đều phải (yêu cầu người dùng 2026-11-12). */
const NO_CHECKIN_ROLES = ["admin", "manager"];

function todayDateOnly(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** "dup_device": lọc ngay trên máy — nhân viên check in cùng thiết bị với người khác (2026-12-08). */
type StatusFilterValue = CheckinStatusFilter | "dup_device";

const STATUS_FILTER_OPTIONS: Array<{ value: StatusFilterValue; label: string }> = [
  { value: "all", label: "Tất cả" },
  { value: "checked_in", label: "Đã Check in" },
  { value: "not_checked_in", label: "Chưa Check in" },
  { value: "valid", label: "Hợp lệ" },
  { value: "outside_company", label: "Ngoài công ty" },
  { value: "needs_verification", label: "Cần xác minh" },
  { value: "dup_device", label: "Trùng thiết bị" },
];

const STATUS_BADGE: Record<CheckinRecordStatus, { label: string; bg: string; text: string }> = {
  valid: { label: "Hợp lệ", bg: "bg-emerald-100", text: "text-emerald-700" },
  outside_company: { label: "Ngoài công ty", bg: "bg-amber-100", text: "text-amber-700" },
  needs_verification: { label: "Cần xác minh", bg: "bg-orange-100", text: "text-orange-700" },
};

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

interface ResetTarget {
  recordId: string;
  fullName: string;
}

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
 * docs/09-13, yêu cầu trực tiếp người dùng): "Check in GPS" — PHASE 3+4,
 * Mục 11: "trang quản lý Check in" — bộ lọc Ngày/Nhóm/Nhân viên/Trạng thái
 * + bảng nhân viên biết ai đã/chưa Check in + (Phase 4) nút Reset CHỈ hiện
 * với Admin. KHÔNG phân trang (yêu cầu trực tiếp người dùng, 2026-07-15:
 * "bỏ luôn cái trang và lựa chọn số dòng này đi, hiện 1 trang thôi vì dù
 * sao cũng chỉ có vài chục nhân viên" — đã thử kiểu trang Đưa đón rồi bỏ
 * lại theo đúng phản hồi này) — hiển thị TOÀN BỘ nhân viên trong phạm vi,
 * chỉ cuộn nội bộ nếu tràn khung nhìn (khối cuộn ghim tiêu đề đo bằng
 * ResizeObserver, kỹ thuật đã chứng minh hoạt động ở shuttle-client.tsx).
 */
export function CheckinManagementPanel({
  canFilterByTeam,
  teams,
  accountOptions,
  office,
}: {
  canFilterByTeam: boolean;
  teams: Team[];
  accountOptions: TeamMember[];
  currentUserRole: AccountRole;
  /** Tab văn phòng đang xem ở trang Chấm công (undefined = không lọc theo văn phòng). */
  office?: Office;
}) {
  const toast = useToast();
  /** Danh sách đã tải theo từng bộ lọc (ngày/văn phòng/nhóm...) — đổi tab văn phòng hiện ngay. */
  const listCacheRef = useRef(new Map<string, CheckinListResult>());
  const [date, setDate] = useState(todayDateOnly);
  const [teamId, setTeamId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>("all");
  const [timeSort, setTimeSort] = useState<SortState<"time">>({ key: "time", order: "desc" });
  const [data, setData] = useState<CheckinListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [showDevices, setShowDevices] = useState(false);

  const [resetTarget, setResetTarget] = useState<ResetTarget | null>(null);
  const [resetReason, setResetReason] = useState("");
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  /**
   * Yêu cầu trực tiếp người dùng (2026-07-16): cột "Ghi chú" cuối bảng — sửa
   * ngay tại ô (giống Google Sheet, y hệt cách các bảng khác trong hệ thống
   * đã làm — vd Danh sách đưa đón), lưu ngay khi rời ô, không cần Modal
   * riêng như Reset (chỉ 1 field text đơn giản, không bắt buộc nhập).
   * `noteDrafts` khóa theo id bản ghi Check in (KHÔNG phải account_id) — 1
   * nhân viên có thể có NHIỀU bản ghi (Reset xong Check in lại), ghi chú
   * luôn gắn với đúng 1 bản ghi cụ thể.
   */
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingNoteId, setSavingNoteId] = useState<string | null>(null);

  // Yêu cầu trực tiếp người dùng (2026-07-16): Admin chuyển thủ công 1 bản
  // ghi "Ngoài công ty"/"Cần xác minh" sang "Hợp lệ" — vd GPS kém chính xác
  // nhưng Admin xác nhận nhân viên có mặt thật. Bấm 1 lần là chuyển, không
  // hỏi lại (yêu cầu người dùng 2026-10-28: bỏ mọi hộp xác nhận thao tác).
  const [approvingId, setApprovingId] = useState<string | null>(null);

  // Reset / duyệt / ghi chú Check in: Admin và Quản lý (rà soát phân quyền 2026-10-30).
  const isAdmin = useCan()("checkin.manage");
  const filteredAccountOptions = accountOptions.filter((a) => !NO_CHECKIN_ROLES.includes(a.role));

  // Đo chiều cao thật của header hệ thống + thanh bộ lọc bằng ResizeObserver
  // (kỹ thuật đã chứng minh hoạt động ở shuttle-client.tsx) để khối cuộn
  // bảng có chiều cao TÍNH TRỰC TIẾP bằng số, hiển thị tối đa số dòng có
  // thể mà không tràn màn hình.
  const filterBarRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(48);
  const [filterHeight, setFilterHeight] = useState(50);

  useEffect(() => {
    const headerEl = document.querySelector("header");
    const filterEl = filterBarRef.current;
    if (!headerEl || !filterEl) return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const height = entry.target.getBoundingClientRect().height;
        if (entry.target === headerEl) setHeaderHeight(height);
        else if (entry.target === filterEl) setFilterHeight(height);
      }
    });
    observer.observe(headerEl);
    observer.observe(filterEl);
    return () => observer.disconnect();
  }, []);

  /** Tab "Chấm công thủ công/Check in GPS" (~36px) + margin/border tự viết trong module này — hằng số nhỏ, ổn định. */
  const FIXED_SPACING = 36 + 8 + 12 + 2 + (office ? 45 : 0);
  const tableBoxHeight = `calc(100vh - ${headerHeight + filterHeight + FIXED_SPACING}px)`;

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ date });
    if (office) params.set("office", office);
    if (teamId) params.set("team_id", teamId);
    if (accountId) params.set("account_id", accountId);
    if (statusFilter !== "all" && statusFilter !== "dup_device") params.set("status_filter", statusFilter);
    const key = params.toString();
    // Đã tải danh sách này rồi (vd đổi qua lại tab văn phòng): hiện ngay bản đã có,
    // rồi tải lại ngầm lấy số mới nhất — không hiện "đang tải" (2026-11-12).
    const cached = listCacheRef.current.get(key);
    queueMicrotask(() => {
      if (cancelled) return;
      if (cached) setData(cached);
      else setLoading(true);
      setError(null);
    });

    clientApi<CheckinListResult>(`/checkin/records?${key}`)
      .then((result) => {
        listCacheRef.current.set(key, result);
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Không tải được danh sách Check in");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [date, teamId, accountId, statusFilter, refreshKey, office]);

  async function handleConfirmReset() {
    if (!resetTarget) return;
    if (!resetReason.trim()) {
      setResetError("Vui lòng nhập lý do Reset");
      return;
    }
    setResetError(null);
    setResetSubmitting(true);
    try {
      await clientApi(`/checkin/${resetTarget.recordId}/reset`, {
        method: "POST",
        body: JSON.stringify({ reason: resetReason.trim() }),
      });
      toast.success(`Đã Reset Check in của ${resetTarget.fullName}`);
      setResetTarget(null);
      setResetReason("");
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setResetError(err instanceof ApiError ? err.message : "Có lỗi xảy ra, vui lòng thử lại");
    } finally {
      setResetSubmitting(false);
    }
  }

  async function handleApprove(recordId: string, fullName: string) {
    setApprovingId(recordId);
    try {
      await clientApi(`/checkin/${recordId}/approve`, { method: "POST" });
      toast.success(`Đã xác nhận Check in của ${fullName} là Hợp lệ`);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Có lỗi xảy ra, vui lòng thử lại");
    } finally {
      setApprovingId(null);
    }
  }

  /** Ô "Ghi chú" hiển thị draft đang gõ dở nếu có, không thì hiện đúng ghi chú đã lưu trên server. */
  function noteValue(checkinId: string, serverNote: string | null): string {
    return noteDrafts[checkinId] ?? serverNote ?? "";
  }

  async function handleSaveNote(checkinId: string, serverNote: string | null) {
    const draft = noteDrafts[checkinId];
    if (draft === undefined || draft.trim() === (serverNote ?? "").trim()) return;
    setSavingNoteId(checkinId);
    try {
      await clientApi(`/checkin/${checkinId}/note`, {
        method: "PATCH",
        body: JSON.stringify({ note: draft.trim() }),
      });
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Có lỗi xảy ra, vui lòng thử lại");
    } finally {
      setSavingNoteId(null);
    }
  }

  // Bấm tiêu đề "Giờ Check in" (yêu cầu người dùng 2026-10-30); chưa check in luôn ở cuối.
  const allEmployees = sortRows(data?.employees ?? [], timeSort.order, (e) => e.checkin?.checked_in_at);

  // Nghi vấn check in hộ: trước đây so trùng IP (2026-07-15) nhưng mọi máy
  // chung wifi văn phòng có cùng IP công cộng → báo nhầm. Từ 2026-11-30 so
  // trùng MÃ THIẾT BỊ (trình duyệt tự tạo và nhớ) trong danh sách đang hiển thị.
  const namesByDevice = new Map<string, string[]>();
  for (const employee of allEmployees) {
    const deviceId = employee.checkin?.device_id;
    if (!deviceId) continue;
    namesByDevice.set(deviceId, [...(namesByDevice.get(deviceId) ?? []), employee.full_name]);
  }
  function sharedDeviceWith(employee: (typeof allEmployees)[number]): string[] {
    const deviceId = employee.checkin?.device_id;
    if (!deviceId) return [];
    return (namesByDevice.get(deviceId) ?? []).filter((n) => n !== employee.full_name);
  }
  const employees =
    statusFilter === "dup_device" ? allEmployees.filter((e) => sharedDeviceWith(e).length > 0) : allEmployees;

  return (
    <div className="space-y-4">
      <div ref={filterBarRef}>
        <Card className="p-2">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Ngày" uiSize="xs" className="w-36">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </Field>
            {canFilterByTeam && (
              <Field label="Nhóm" uiSize="xs" className="w-32">
                <Select uiSize="xs" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  <option value="">Tất cả nhóm</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Nhân viên" uiSize="xs" className="w-36">
              <Select uiSize="xs" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                <option value="">Tất cả nhân viên</option>
                {filteredAccountOptions.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.full_name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Trạng thái" uiSize="xs" className="w-36">
              <Select uiSize="xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilterValue)}>
                {STATUS_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="button" variant="outline" size="xs" className="ml-auto" onClick={() => setShowDevices(true)}>
              <Smartphone className="h-3.5 w-3.5" strokeWidth={2} />
              Thiết bị nhân viên
            </Button>
          </div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2} />
            Đang tải...
          </div>
        ) : error ? (
          <p role="alert" className="p-4 text-sm text-red-600">
            {error}
          </p>
        ) : (
          <div className="overflow-auto" style={{ height: tableBoxHeight }}>
            <table className="w-full text-left text-sm">
              {/* Ghim cố định thanh tiêu đề khi cuộn (yêu cầu trực tiếp
                  người dùng) — nền PHẢI đặc màu (bỏ /60) khi dùng sticky, vì
                  nền trong suốt sẽ lộ nội dung cuộn phía dưới đè lên chữ. */}
              <thead className="sticky top-0 z-10 bg-brand-50 text-xs font-semibold tracking-wide text-brand-900 uppercase shadow-sm">
                <tr>
                  <th className="px-4 py-3">Nhân viên</th>
                  <th className="px-4 py-3">Nhóm</th>
                  <th className="px-4 py-3">Chức vụ</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <SortableTh sortKey="time" sort={timeSort} onSort={setTimeSort} className="px-4 py-3">
                    Giờ Check in
                  </SortableTh>
                  <th className="px-4 py-3">Địa chỉ</th>
                  <th className="px-4 py-3">Khoảng cách</th>
                  <th className="min-w-28 whitespace-nowrap px-4 py-3">IP máy</th>
                  <th className="px-4 py-3">Thiết bị</th>
                  {isAdmin && <th className="px-4 py-3">Hành động</th>}
                  <th className="px-4 py-3">Ghi chú</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employees.map((employee) => (
                  <tr key={employee.account_id} className="transition-colors hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <Avatar fullName={employee.full_name} avatarUrl={employee.avatar_url} className="h-7 w-7 text-xs" />
                        <span className="font-medium text-slate-800">{employee.full_name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{employee.team_name ?? "—"}</td>
                    <td className="px-4 py-2.5 text-slate-600">{employee.position ?? ACCOUNT_ROLE_LABEL[employee.role]}</td>
                    <td className="px-4 py-2.5">
                      {employee.checkin ? (
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE[employee.checkin.status].bg} ${STATUS_BADGE[employee.checkin.status].text}`}
                        >
                          {employee.checkin.status === "valid" ? (
                            <CheckCircle2 className="h-3 w-3" strokeWidth={2} />
                          ) : (
                            <AlertTriangle className="h-3 w-3" strokeWidth={2} />
                          )}
                          {STATUS_BADGE[employee.checkin.status].label}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
                          <Circle className="h-3 w-3" strokeWidth={2} />
                          Chưa Check in
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {employee.checkin ? formatTime(employee.checkin.checked_in_at) : "—"}
                      {!!employee.checkin?.late_minutes && (
                        <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                          Muộn {employee.checkin.late_minutes} phút
                        </span>
                      )}
                    </td>
                    <td className="max-w-[220px] truncate px-4 py-2.5 text-slate-500" title={employee.checkin?.resolved_address ?? undefined}>
                      {employee.checkin?.resolved_address ?? "—"}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {employee.checkin ? (
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5" strokeWidth={2} />
                          {Math.round(employee.checkin.distance_from_company_meters)}m
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="min-w-28 whitespace-nowrap px-4 py-2.5">
                      {/* Cột "IP máy" (2026-12-01): bỏ hẳn IP mạng (máy chung wifi trùng IP) — hiện mã máy ngắn.
                          Mã máy ngắn (2026-12-01): tên thiết bị kiểu "iPhone · iOS" ai cũng giống nhau —
                          hiện 8 ký tự cuối mã thiết bị (hơn 4 tỉ khả năng) để phân biệt từng máy; cùng mã = cùng 1 máy.
                          Cảnh báo trùng thiết bị so sánh mã ĐẦY ĐỦ (UUID ngẫu nhiên), không so 8 ký tự này. */}
                      {employee.checkin?.device_id ? (
                        <span className="font-mono font-semibold text-slate-700" title="Mã riêng của máy này — 2 lượt cùng mã là cùng 1 máy">
                          {employee.checkin.device_id.replace(/-/g, "").slice(-8).toUpperCase().replace(/^(.{4})/, "$1-")}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {employee.checkin
                        ? [employee.checkin.device, employee.checkin.operating_system, employee.checkin.browser].filter(Boolean).join(" · ") || "—"
                        : "—"}
                      {sharedDeviceWith(employee).length > 0 && (
                        <span
                          className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-600"
                          title="Cùng 1 thiết bị check in cho nhiều người trong ngày — nghi vấn Check in hộ"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                          Trùng thiết bị với {sharedDeviceWith(employee).join(", ")}
                        </span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-2.5">
                        {employee.checkin && (
                          <div className="flex flex-wrap gap-1">
                            {(employee.checkin.status !== "valid" || !!employee.checkin.late_minutes) && (
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                disabled={approvingId === employee.checkin.id}
                                onClick={() => void handleApprove(employee.checkin!.id, employee.full_name)}
                              >
                                <ShieldCheck className="h-3 w-3" strokeWidth={2} />
                                Duyệt hợp lệ
                              </Button>
                            )}
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => {
                                setResetTarget({ recordId: employee.checkin!.id, fullName: employee.full_name });
                                setResetReason("");
                                setResetError(null);
                              }}
                            >
                              <RotateCcw className="h-3 w-3" strokeWidth={2} />
                              Reset
                            </Button>
                          </div>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-2.5">
                      {employee.checkin ? (
                        isAdmin ? (
                          <input
                            type="text"
                            value={noteValue(employee.checkin.id, employee.checkin.note)}
                            onChange={(e) => {
                              const checkinId = employee.checkin!.id;
                              const value = e.target.value;
                              setNoteDrafts((prev) => ({ ...prev, [checkinId]: value }));
                            }}
                            onBlur={() => void handleSaveNote(employee.checkin!.id, employee.checkin!.note)}
                            disabled={savingNoteId === employee.checkin.id}
                            placeholder="Ghi chú..."
                            className="w-full min-w-[140px] rounded border border-transparent bg-transparent px-1 py-0.5 text-xs text-slate-700 outline-none placeholder:text-slate-400 hover:border-slate-200 focus:border-brand-400 focus:bg-white focus:ring-1 focus:ring-brand-400"
                          />
                        ) : (
                          <span className="text-slate-600">{employee.checkin.note ?? "—"}</span>
                        )
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {employees.length === 0 && (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-slate-500">Không có nhân viên nào phù hợp bộ lọc</div>
            )}
          </div>
        )}
      </Card>

      {showDevices && <DeviceListModal office={office} onClose={() => setShowDevices(false)} />}

      {resetTarget && (
        <Modal
          title={`Reset Check in — ${resetTarget.fullName}`}
          description="Nhân viên sẽ được phép Check in lại trong ngày hôm đó. Bản ghi cũ vẫn được giữ lại làm lịch sử."
          footer={
            <>
              <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>
                Hủy
              </Button>
              <Button type="button" disabled={resetSubmitting} onClick={() => void handleConfirmReset()}>
                {resetSubmitting ? "Đang Reset..." : "Xác nhận Reset"}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <Field label="Lý do Reset (bắt buộc)">
              <Textarea value={resetReason} onChange={(e) => setResetReason(e.target.value)} rows={3} autoFocus />
            </Field>
            {resetError && (
              <p role="alert" className="text-sm text-red-600">
                {resetError}
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
