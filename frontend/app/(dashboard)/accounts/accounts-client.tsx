"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Pencil, Plus, Power, PowerOff, Trash2 } from "lucide-react";
import { ApiError, clientApi } from "@/lib/api-client";
import { roleAccentBadgeStyle } from "@/lib/role-accent";
import {
  ACCOUNT_ROLE_LABEL,
  OFFICES,
  OFFICE_LABEL,
  type Account,
  type AccountRole,
  type ModulePermissionLevel,
  type Office,
  type Team,
} from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { EmptyState } from "@/components/ui/empty-state";
import { Modal } from "@/components/ui/modal";
import { ViewOnlyBadge } from "@/components/ui/view-only-badge";
import { useSetPageTitle } from "@/lib/page-title-context";
import { useToast } from "@/lib/toast-context";
import { TeamsClient } from "../teams/teams-client";
import { cn } from "@/lib/cn";

const ROLES_REQUIRING_TEAM: AccountRole[] = ["leader", "sale", "sup_leader"];

type ModalState = { mode: "none" } | { mode: "create" } | { mode: "edit"; account: Account };

export function AccountsClient({
  currentUserId,
  isAdmin,
  permissionLevel,
  initialAccounts,
  teams,
}: {
  /** Tài khoản đang đăng nhập — không cho tự vô hiệu hóa/xóa chính mình (backend cũng chặn). */
  currentUserId: string;
  /** Chỉ Admin đổi được vai trò tài khoản (2026-11-07, backend cũng chặn). */
  isAdmin: boolean;
  permissionLevel: ModulePermissionLevel;
  initialAccounts: Account[];
  teams: Team[];
}) {
  useSetPageTitle("Quản lý tài khoản");
  // Dự án phụ — nâng cấp toàn diện (2026-07-24, "Phân quyền" phiên bản đơn
  // giản, Mục 2/6): "Chỉ xem" — khóa toàn bộ khối bảng/tab Quản lý nhóm
  // bằng pointer-events (rất nhiều nút/hành động rải rác, không disable
  // riêng lẻ từng cái). Backend (ModulePermissionGuard) là lớp chặn thật.
  const isReadOnly = permissionLevel === "view";
  const router = useRouter();
  const [accounts, setAccounts] = useState(initialAccounts);
  const [modal, setModal] = useState<ModalState>({ mode: "none" });
  const [pendingId, setPendingId] = useState<string | null>(null);
  const toast = useToast();

  /**
   * Tab "Quản lý nhóm" (2026-07-15, yêu cầu trực tiếp người dùng): "Gộp
   * quản lý nhóm vào trong quản lý tài khoản... sẽ có 2 phần: Quản lý tài
   * khoản và Quản lý nhóm" — gộp thẳng TeamsClient vào đây làm tab thứ 2,
   * bỏ "Quản lý nhóm" khỏi menu sidebar (xem layout.tsx). TeamsClient đã bỏ
   * useSetPageTitle riêng (chỉ AccountsClient set tiêu đề, tránh đè lẫn
   * nhau khi cả 2 cùng mount).
   */
  const [activeTab, setActiveTab] = useState<"accounts" | "teams">("accounts");
  const leaders = accounts.filter((a) => a.role === "leader");

  async function refresh() {
    const result = await clientApi<{ items: Account[] }>("/account?page=1&page_size=100");
    setAccounts(result.items);
    router.refresh();
  }

  async function handleDeactivate(account: Account) {
    setPendingId(account.id);
    try {
      await clientApi(`/account/${account.id}`, { method: "DELETE" });
      await refresh();
      toast.success(`Đã vô hiệu hóa tài khoản "${account.username}"`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Có lỗi xảy ra");
    } finally {
      setPendingId(null);
    }
  }

  async function handleReactivate(account: Account) {
    setPendingId(account.id);
    try {
      await clientApi(`/account/${account.id}`, {
        method: "PUT",
        body: JSON.stringify({ status: "active" }),
      });
      await refresh();
      toast.success(`Đã kích hoạt lại tài khoản "${account.username}"`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Có lỗi xảy ra");
    } finally {
      setPendingId(null);
    }
  }

  /**
   * Yêu cầu trực tiếp người dùng (2026-07-15): xóa vĩnh viễn tài khoản —
   * KHÁC handleDeactivate() ở trên (chỉ khóa tài khoản). Backend chỉ cho
   * xóa khi tài khoản CHƯA có dữ liệu liên quan (chấm công, báo cáo,...),
   * ngược lại trả lỗi gợi ý dùng "Vô hiệu hóa" — hiển thị nguyên message đó.
   */
  async function handleDeletePermanently(account: Account) {
    // Giữ hỏi lại: xóa không hoàn tác được (người dùng xác nhận giữ, 2026-10-28).
    if (
      !window.confirm(
        `Xóa VĨNH VIỄN tài khoản "${account.username}"? Hành động này không thể hoàn tác và chỉ thực hiện được khi tài khoản chưa có dữ liệu liên quan trong hệ thống.`,
      )
    ) {
      return;
    }
    setPendingId(account.id);
    try {
      await clientApi(`/account/${account.id}/permanent`, { method: "DELETE" });
      await refresh();
      toast.success(`Đã xóa vĩnh viễn tài khoản "${account.username}"`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Có lỗi xảy ra");
    } finally {
      setPendingId(null);
    }
  }

  /**
   * Admin xoá tài khoản ĐÃ VÔ HIỆU HOÁ (yêu cầu người dùng 2026-11-09) — ẩn
   * hẳn tài khoản nhưng giữ lịch sử; data đang nhận về "Chờ phân chia", data
   * Kho chăm sóc trả về Kho. Backend chỉ cho Admin.
   */
  async function handleRemoveInactive(account: Account) {
    if (
      !window.confirm(
        `Xóa tài khoản "${account.username}" (${account.full_name})?\n\n- Tài khoản biến mất khỏi danh sách, không kích hoạt lại được.\n- Data người này đang nhận sẽ về "Chờ phân chia"; data Kho chăm sóc trả về Kho.\n- Lịch sử cũ (ghi chú, nhật ký, đưa đón, doanh số) vẫn giữ nguyên.`,
      )
    ) {
      return;
    }
    setPendingId(account.id);
    try {
      const result = await clientApi<{ released_leads: number; released_care: number }>(
        `/account/${account.id}/remove`,
        { method: "DELETE" },
      );
      await refresh();
      toast.success(
        `Đã xóa tài khoản "${account.username}" — ${result.released_leads} data về Chờ phân chia, ${result.released_care} data về Kho chăm sóc`,
      );
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Có lỗi xảy ra");
    } finally {
      setPendingId(null);
    }
  }

  async function handleResetPassword(account: Account) {
    setPendingId(account.id);
    try {
      await clientApi(`/account/${account.id}/reset-password`, { method: "POST" });
      toast.success(`Đã đặt lại mật khẩu mặc định cho "${account.username}"`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Có lỗi xảy ra");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      {isReadOnly && (
        <div className="mb-3">
          <ViewOnlyBadge />
        </div>
      )}
      <div className="mb-4 flex gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("accounts")}
          className={cn(
            "rounded-md px-2 py-1 text-xs font-medium transition-colors",
            activeTab === "accounts" ? "bg-brand-600 text-white" : "bg-white text-slate-600 hover:bg-slate-100",
          )}
        >
          Quản lý tài khoản
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("teams")}
          className={cn(
            "rounded-md px-2 py-1 text-xs font-medium transition-colors",
            activeTab === "teams" ? "bg-brand-600 text-white" : "bg-white text-slate-600 hover:bg-slate-100",
          )}
        >
          Quản lý nhóm
        </button>
      </div>

      {activeTab === "teams" && (
        <div className={cn(isReadOnly && "pointer-events-none opacity-60")}>
          <TeamsClient initialTeams={teams} leaders={leaders} />
        </div>
      )}

      <div className={activeTab === "accounts" ? "" : "hidden"}>
      <div className="mb-2 flex justify-end">
        <Button type="button" size="xs" disabled={isReadOnly} onClick={() => setModal({ mode: "create" })}>
          <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
          Thêm tài khoản mới
        </Button>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          {/* UI Polish — cố định độ rộng cột theo yêu cầu người dùng, bỏ tính năng co giãn. */}
          <table className="w-full table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[180px]" />
              <col className="w-[150px]" />
              <col className="w-[120px]" />
              <col className="w-[140px]" />
              <col className="w-[140px]" />
              <col className="w-[320px]" />
            </colgroup>
            <thead className="bg-brand-50/60 text-xs font-semibold tracking-wide text-brand-900 uppercase">
              <tr>
                <th className="px-4 py-3">Họ tên</th>
                <th className="px-4 py-3">Tên đăng nhập</th>
                <th className="px-4 py-3">Vai trò</th>
                <th className="px-4 py-3">Nhóm</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3">Hành động</th>
              </tr>
            </thead>
            <tbody className={cn("divide-y divide-slate-100", isReadOnly && "pointer-events-none opacity-60")}>
              {accounts.map((account) => (
                <tr key={account.id} className="transition-colors hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-800">{account.full_name}</td>
                  <td className="px-4 py-3 text-slate-500">{account.username}</td>
                  <td className="px-4 py-3">
                    <Badge variant="info" style={roleAccentBadgeStyle(account.role)}>
                      {ACCOUNT_ROLE_LABEL[account.role]}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-slate-500">{account.team_name ?? "—"}</td>
                  <td className="px-4 py-3">
                    <Badge variant={account.status === "active" ? "success" : "neutral"}>
                      {account.status === "active" ? "Đang hoạt động" : "Đã vô hiệu hóa"}
                    </Badge>
                    {account.resigned_on && (
                      <Badge variant="danger" className="ml-1">
                        Nghỉ việc
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setModal({ mode: "edit", account })}>
                        <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
                        Sửa
                      </Button>
                      {account.id !== currentUserId && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pendingId === account.id}
                        onClick={() =>
                          void (account.status === "active" ? handleDeactivate(account) : handleReactivate(account))
                        }
                      >
                        {account.status === "active" ? (
                          <PowerOff className="h-3.5 w-3.5" strokeWidth={2} />
                        ) : (
                          <Power className="h-3.5 w-3.5" strokeWidth={2} />
                        )}
                        {account.status === "active" ? "Vô hiệu hóa" : "Kích hoạt lại"}
                      </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pendingId === account.id}
                        onClick={() => void handleResetPassword(account)}
                      >
                        <KeyRound className="h-3.5 w-3.5" strokeWidth={2} />
                        Reset mật khẩu
                      </Button>
                      {account.id !== currentUserId && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        disabled={pendingId === account.id}
                        // Admin + tài khoản đã vô hiệu hoá → xoá kiểu ẩn, trả data (2026-11-09); còn lại giữ xoá vĩnh viễn cũ.
                        title={
                          isAdmin && account.status === "inactive"
                            ? "Xóa tài khoản đã vô hiệu hóa (giữ lịch sử, trả data về Chờ phân chia)"
                            : undefined
                        }
                        onClick={() =>
                          void (isAdmin && account.status === "inactive"
                            ? handleRemoveInactive(account)
                            : handleDeletePermanently(account))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                        Xóa
                      </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {accounts.length === 0 && <EmptyState title="Chưa có tài khoản nào" />}
      </Card>
      </div>

      {modal.mode === "create" && (
        <AccountModal
          title="Thêm tài khoản mới"
          teams={teams}
          onClose={() => setModal({ mode: "none" })}
          onSubmit={async (payload) => {
            await clientApi("/account", { method: "POST", body: JSON.stringify(payload) });
            setModal({ mode: "none" });
            await refresh();
            toast.success("Đã tạo tài khoản mới");
          }}
        />
      )}

      {modal.mode === "edit" && (
        <AccountModal
          title={`Sửa tài khoản "${modal.account.username}"`}
          teams={teams}
          initialAccount={modal.account}
          canEditRole={isAdmin && modal.account.id !== currentUserId}
          onClose={() => setModal({ mode: "none" })}
          onSubmit={async (payload) => {
            await clientApi(`/account/${modal.account.id}`, {
              method: "PUT",
              body: JSON.stringify({
                full_name: payload.full_name,
                username: payload.username,
                ...(isAdmin && modal.account.id !== currentUserId ? { role: payload.role } : {}),
                team_id: payload.team_id ?? null,
                recruitment_team_id: payload.recruitment_team_id ?? null,
                date_of_birth: payload.date_of_birth ?? null,
                hire_date: payload.hire_date ?? null,
                personal_phone: payload.personal_phone ?? null,
                personal_email: payload.personal_email ?? null,
                remaining_leave_days: payload.remaining_leave_days ?? null,
                citizen_id: payload.citizen_id ?? null,
                bank_account_number: payload.bank_account_number ?? null,
                nickname: payload.nickname ?? null,
                attendance_tracked: payload.attendance_tracked,
                resigned_on: payload.resigned_on ?? null,
                ai_daily_limit: payload.ai_daily_limit ?? null,
                office: payload.office,
              }),
            });
            setModal({ mode: "none" });
            await refresh();
            toast.success("Đã cập nhật tài khoản");
          }}
        />
      )}

    </div>
  );
}

interface AccountFormPayload {
  full_name: string;
  username: string;
  role: AccountRole;
  team_id?: string;
  /**
   * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
   * docs/09-13, yêu cầu trực tiếp người dùng): 5 field hồ sơ nhân sự — CHỈ
   * hiện khi sửa tài khoản đã có (isEdit), không có ở form tạo mới. `null`
   * = xóa về trống (khác `undefined` = không đụng tới) — khớp cách
   * accounts.service.ts phân biệt 2 giá trị này.
   */
  date_of_birth?: string | null;
  hire_date?: string | null;
  personal_phone?: string | null;
  personal_email?: string | null;
  remaining_leave_days?: number | null;
  /** Bổ sung 2026-07-15 (yêu cầu trực tiếp người dùng): CCCD + STK — cùng quy tắc như 5 field phía trên. */
  citizen_id?: string | null;
  bank_account_number?: string | null;
  /** Bổ sung 2026-07-26 (yêu cầu trực tiếp người dùng): biệt danh — hiển thị thay họ tên đầy đủ ở cột Sale/Đưa đón, cùng quy tắc CHỈ Admin sửa. */
  nickname?: string | null;
  /** Ô "Chấm công" — chỉ khi sửa tài khoản. */
  attendance_tracked?: boolean;
  /** Ngày nghỉ việc (2026-12-02), null = đang làm — chỉ khi sửa tài khoản. */
  resigned_on?: string | null;
  /** Số câu hỏi Trợ lý AI mỗi ngày (null = không giới hạn) — chỉ khi sửa tài khoản. */
  ai_daily_limit?: number | null;
  /** Văn phòng — chỉ khi sửa tài khoản. */
  office?: Office;
  /** Lịch tuyển dụng: xem lịch tuyển của nhóm này (null = theo nhóm của tài khoản) — chỉ khi sửa tài khoản. */
  recruitment_team_id?: string | null;
}

function AccountModal({
  title,
  teams,
  initialAccount,
  canEditRole = false,
  onClose,
  onSubmit,
}: {
  title: string;
  teams: Team[];
  initialAccount?: Account;
  /** Sửa tài khoản: hiện ô đổi vai trò (chỉ Admin, không phải chính mình). */
  canEditRole?: boolean;
  onClose: () => void;
  onSubmit: (payload: AccountFormPayload) => Promise<void>;
}) {
  const isEdit = Boolean(initialAccount);
  const [fullName, setFullName] = useState(initialAccount?.full_name ?? "");
  const [username, setUsername] = useState(initialAccount?.username ?? "");
  const [role, setRole] = useState<AccountRole>(initialAccount?.role ?? "sale");
  const [teamId, setTeamId] = useState(initialAccount?.team_id ?? "");
  // 5 field hồ sơ nhân sự (yêu cầu trực tiếp người dùng, 2026-07-15) — chỉ
  // dùng khi sửa tài khoản đã có, xem AccountFormPayload.
  const [dateOfBirth, setDateOfBirth] = useState(initialAccount?.date_of_birth ?? "");
  const [hireDate, setHireDate] = useState(initialAccount?.hire_date ?? "");
  const [personalPhone, setPersonalPhone] = useState(initialAccount?.personal_phone ?? "");
  const [personalEmail, setPersonalEmail] = useState(initialAccount?.personal_email ?? "");
  const [remainingLeaveDays, setRemainingLeaveDays] = useState(
    initialAccount?.remaining_leave_days != null ? String(initialAccount.remaining_leave_days) : "",
  );
  const [citizenId, setCitizenId] = useState(initialAccount?.citizen_id ?? "");
  const [bankAccountNumber, setBankAccountNumber] = useState(initialAccount?.bank_account_number ?? "");
  const [nickname, setNickname] = useState(initialAccount?.nickname ?? "");
  const [attendanceTracked, setAttendanceTracked] = useState(initialAccount?.attendance_tracked ?? true);
  const [resignedOn, setResignedOn] = useState(initialAccount?.resigned_on ?? "");
  const [aiDailyLimit, setAiDailyLimit] = useState(
    initialAccount?.ai_daily_limit != null ? String(initialAccount.ai_daily_limit) : "",
  );
  const [office, setOffice] = useState<Office>(initialAccount?.office ?? "hanoi");
  const [recruitmentTeamId, setRecruitmentTeamId] = useState(initialAccount?.recruitment_team_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const requiresTeam = ROLES_REQUIRING_TEAM.includes(role);

  async function handleSubmit() {
    setError(null);

    const roleChanged = isEdit && role !== initialAccount?.role;
    if ((!isEdit || roleChanged) && requiresTeam && !teamId) {
      setError("Vai trò Leader/Sale/Sub Leader bắt buộc phải thuộc 1 nhóm");
      return;
    }

    let parsedLeaveDays: number | null = null;
    if (isEdit && remainingLeaveDays.trim()) {
      const parsed = Number(remainingLeaveDays);
      if (Number.isNaN(parsed) || parsed < 0) {
        setError("Số ngày phép còn lại phải là số không âm");
        return;
      }
      parsedLeaveDays = parsed;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        full_name: fullName,
        username,
        role,
        team_id: teamId || undefined,
        ...(isEdit && {
          date_of_birth: dateOfBirth.trim() || null,
          hire_date: hireDate.trim() || null,
          personal_phone: personalPhone.trim() || null,
          personal_email: personalEmail.trim() || null,
          remaining_leave_days: parsedLeaveDays,
          citizen_id: citizenId.trim() || null,
          bank_account_number: bankAccountNumber.trim() || null,
          nickname: nickname.trim() || null,
          attendance_tracked: attendanceTracked,
          resigned_on: resignedOn || null,
          ai_daily_limit: aiDailyLimit.trim() === "" ? null : Math.max(0, Math.floor(Number(aiDailyLimit))),
          office,
          recruitment_team_id: recruitmentTeamId || null,
        }),
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Có lỗi xảy ra");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Modal
      title={title}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Hủy
          </Button>
          <Button type="button" disabled={isSubmitting} onClick={() => void handleSubmit()}>
            {isSubmitting ? "Đang lưu..." : "Lưu"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Họ tên">
          <Input value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </Field>

        {isEdit && (
          <Field label="Biệt danh (không bắt buộc)">
            <Input
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              placeholder="Hiển thị thay họ tên ở cột Sale/Đưa đón nếu có"
            />
          </Field>
        )}

        <Field label="Tên đăng nhập">
          <Input value={username} onChange={(event) => setUsername(event.target.value)} />
        </Field>

        {(!isEdit || canEditRole) && (
          <Field label="Vai trò">
            <Select value={role} onChange={(event) => setRole(event.target.value as AccountRole)}>
              {Object.entries(ACCOUNT_ROLE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
            {isEdit && role !== initialAccount?.role && (
              <p className="mt-1 text-xs text-amber-600">
                Đổi vai trò: quyền mặc định theo vai trò mới (quyền chỉnh riêng ở trang Phân quyền vẫn giữ).
                {!requiresTeam && " Vai trò này không thuộc nhóm — tài khoản sẽ được gỡ khỏi nhóm."}
              </p>
            )}
          </Field>
        )}

        {(isEdit || requiresTeam) && (
          <Field label={`Nhóm ${requiresTeam && !isEdit ? "(bắt buộc)" : "(không bắt buộc)"}`}>
            <Select value={teamId} onChange={(event) => setTeamId(event.target.value)}>
              <option value="">— Không thuộc nhóm nào —</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {/* Lịch tuyển dụng (2026-11-11, yêu cầu người dùng): cho tài khoản xem lịch tuyển của 1 nhóm nhất định, vd Quản lý nhận lịch nhóm 2. */}
        {isEdit && (
          <Field label="Lịch tuyển dụng của nhóm">
            <Select value={recruitmentTeamId} onChange={(event) => setRecruitmentTeamId(event.target.value)}>
              <option value="">— Theo nhóm của tài khoản —</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {/* Ô "Chấm công" (2026-11-07): bỏ tick cho người không cần chấm công (vd sếp) —
            không có dòng trong bảng chấm công, không tự cộng phép hằng tháng. */}
        {isEdit && (
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <Checkbox
              className="mt-0.5"
              checked={attendanceTracked}
              onChange={(event) => setAttendanceTracked(event.target.checked)}
            />
            <span>
              Chấm công
              <span className="block text-xs text-slate-400">
                Bỏ tick: không hiện trong bảng chấm công, không tự cộng phép hằng tháng.
              </span>
            </span>
          </label>
        )}

        {/* Ô "Nghỉ việc" (2026-12-02): khác Vô hiệu hoá — vẫn hiện ở bảng chấm công kèm nhãn. */}
        {isEdit && (
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <Checkbox
              className="mt-0.5"
              checked={!!resignedOn}
              onChange={(event) =>
                setResignedOn(
                  event.target.checked ? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }) : "",
                )
              }
            />
            <span className="flex-1">
              Nghỉ việc
              {resignedOn && (
                <Input
                  type="date"
                  className="mt-1 !w-auto"
                  value={resignedOn}
                  onChange={(event) => setResignedOn(event.target.value)}
                />
              )}
              <span className="block text-xs text-slate-400">
                Vẫn hiện trong bảng chấm công (nhãn “Nghỉ việc”) đến hết tháng nghỉ, các tháng sau tự ẩn; không cộng
                phép nữa. Tài khoản bị vô hiệu hoá mà không tick ô này thì không hiện trong bảng chấm công.
              </span>
            </span>
          </label>
        )}

        {/* Giới hạn câu hỏi Trợ lý AI mỗi ngày (2026-11-25) — gói AI miễn phí dùng chung lượt cả công ty. */}
        {isEdit && (
          <Field label="Số câu hỏi AI mỗi ngày" hint="Để trống = không giới hạn. 0 = không cho hỏi. Hết lượt thì khung chat tự khoá đến hôm sau.">
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={10000}
              step={1}
              value={aiDailyLimit}
              onChange={(event) => setAiDailyLimit(event.target.value)}
              placeholder="Không giới hạn"
            />
          </Field>
        )}

        {/* Văn phòng (2026-11-12): quyết định nhân viên nằm ở bảng Chấm công / Check in GPS /
            Đơn nghỉ phép của văn phòng nào, và check in theo vị trí văn phòng nào. */}
        {isEdit && (
          <Field
            label="Văn phòng"
            hint="Nhân viên sẽ nằm ở bảng chấm công, check in và đơn nghỉ phép của văn phòng này."
          >
            <Select value={office} onChange={(event) => setOffice(event.target.value as Office)}>
              {OFFICES.map((value) => (
                <option key={value} value={value}>
                  {OFFICE_LABEL[value]}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {/* 5 field hồ sơ nhân sự (yêu cầu trực tiếp người dùng, 2026-07-15)
            — chỉ Admin sửa được, chỉ hiện khi sửa tài khoản đã có. Nhân
            viên/Leader chỉ xem 5 field này ở trang "Cài đặt tài khoản". */}
        {isEdit && (
          <>
            <Field label="Ngày sinh (không bắt buộc)">
              <Input type="date" value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} />
            </Field>
            <Field label="Ngày bắt đầu làm việc (không bắt buộc)">
              <Input type="date" value={hireDate} onChange={(event) => setHireDate(event.target.value)} />
            </Field>
            <Field label="Số điện thoại cá nhân (không bắt buộc)">
              <Input type="tel" value={personalPhone} onChange={(event) => setPersonalPhone(event.target.value)} />
            </Field>
            <Field label="Email cá nhân (không bắt buộc)">
              <Input type="email" value={personalEmail} onChange={(event) => setPersonalEmail(event.target.value)} />
            </Field>
            <Field label="Số ngày phép còn lại (không bắt buộc)">
              <Input
                type="number"
                min={0}
                step={0.5}
                value={remainingLeaveDays}
                onChange={(event) => setRemainingLeaveDays(event.target.value)}
              />
            </Field>
            <Field label="Số CCCD (không bắt buộc)">
              <Input value={citizenId} onChange={(event) => setCitizenId(event.target.value)} />
            </Field>
            <Field label="Số tài khoản ngân hàng (không bắt buộc)">
              <Input value={bankAccountNumber} onChange={(event) => setBankAccountNumber(event.target.value)} />
            </Field>
          </>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
