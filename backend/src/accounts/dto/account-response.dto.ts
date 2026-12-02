import { Account, Team } from '../../../generated/prisma/client';

/** Đối tượng "Account" dùng chung — Mục 0.1, docs/13-api-design.md. Không bao giờ chứa mật khẩu. */
export interface AccountResponseDto {
  id: string;
  full_name: string;
  /** Bổ sung 2026-07-26 (yêu cầu trực tiếp người dùng): biệt danh — hiển thị thay họ tên đầy đủ ở cột Sale/Đưa đón, null = chưa đặt. */
  nickname: string | null;
  username: string;
  role: string;
  /** Đang bị bắt đổi mật khẩu (dùng mật khẩu mặc định) — rà soát 2026-10-30. */
  must_change_password: boolean;
  /** Có chấm công (dòng trong bảng chấm công + cộng phép hằng tháng) — 2026-11-07. */
  attendance_tracked: boolean;
  /** Ngày nghỉ việc "YYYY-MM-DD" (2026-12-02); null = đang làm. */
  resigned_on: string | null;
  /** Số câu hỏi Trợ lý AI mỗi ngày; null = không giới hạn. */
  ai_daily_limit: number | null;
  /** Văn phòng: hanoi | bac_ninh | bac_giang (2026-11-12). */
  office: string;
  team_id: string | null;
  team_name: string | null;
  /** Lịch tuyển dụng: nhóm được chọn riêng để xem lịch tuyển (null = theo nhóm của tài khoản). */
  recruitment_team_id: string | null;
  status: string;
  /** Dự án phụ — nâng cấp toàn diện: đường dẫn tương đối ảnh đại diện tự upload (vd "/uploads/avatars/xxx.jpg"), null nếu chưa có. */
  avatar_url: string | null;
  /** Dự án phụ — nâng cấp toàn diện (2026-07-15, module Check in GPS): chức vụ tùy chỉnh (Account.position) — null = chưa đặt, dùng nhãn vai trò mặc định (ACCOUNT_ROLE_LABEL) khi hiển thị. */
  position: string | null;
  /**
   * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
   * docs/09-13, yêu cầu trực tiếp người dùng): 5 field hồ sơ nhân sự — CHỈ
   * Admin sửa được (PUT /account/:id), Nhân viên/Leader chỉ xem (GET /me
   * dùng chung DTO này, không giới hạn vai trò). "YYYY-MM-DD" cho 2 field
   * ngày.
   */
  date_of_birth: string | null;
  hire_date: string | null;
  personal_phone: string | null;
  personal_email: string | null;
  remaining_leave_days: number | null;
  /** Bổ sung 2026-07-15 (yêu cầu trực tiếp người dùng): CCCD + STK — cùng quy tắc CHỈ Admin sửa/Nhân viên chỉ xem như 4 field phía trên. */
  citizen_id: string | null;
  bank_account_number: string | null;
  /** Giao diện Sáng/Tối riêng của tài khoản (PUT /me/theme). */
  ui_theme: 'light' | 'dark';
  created_at: string;
  updated_at: string;
}

type AccountWithTeam = Account & { team?: Pick<Team, 'id' | 'name'> | null };

export function toAccountResponse(
  account: AccountWithTeam,
): AccountResponseDto {
  return {
    id: account.id,
    full_name: account.fullName,
    nickname: account.nickname,
    username: account.username,
    role: account.role,
    must_change_password: account.mustChangePassword,
    attendance_tracked: account.attendanceTracked,
    resigned_on: account.resignedOn
      ? account.resignedOn.toISOString().slice(0, 10)
      : null,
    ai_daily_limit: account.aiDailyLimit ?? null,
    office: account.office,
    team_id: account.teamId,
    team_name: account.team?.name ?? null,
    recruitment_team_id: account.recruitmentTeamId,
    status: account.status,
    avatar_url: account.avatarUrl,
    position: account.position,
    date_of_birth: account.dateOfBirth
      ? account.dateOfBirth.toISOString().slice(0, 10)
      : null,
    hire_date: account.hireDate
      ? account.hireDate.toISOString().slice(0, 10)
      : null,
    personal_phone: account.personalPhone,
    personal_email: account.personalEmail,
    remaining_leave_days: account.remainingLeaveDays,
    citizen_id: account.citizenId,
    bank_account_number: account.bankAccountNumber,
    ui_theme: account.uiTheme === 'dark' ? 'dark' : 'light',
    created_at: account.createdAt.toISOString(),
    updated_at: account.updatedAt.toISOString(),
  };
}
