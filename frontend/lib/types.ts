// Kiểu dữ liệu khớp với "Đối tượng dữ liệu dùng chung" — Mục 0.1, docs/13-api-design.md.

// Yêu cầu trực tiếp người dùng (2026-07-16): thêm 3 vai trò mới — accounting
// (Kế toán), order_staff (NV QL Đơn hàng), shuttle_staff (NV Đưa đón). CHƯA
// gắn quyền truy cập trang/tính năng nào cho 3 vai trò này (không thêm vào
// bất kỳ mảng roles nào ở ALL_NAV_ITEMS layout.tsx, VIEW_ROLES backend...) —
// người dùng sẽ thống kê và thành lập bộ quyền cụ thể sau.
export type AccountRole =
  | "admin"
  | "manager"
  | "leader"
  | "mkt"
  | "sale"
  | "sup_leader"
  | "accounting"
  | "order_staff"
  | "shuttle_staff"
  | "media_staff"
  | "recruitment_staff";
export type AccountStatus = "active" | "inactive";

/**
 * Vai trò "làm việc như Sale" (2026-11-07): Sale + Sub Leader — nhận data, có
 * trong ô chọn Sale, tính hiệu suất, nộp báo cáo. Khớp backend common/utils/sale-roles.ts.
 */
export const SALE_ROLES: readonly AccountRole[] = ["sale", "sup_leader"];
export const isSaleRole = (role: AccountRole | string | null | undefined): boolean =>
  (SALE_ROLES as readonly string[]).includes(role ?? "");

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-24, yêu cầu trực tiếp người
 * dùng): "Phân quyền" phiên bản đơn giản — mức quyền theo module. Đặt ở
 * đây (không phải lib/module-permission.ts, file đó có "server-only") để
 * client component nào cũng import được để nhận prop `permissionLevel`.
 */
export type ModulePermissionLevel = "none" | "view" | "edit";

/** GET /module-permission/modules — danh sách module cho trang Admin "Phân quyền". */
export interface ModulePermissionSummary {
  code: string;
  label: string;
}

/** GET /module-permission/:accountId — quyền hiệu lực hiện tại của 1 tài khoản, theo từng module. */
export interface AccountModulePermissions {
  account_id: string;
  role: AccountRole;
  is_admin: boolean;
  permissions: Record<string, ModulePermissionLevel>;
  /** Phân quyền chi tiết (2026-11-07): quyền nhỏ chỉnh riêng — true cho phép, false không cho phép; không có = theo vai trò. */
  capability_overrides: Record<string, boolean>;
}

/** GET /module-permission/capabilities — 1 quyền nhỏ trong danh mục. `module` = mã trang, "other" = Khác. */
export interface CapabilitySummary {
  code: string;
  module: string;
  label: string;
  hint: string | null;
  default_roles: AccountRole[];
  /** Vai trò dùng được quyền (null = mọi vai trò) — ngoài danh sách thì ẩn ở trang Phân quyền. */
  applicable_roles: AccountRole[] | null;
  /** Quyền cần có kèm (tự bật kèm / tự tắt theo). */
  requires: string[];
  /** Mặc định có thêm cho vai trò `role` khi có quyền `cap`. */
  also_default_when: { role: AccountRole; cap: string } | null;
}

/**
 * Văn phòng (2026-11-12): mỗi nhân viên thuộc 1 văn phòng — quyết định họ nằm ở
 * bảng Chấm công / Check in GPS / Đơn nghỉ phép nào. Khớp backend common/constants/office.ts.
 */
export type Office = "hanoi" | "bac_ninh" | "bac_giang";
export const OFFICES: Office[] = ["hanoi", "bac_ninh", "bac_giang"];
export const OFFICE_LABEL: Record<Office, string> = {
  hanoi: "VP Hà Nội",
  bac_ninh: "VP Bắc Ninh",
  bac_giang: "VP Bắc Giang",
};

export const ACCOUNT_ROLE_LABEL: Record<AccountRole, string> = {
  admin: "Admin",
  manager: "Manager",
  leader: "Leader",
  mkt: "NV MKT",
  sale: "NV Sale",
  sup_leader: "Sub Leader",
  accounting: "Kế toán",
  order_staff: "NV QL Đơn hàng",
  shuttle_staff: "NV Đưa đón",
  media_staff: "NV Media",
  recruitment_staff: "NV Tuyển dụng",
};

/** Giao diện Sáng (mặc định) / Tối — riêng từng tài khoản (xem lib/ui-theme.tsx). */
export type UiTheme = "light" | "dark";

export interface Account {
  id: string;
  full_name: string;
  /** Bổ sung 2026-07-26 (yêu cầu trực tiếp người dùng): biệt danh — hiển thị thay họ tên đầy đủ ở cột Sale/Đưa đón, null = chưa đặt. */
  nickname: string | null;
  username: string;
  role: AccountRole;
  /** Phân quyền chi tiết (2026-11-07): mã quyền nhỏ hiệu lực — chỉ có ở GET /me. */
  capabilities?: string[];
  /** Đang dùng mật khẩu mặc định → phải đổi ở /doi-mat-khau trước khi dùng hệ thống. */
  must_change_password: boolean;
  /** Có chấm công (dòng trong bảng chấm công + cộng phép hằng tháng) — Admin bỏ tick ở Sửa tài khoản (2026-11-07). */
  attendance_tracked: boolean;
  /** Ngày nghỉ việc "YYYY-MM-DD"; null = đang làm. */
  resigned_on: string | null;
  /** Số câu hỏi Trợ lý AI mỗi ngày; null = không giới hạn (2026-11-25). */
  ai_daily_limit?: number | null;
  /** Văn phòng của nhân viên (tài khoản cũ mặc định VP Hà Nội). */
  office: Office;
  team_id: string | null;
  team_name: string | null;
  /** Lịch tuyển dụng: nhóm được Admin chọn riêng để xem lịch tuyển (null = theo nhóm của tài khoản). */
  recruitment_team_id: string | null;
  status: AccountStatus;
  /** Dự án phụ — nâng cấp toàn diện: đường dẫn tương đối ảnh đại diện tự upload, null nếu chưa có. */
  avatar_url: string | null;
  /** Dự án phụ — nâng cấp toàn diện (2026-07-15, module Check in GPS): chức vụ tùy chỉnh — null = chưa đặt, dùng nhãn vai trò mặc định (ACCOUNT_ROLE_LABEL). */
  position: string | null;
  /**
   * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
   * docs/09-13, yêu cầu trực tiếp người dùng): 5 field hồ sơ nhân sự — CHỈ
   * Admin sửa được (trang Quản lý tài khoản), Nhân viên/Leader chỉ xem
   * (trang Cài đặt tài khoản). "YYYY-MM-DD" cho 2 field ngày.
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
  ui_theme: UiTheme;
  created_at: string;
  updated_at: string;
}

/**
 * Yêu cầu trực tiếp người dùng (2026-07-16): "Giao diện chúc mừng sinh nhật
 * nhân viên" — Mục 6: KHÔNG có ngày sinh/năm sinh/tuổi trong payload này,
 * chỉ tên/avatar/nhóm/chức vụ. Khớp BirthdayEmployeeDto/BirthdayTodayResponseDto
 * ở backend (birthday/dto/birthday-response.dto.ts).
 */
export interface BirthdayEmployee {
  account_id: string;
  full_name: string;
  avatar_url: string | null;
  role: AccountRole;
  position: string | null;
  team_name: string | null;
}

export interface BirthdayToday {
  /** "MM-DD" đang dùng để so khớp — ngày thật, hoặc ngày giả lập nếu đang xem thử (Mục 11). */
  date: string;
  is_preview: boolean;
  employees: BirthdayEmployee[];
}

export interface Team {
  id: string;
  name: string;
  leader_id: string | null;
  leader_name: string | null;
  member_count: number;
  created_at: string;
}

export interface PaginatedResult<T> {
  total: number;
  page: number;
  page_size: number;
  items: T[];
}

export interface ApiErrorBody {
  error_code: string;
  message: string;
}

// ── Phase 1 — Thu thập dữ liệu ứng viên ─────────────────────────────────

export interface LeadSource {
  id: string;
  name: string;
}

interface NamedRef {
  id: string;
  name: string;
}

/**
 * Dự án phụ — nâng cấp toàn diện: dùng cho MỌI tài khoản thực hiện hành động
 * (uploaded_by/assigned_to/held_by/care_pool_locked_by trên Candidate,
 * created_by trên Note/Interview/Callback) — yêu cầu trực tiếp người dùng:
 * "vai trò admin/quản lý/leader thì thao tác ở đâu cũng phải mở ngoặc vai
 * trò cạnh tên".
 */
export interface NamedRefWithRole extends NamedRef {
  role: AccountRole;
  avatar_url: string | null;
}

/** Đối tượng "Candidate" — Mục 0.1, docs/13-api-design.md. */
/** Công ty (= Đơn hàng) gắn cho data lao động — GET /candidate/company-options. */
export interface LeadCompanyOption {
  id: string;
  name: string;
  color_key: string | null;
  text_color_key: string | null;
}

export interface Candidate {
  id: string;
  full_name: string;
  phone_number: string;
  /** Năm sinh nhập tự do (chữ) — 2026-11-06. */
  birth_year: string | null;
  address: string | null;
  source: NamedRef;
  mkt_source?: NamedRef | null;
  mkt_note: string | null;
  /** Ô "Note" ngắn — chữ đỏ ở danh sách (2026-11-10). */
  quick_note?: string | null;
  /** Dòng "Công ty" — tên + màu lấy từ danh sách Đơn hàng (2026-11-11). */
  company?: LeadCompanyOption | null;
  data_quality_score: number | null;
  uploaded_by: NamedRefWithRole;
  uploaded_at: string;
  assigned_to: NamedRefWithRole | null;
  assigned_team_id: string | null;
  assigned_at: string | null;
  assignment_method: string | null;
  call_status: NamedRef | null;
  call_result: NamedRef | null;
  zalo_status: NamedRef | null;
  zalo_friend_status: NamedRef | null;
  note_color: "yellow" | "green" | "red" | null;
  current_interview_status: NamedRef | null;
  current_employment_status: NamedRef | null;
  current_partner_company_name: string | null;
  is_held: boolean;
  held_by: NamedRefWithRole | null;
  held_at: string | null;
  last_activity_at: string | null;
  entered_care_pool_at: string | null;
  care_pool_locked_by: NamedRefWithRole | null;
  is_duplicate_flagged: boolean;
  /** Kho chăm sóc (2026-10-28): khác null = data đã bị "Dừng chăm sóc". */
  care_stopped_at: string | null;
  care_stopped_by: NamedRefWithRole | null;
  /** Sale đề nghị dừng chăm sóc, đang chờ Leader/Quản lý/Admin duyệt. */
  care_stop_requested_at: string | null;
  care_stop_requested_by: NamedRefWithRole | null;
  created_at: string;
  updated_at: string;
}

export interface DuplicateWarningEntry {
  lead_id: string;
  uploaded_at: string;
  uploaded_by: string;
}

export interface DuplicateWarning {
  phone_number: string;
  matches: DuplicateWarningEntry[];
  moved_to_team: NamedRef | null;
}

export interface CreateCandidateResult {
  candidate: Candidate;
  duplicate_warning: DuplicateWarning | null;
}

/** GET /candidate/:id/duplicates — tooltip chi tiết badge "Trùng SĐT". */
export interface DuplicateDetailMatch {
  lead_id: string;
  full_name: string;
  uploaded_at: string;
  assigned_to: NamedRef | null;
  team_name: string | null;
  status_label: string;
}

export interface DuplicateDetail {
  phone_number: string;
  visible: boolean;
  matches: DuplicateDetailMatch[];
}

export interface ImportRowError {
  row: number;
  message: string;
}

export interface ImportJobStatus {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  total_rows: number | null;
  success_count: number;
  error_count: number;
  duplicate_count: number;
  errors: ImportRowError[];
  created_at: string;
  updated_at: string;
}

// ── Phase 2 — Phân chia thủ công & Không gian Sale/Leader ───────────────

/** Mục 3, docs/13-api-design.md — GET /team/:id/member. */
export interface TeamMember extends Account {
  assigned_count: number;
  care_pool_count: number;
}

export interface AssignBulkResult {
  assigned_count: number;
}

/** Yêu cầu trực tiếp người dùng (2026-07-16) — GET /candidate/:id/remind-target (danh sách chọn khi "Nhắc gọi lại"). */
export interface RemindTarget {
  id: string;
  full_name: string;
  role: AccountRole;
  avatar_url: string | null;
}

// ── Phase 3 — Pipeline cuộc gọi & Lịch sử ghi chú ────────────────────────

export type StatusCategory =
  | "call_status"
  | "call_result"
  | "interview_status"
  | "employment_status"
  | "zalo_status"
  | "zalo_friend_status";

/** GET /status — Mục 9, docs/13-api-design.md. */
export interface StatusCatalogItem {
  id: string;
  category: StatusCategory;
  code: string;
  name: string;
  sort_order: number;
}

/** 1 dòng lịch sử truy cập/thao tác của data — GET /candidate/:id/activity. */
export interface LeadActivityItem {
  id: string;
  kind: "view" | "action";
  at: string;
  actor: NamedRefWithRole | null;
  /** Phần mô tả sau tên người làm, vd "đã cập nhật Tình trạng cuộc gọi: Chưa gọi → Đã gọi". */
  text: string;
}

/** Đối tượng "Note" — Mục 0.1, docs/13-api-design.md. */
export interface Note {
  id: string;
  lead_id: string;
  created_by: NamedRefWithRole;
  content: string;
  call_status: NamedRef | null;
  call_result: NamedRef | null;
  zalo_friend_status: NamedRef | null;
  created_at: string;
  is_deleted: boolean;
}

/**
 * Yêu cầu trực tiếp người dùng (2026-07-16) — "Sửa chức năng cập nhật dữ
 * liệu realtime trong module Data lao động": payload WebSocket sự kiện
 * `leads:update`, khớp đúng LeadRealtimeEvent ở backend
 * (realtime-event.interface.ts).
 */
export type LeadChangeType =
  | "created"
  | "updated"
  | "deleted"
  | "assigned"
  | "transferred"
  | "held"
  | "unheld"
  | "note_created"
  | "note_updated"
  | "note_deleted"
  | "care_pool_locked"
  | "care_pool_released"
  | "care_pool_removed"
  | "care_pool_entered"
  // Kho chăm sóc (2026-10-28)
  | "care_assigned"
  | "care_revoked"
  | "care_stopped"
  | "care_resumed"
  | "care_stop_requested"
  | "care_stop_rejected";

export interface LeadRealtimeEvent {
  lead_id: string;
  change_type: LeadChangeType;
  candidate?: Candidate;
  note?: Note;
  updated_at: string;
  actor: { id: string; role: AccountRole } | null;
}

/**
 * Yêu cầu trực tiếp người dùng (2026-07-16) — "Mở rộng cơ chế đồng bộ
 * realtime sang Đưa đón/Báo cáo/Check phạt/Thông báo/Dashboard": contract
 * TỔNG QUÁT dùng chung cho 4 module này, khớp đúng backend
 * app-event.interface.ts — KHÁC hẳn LeadRealtimeEvent ở trên (module Data
 * lao động giữ nguyên, không đụng), phát trên kênh Socket.IO riêng
 * (`app:event`, xem lib/realtime.ts).
 */
export type AppRealtimeModule =
  | "transportation"
  | "daily-report"
  | "penalty"
  | "notification"
  | "dashboard"
  | "sales-entry"
  | "zalo";
/**
 * Thông báo Đưa đón (type=shuttle_update, nằm ở AppNotification.meta) — nhập
 * dòng mới / đổi Tình trạng / đổi Kết quả (yêu cầu người dùng 2026-10-29).
 */
export interface ShuttleNotice {
  record_id: string;
  kind: "created" | "status" | "interview_result";
  worker_name: string;
  company_name: string | null;
  actor_name: string;
  actor_role: AccountRole;
  value: string | null;
  color_key: string | null;
  text_color_key: string | null;
}

export type AppRealtimeAction = "created" | "updated" | "deleted" | "invalidate";

export interface AppRealtimeEvent<TPayload = unknown> {
  module: AppRealtimeModule;
  entity: string;
  action: AppRealtimeAction;
  entity_id: string | null;
  updated_at: string;
  actor: { id: string; role: AccountRole } | null;
  payload?: TPayload;
}

// ── Phase 4 — Lịch phỏng vấn, lịch gọi lại & Calendar ────────────────────

/** Đối tượng "Interview" — Mục 0.1, docs/13-api-design.md. */
export interface Interview {
  id: string;
  lead_id: string;
  attempt_no: number;
  partner_company_name: string;
  scheduled_at: string;
  status: NamedRef;
  employment_status: NamedRef | null;
  employment_reason: string | null;
  created_by: NamedRefWithRole;
  created_at: string;
}

/** Đối tượng "Callback" — Mục 0.1, docs/13-api-design.md. */
export interface Callback {
  id: string;
  lead_id: string;
  scheduled_at: string;
  is_completed: boolean;
  /** true = lặp mỗi ngày cùng giờ (2026-10-29). */
  repeat_daily: boolean;
  created_by: NamedRefWithRole;
  created_at: string;
}

/** GET /calendar — Mục 7, docs/13-api-design.md. */
export interface CalendarEvent {
  type: "interview" | "callback";
  id: string;
  scheduled_at: string;
  /** Lúc đặt lịch (ngày yêu cầu gọi lại) — tiêu đề nhóm ngày ở trang Lịch gọi lại. */
  created_at: string;
  candidate: { id: string; full_name: string; phone_number: string };
  /** Dự án phụ — nâng cấp toàn diện: Sale nào đặt lịch hẹn này — yêu cầu trực tiếp người dùng (2026-07-14). */
  created_by: NamedRefWithRole;
  /** Lịch gọi lại lặp mỗi ngày — mỗi ngày 1 dòng, cùng id (xoá = xoá cả chuỗi). */
  repeat_daily: boolean;
  /** Lịch gọi lại đã tới giờ: có ghi chú trong 30 phút sau giờ hẹn → đã gọi lại (null = chưa). Chưa tới giờ: không có. */
  called_back?: { at: string; by: string } | null;
  callback_state?: "upcoming" | "due" | "done" | "missed";
  /** Lịch đã xoá — chỉ Admin/Quản lý (quyền calendar.view_deleted) mới nhận. */
  deleted?: { at: string; by: string | null } | null;
}

// ── Phase 6 — Tự động phân chia lead (Round-robin) ───────────────────────

/** GET/PUT /distribution-rule/:teamId — Mục 0.1, docs/13-api-design.md. */
export interface DistributionRule {
  id: string | null;
  team_id: string;
  is_active: boolean;
  last_assigned_position: number;
  members: Array<{ account_id: string; name: string; order_index: number }>;
}

// ── Phase 7 — Dashboard & Báo cáo ────────────────────────────────────────

/** Mục 9, docs/09 — 1 bước trong phễu chuyển đổi Lead → ... → Đi làm. */
export interface FunnelStep {
  code: "LEAD" | "INTERVIEW_SCHEDULED" | "ATTENDED" | "PASSED" | "EMPLOYED";
  label: string;
  count: number;
  percentage: number;
}

/**
 * Dự án phụ — nâng cấp toàn diện (riêng giao diện Dashboard, ngoài phạm vi
 * Design Freeze docs/09-13): 7 chỉ số đầy đủ + tỷ lệ, xem chi tiết công thức
 * tại backend/src/dashboard/dto/dashboard-response.dto.ts. Hẹn/Đến/Bùng/Đỗ/
 * Trượt PV (2026-07-14) lấy từ module Đưa đón. employed/employed_rate/
 * performance_rate = null (chưa có nguồn dữ liệu — chờ module Quản lý lao
 * động mới cung cấp API).
 */
export interface KpiBreakdown {
  new_leads: number;
  /** Mẫu số Tỷ lệ hẹn PV (Data lùi 1 ngày so với khoảng lọc) — 2026-11-10. */
  schedule_base?: number;
  interview_scheduled: number;
  attended: number;
  no_show: number;
  passed: number;
  failed: number;
  employed: number | null;
  schedule_rate: number;
  attend_rate: number;
  pass_rate: number;
  employed_rate: number | null;
  performance_rate: number | null;
  /** Tách theo Loại hình Đưa đón: CT (chính thức) / TV (thời vụ) — tỉ lệ cùng mẫu số Data mới. */
  by_type?: { ct: ShuttleTypeKpi; tv: ShuttleTypeKpi };
}

export interface ShuttleTypeKpi {
  interview_scheduled: number;
  attended: number;
  no_show: number;
  passed: number;
  failed: number;
  schedule_rate: number;
  attend_rate: number;
  pass_rate: number;
}

/** GET /dashboard/summary — Mục 8, docs/13-api-design.md. */
export interface DashboardSummary {
  new_leads_total: number;
  new_leads_by_source: Array<{ source_id: string; source_name: string; count: number }>;
  pending_count: number;
  funnel: FunnelStep[];
  care_pool_count: number;
  kpi: KpiBreakdown;
  kpi_previous: KpiBreakdown | null;
}

/** GET /dashboard/performance — Mục 8, docs/13-api-design.md. */
export interface SalePerformance {
  account_id: string;
  full_name: string;
  avatar_url: string | null;
  team_id: string | null;
  calls: number;
  /** "Tổng số gọi": số data khác nhau Sale đã xử lý trong kỳ (mới + Kho chăm sóc). */
  processed_leads: number;
  potential_leads: number;
  interview_count: number;
  employed_count: number;
  kpi: KpiBreakdown;
}

/** GET /dashboard/by-team — Mục 8, docs/13-api-design.md. */
export interface TeamSummary {
  team_id: string;
  team_name: string;
  lead_count: number;
  conversion_rate: number;
  care_pool_count: number;
  kpi: KpiBreakdown;
}

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-14, ngoài phạm vi Design Freeze
 * docs/09-13 — module mới): Báo cáo hằng ngày — thay thế nội dung trang
 * "Báo cáo" cũ (FunnelStep ở trên GIỮ NGUYÊN, vẫn dùng cho Dashboard).
 */
export interface DailyReportRow {
  date: string;
  account: { id: string; name: string; avatar_url: string | null; role: AccountRole };
  team: { id: string; name: string } | null;
  report_id: string | null;
  calls: number;
  old_data: number;
  no_answer: number;
  interested: number;
  interview_scheduled: number;
  interview_passed: number;
  employed: number;
  /** Luôn tính trực tiếp từ Data lao động (ngày lên số) — không nhập tay được. */
  new_leads: number;
  status: "reported" | "not_reported";
  created_at: string | null;
  updated_at: string | null;
  created_by: NamedRefWithRole | null;
  updated_by: NamedRefWithRole | null;
}

export interface DailyReportTotals {
  calls: number;
  old_data: number;
  no_answer: number;
  interested: number;
  interview_scheduled: number;
  interview_passed: number;
  employed: number;
  new_leads: number;
}

export interface DailyReportTeamSummary extends DailyReportTotals {
  team_id: string;
  team_name: string;
  reported_count: number;
  not_reported_count: number;
}

export interface DailyReportSummary {
  totals: DailyReportTotals;
  by_team: DailyReportTeamSummary[];
}

/** Body của POST/PUT /daily-report — 7 trường nhập tay, "Data mới" không có ở đây (không cho nhập tay). */
export interface UpsertDailyReportPayload {
  calls: number;
  old_data: number;
  no_answer: number;
  interested: number;
  interview_scheduled: number;
  interview_passed: number;
  employed: number;
}

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
 * docs/09-13, yêu cầu trực tiếp người dùng): "Check phạt" — trang con
 * trong module Báo cáo, tự động ghi nhận Sale nộp Báo cáo hằng ngày
 * muộn/không nộp.
 */
export type ReportViolationType = "late_submission" | "no_submission";
export type ReportViolationStatus = "pending" | "confirmed" | "waived" | "supplemented";

export interface ReportViolation {
  id: string;
  account_id: string;
  account_name: string;
  account_avatar_url: string | null;
  team_id: string | null;
  team_name: string | null;
  /** "YYYY-MM-DD" */
  report_date: string;
  /** ISO — snapshot hạn chót tại thời điểm phát sinh vi phạm, không đổi dù Admin sửa cấu hình sau. */
  deadline_snapshot: string;
  actual_submitted_at: string | null;
  violation_type: ReportViolationType;
  status: ReportViolationStatus;
  note: string | null;
  resolved_by_name: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ReportDeadline {
  hour: number;
  minute: number;
  updated_at: string | null;
  updated_by_name: string | null;
}

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-14, ngoài phạm vi Design Freeze
 * docs/09-13 — module hoàn toàn mới): "Chấm công thủ công". Không có field
 * "vị trí/chức vụ" riêng — cột "Vị trí" hiện bằng ACCOUNT_ROLE_LABEL[role]
 * giống mọi trang khác, không phát minh field mới.
 */
export type AttendanceStatus = "present" | "half" | "paid_leave" | "unpaid_leave" | "holiday" | "compensatory_leave";

export interface AttendanceEmployee {
  account_id: string;
  full_name: string;
  avatar_url: string | null;
  role: AccountRole;
  /** Chức vụ tùy chỉnh, sửa tay được — null = chưa đặt, cột "Vị trí" hiện nhãn vai trò mặc định (ACCOUNT_ROLE_LABEL[role]). */
  position: string | null;
  team_id: string | null;
  team_name: string | null;
  status: AccountStatus;
  /** Ngày nghỉ việc "YYYY-MM-DD" (2026-12-02) — khác Vô hiệu hoá. */
  resigned_on: string | null;
  /**
   * 5 field hồ sơ nhân sự (2026-07-15, yêu cầu trực tiếp người dùng) — chỉ
   * đọc ở modal "Thông tin nhân viên", sửa qua trang Quản lý tài khoản.
   */
  date_of_birth: string | null;
  hire_date: string | null;
  personal_phone: string | null;
  personal_email: string | null;
  remaining_leave_days: number | null;
  /** Bổ sung 2026-07-15 (yêu cầu trực tiếp người dùng): CCCD + STK. */
  citizen_id: string | null;
  bank_account_number: string | null;
}

export interface AttendanceDay {
  /** "YYYY-MM-DD" */
  date: string;
  day: number;
  /** "CN"/"T2".."T7" */
  weekday_label: string;
  is_sunday: boolean;
}

export interface AttendanceCell {
  account_id: string;
  /** "YYYY-MM-DD" */
  date: string;
  status: AttendanceStatus;
  note: string | null;
  updated_at: string;
}

export interface AttendanceGrid {
  year: number;
  month: number;
  days: AttendanceDay[];
  employees: AttendanceEmployee[];
  records: AttendanceCell[];
  /** Lượt Check in GPS trong tháng — bảng "Chấm công phần mềm" (2026-11-30). */
  checkins: AttendanceCheckinCell[];
  can_edit: boolean;
}

export interface AttendanceCheckinCell {
  account_id: string;
  date: string;
  checked_in_at: string;
  status: "valid" | "outside_company" | "needs_verification";
  /** 0 = đúng giờ, null = văn phòng chưa đặt giờ đi làm. */
  late_minutes: number | null;
  distance_meters: number;
  note: string | null;
}

export interface AttendanceUpsertCell {
  account_id: string;
  date: string;
  status: AttendanceStatus;
  note?: string;
}

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
 * docs/09-13, yêu cầu trực tiếp người dùng): "Check in GPS" — PHASE 1+2+3
 * (triển khai theo 4 Phase, yêu cầu trực tiếp người dùng). Reset (Phase 4)
 * sẽ bổ sung vào ĐÚNG interface này.
 */
export type CheckinRecordStatus = "valid" | "outside_company" | "needs_verification";

/**
 * Field GPS/IP/thiết bị khai báo `| null` — bản ghi TỰ Check in luôn có giá
 * trị thật, nhưng danh sách quản lý (CheckinListEmployee) sẽ trả null khi
 * Leader xem bản ghi của NGƯỜI KHÁC (Mục 10: chỉ Admin/Quản lý xem chi tiết
 * GPS/IP/thiết bị của người khác — xem checkin.service.ts, redactRecordResponse()).
 */
export interface CheckinRecord {
  id: string;
  account_id: string;
  /** "YYYY-MM-DD" */
  attendance_date: string;
  /** ISO — lấy từ đồng hồ server. */
  checked_in_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  resolved_address: string | null;
  company_latitude: number | null;
  company_longitude: number | null;
  allowed_radius_meters: number;
  distance_from_company_meters: number;
  status: CheckinRecordStatus;
  /** Phút đi muộn (0 = đúng giờ, null = chưa đặt giờ đi làm) — 2026-11-30. */
  late_minutes?: number | null;
  ip_address: string | null;
  /** Mã thiết bị (2026-11-30) — trùng giữa 2 người cùng ngày = nghi check in hộ. */
  device_id?: string | null;
  user_agent: string | null;
  device: string | null;
  operating_system: string | null;
  browser: string | null;
  /** Yêu cầu trực tiếp người dùng (2026-07-16): cột "Ghi chú" ở trang quản lý Check in GPS. */
  note: string | null;
  created_at: string;
}

export interface CheckinStatus {
  checked_in_today: boolean;
  today_record: CheckinRecord | null;
  /** ISO — giờ server hiện tại, dùng để đồng bộ đồng hồ hiển thị (không tin giờ thiết bị). */
  server_time: string;
  company_location_configured: boolean;
  /** Preview IP/thiết bị/trình duyệt SẼ được lưu nếu Check in ngay bây giờ. */
  ip_address: string | null;
  device: string;
  operating_system: string;
  browser: string;
}

/** Mục 11: 1 dòng trong "trang quản lý Check in" — 1 nhân viên + bản ghi Check in của họ (null nếu chưa Check in ngày đang xem). */
export interface CheckinListEmployee {
  account_id: string;
  full_name: string;
  avatar_url: string | null;
  role: AccountRole;
  position: string | null;
  team_id: string | null;
  team_name: string | null;
  checkin: CheckinRecord | null;
}

export interface CheckinListResult {
  /** "YYYY-MM-DD" */
  date: string;
  employees: CheckinListEmployee[];
}

export type CheckinStatusFilter = "all" | "checked_in" | "not_checked_in" | CheckinRecordStatus;

export interface CompanyLocation {
  address: string;
  latitude: number;
  longitude: number;
  allowed_radius_meters: number;
  updated_at: string;
  updated_by_name: string;
}

export interface AttendanceDeleteCell {
  account_id: string;
  date: string;
}

export interface AttendanceBulkSavePayload {
  upserts: AttendanceUpsertCell[];
  deletes: AttendanceDeleteCell[];
}

// ── Phase 9 — Nhật ký, Trùng lặp nâng cao & Phân quyền chi tiết ──────────

/** GET /candidate/duplicate — Mục 2, docs/13-api-design.md. */
export interface DuplicateGroup {
  phone_number: string;
  matches: Candidate[];
}

/** Đối tượng "AuditLog" — Mục 0.1, docs/13-api-design.md. */
export interface AuditLogEntry {
  id: string;
  account: NamedRef;
  action_type: string;
  entity_type: string;
  entity_id: string | null;
  field_changed: string | null;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
}

// ── Phase 8 — Thông báo Zalo ──────────────────────────────────────────

/** Đối tượng "Notification" — Mục 0.1, docs/13-api-design.md. GET /notification. */
export interface AppNotification {
  id: string;
  account_id: string;
  lead_id: string | null;
  /** Dự án phụ — nâng cấp toàn diện (2026-07-16, module "Tạo đơn"): gắn với 1 Đơn xin nghỉ phép cụ thể — khớp vai trò lead_id. */
  leave_request_id: string | null;
  type:
    | "callback_reminder"
    | "interview_reminder"
    | "admin_message"
    | "new_data_uploaded"
    | "manual_callback_reminder"
    | "leave_request_pending_leader"
    | "leave_request_pending_admin"
    | "leave_request_decided"
    /** Đơn phản ánh ẩn danh (2026-10-28) — sender luôn null. */
    | "anonymous_feedback_created"
    /** Kho chăm sóc: Sale đề nghị dừng chăm sóc (báo người duyệt) / kết quả duyệt (báo Sale). */
    | "care_stop_requested"
    | "care_stop_decided"
    /** Kho chăm sóc: Sale được giao data chăm sóc (giao 1 data thì có lead_id). */
    | "care_assigned"
    /** Đưa đón: nhập dòng mới / đổi Tình trạng / đổi Kết quả — chi tiết ở `meta`. */
    | "shuttle_update"
    /** Được chia/chuyển data (2026-11-01): thủ công, hàng loạt, tự động — chỉ 1 data thì có lead_id. */
    | "lead_assigned"
    /** Hệ thống nhắc Sale chưa có người phỏng vấn quá 3 ngày (sender luôn null). */
    | "sale_no_shuttle_reminder"
    /** Media (2026-11-14): giao việc / chờ duyệt / kết quả duyệt — meta.task_id. */
    | "media_task"
    /** Bảng công tháng (2026-11-14): gửi xác nhận / báo sai / báo kế toán — meta.link. */
    | "attendance_sheet"
    /** Trang web (2026-11-16): doanh nghiệp gửi nhu cầu tuyển dụng — mở trang Liên hệ từ website. */
    | "website_contact"
    /** Thưởng lao động (2026-11-15): Kế toán đã chi thưởng — báo người nhập dòng, meta.link. */
    | "labor_bonus_paid"
    /** Marketing (2026-11-18): số dư giới hạn chi tiêu TKQC tụt dưới mốc — mở trang Marketing. */
    | "ad_balance_low"
    | "callback_missed_report"
    /** 22h30 hằng ngày (2026-11-30): báo Admin/Quản lý số người đi muộn hôm nay — mở trang Phạt đi muộn. */
    | "late_checkin_report";
  channel: string;
  /** Dự án phụ — nâng cấp toàn diện: nội dung tự soạn khi type=admin_message, null với 2 loại nhắc lịch cũ. */
  content: string | null;
  /** Dự án phụ — nâng cấp toàn diện: người gửi khi type=admin_message, null với 2 loại nhắc lịch cũ (hệ thống tự tạo). */
  sender: { id: string; name: string; role: AccountRole; avatar_url: string | null } | null;
  scheduled_at: string;
  sent_at: string | null;
  status: "pending" | "sent" | "failed";
  /** Dữ liệu phụ theo loại — shuttle_update: ShuttleNotice. */
  /** media_task: { task_id }. */
  meta?: ShuttleNotice | null;
}

/**
 * Đơn phản ánh ẩn danh (2026-10-28) — GET /anonymous-feedback (chỉ Quản
 * lý/Admin). Cố ý KHÔNG có thông tin người gửi.
 */
export interface AnonymousFeedbackRecipient {
  id: string;
  full_name: string;
  role: AccountRole;
}

export interface AnonymousFeedback {
  id: string;
  /** Tiêu đề đơn. */
  subject: string;
  content: string;
  /** Người nhận đã chọn — rỗng = gửi tất cả Admin + Quản lý. */
  recipients: AnonymousFeedbackRecipient[];
  /** Số ảnh đính kèm — tải qua GET /anonymous-feedback/:id/images/:index. */
  image_count: number;
  created_at: string;
}

// ── Dự án phụ — nâng cấp toàn diện: Tạo đơn — Đơn xin nghỉ phép ─────────

export interface LeaveRequestPerson {
  id: string;
  full_name: string;
  role: AccountRole;
  avatar_url: string | null;
}

export type LeaveRequestStatus = "pending_leader" | "pending_admin" | "approved" | "rejected";
export type LeaveDecision = "approved" | "rejected";

/** Yêu cầu trực tiếp người dùng (2026-07-16) — "Đơn xin nghỉ phép" mẫu y hệt file đính kèm. */
export interface LeaveRequest {
  id: string;
  account: LeaveRequestPerson;
  employee_position: string | null;
  employee_department: string | null;
  recipient_text: string | null;
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string;
  handover_to: string | null;
  use_leave: boolean;
  status: LeaveRequestStatus;
  leader_decision_by: LeaveRequestPerson | null;
  leader_decision_at: string | null;
  leader_decision: LeaveDecision | null;
  leader_note: string | null;
  admin_decision_by: LeaveRequestPerson | null;
  admin_decision_at: string | null;
  admin_decision: LeaveDecision | null;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
}

// ── Dự án phụ — nâng cấp toàn diện: Danh sách đưa đón ──────────────────

/**
 * Đối tượng "ShuttleRecord" (Danh sách đưa đón) — module ĐỘC LẬP, nhập tay
 * tự do, không liên kết Lead/module nghiệp vụ khác.
 */
/** GET /shuttle — kèm first_day_offset để cột STT (đánh số theo từng ngày) nối tiếp đúng khi sang trang. */
export interface ShuttleListResult extends PaginatedResult<ShuttleRecord> {
  /** Số dòng cùng ngày với dòng đầu trang đã nằm ở các trang trước. */
  first_day_offset?: number;
  /** Chỉ có khi STT giảm dần: "YYYY-MM-DD" → tổng số dòng của ngày đó. */
  day_counts?: Record<string, number>;
}

export interface ShuttleRecord {
  id: string;
  date: string;
  full_name: string;
  phone_number: string;
  /** Yêu cầu trực tiếp người dùng (2026-07-26): "công ty chính là đơn hàng" — tham chiếu OrderRecord.id, resolve tên/màu qua GET /shuttle/companies (khớp cách các trường "chọn" khác). */
  company_id: string | null;
  area: string | null;
  type: string | null;
  /** Yêu cầu trực tiếp người dùng (2026-07-28): "chuyển cả 2 cột sang liên kết tài khoản thật" — tham chiếu Account thật (role='sale'/'shuttle_staff'), không còn chuỗi tự do. */
  sale: AccountOptionItem | null;
  driver: AccountOptionItem | null;
  interview_time: string | null;
  contractor: string | null;
  /** "Tình trạng đón" (Đã đón/Chưa đón được/Hẹn lại). */
  status: string | null;
  /** "Kết quả PV" (Đỗ phỏng vấn/Trượt phỏng vấn) — tách riêng khỏi "Tình trạng đón". */
  interview_result: string | null;
  /** "Nguồn" (Data / GT). */
  lead_source: string | null;
  note: string | null;
  created_by: NamedRef;
  updated_by: NamedRef;
  created_at: string;
  updated_at: string;
}

/** GET /shuttle/options — giá trị đã dùng qua, gợi ý cho form/bộ lọc. */
/** Dự án phụ — nâng cấp toàn diện: mỗi giá trị gợi ý kèm màu nền đã chọn, có thể xóa riêng. */
export interface ShuttleOptionItem {
  id: string;
  value: string;
  color_key: string | null;
  /** Dự án phụ — nâng cấp toàn diện: màu CHỮ riêng, độc lập với color_key (màu nền) — null = dùng màu chữ tương phản tự động theo color_key. */
  text_color_key: string | null;
}

export interface ShuttleOptions {
  areas: ShuttleOptionItem[];
  types: ShuttleOptionItem[];
  /** "sale"/"driver" chỉ lưu MÀU cho tài khoản thật (value = account.id) — không dùng để liệt kê tên (xem AccountOptionItem/listSaleAccounts/listDriverAccounts). */
  sales: ShuttleOptionItem[];
  drivers: ShuttleOptionItem[];
  contractors: ShuttleOptionItem[];
  statuses: ShuttleOptionItem[];
  interviewResults: ShuttleOptionItem[];
  interviewTimes: ShuttleOptionItem[];
  leadSources: ShuttleOptionItem[];
}

/** GET /shuttle/sale-accounts (role=sale) và GET /shuttle/driver-accounts (role=shuttle_staff, bổ sung 2026-07-28) — tài khoản thật, đang active — nguồn cột "Sale"/"Đưa đón". */
export interface AccountOptionItem {
  id: string;
  full_name: string;
  /** Bổ sung 2026-07-26 (yêu cầu trực tiếp người dùng): biệt danh — hiển thị thay họ tên đầy đủ, null = chưa đặt (fallback về full_name). */
  nickname: string | null;
}

// ── Dự án phụ — nâng cấp toàn diện (2026-07-17): "DS Sale" (module con của
// "Nhập doanh số") — yêu cầu trực tiếp người dùng, xem sales-entry.controller.ts. ──

/** Dùng chung cho cột "Sale" và "Đưa đón" — cả 2 tham chiếu Account thật, kèm avatar + tên nhóm để phân biệt người trùng tên. */
export interface DsSaleAccountOption {
  id: string;
  full_name: string;
  /** Bổ sung 2026-07-26 (yêu cầu trực tiếp người dùng): biệt danh — hiển thị thay họ tên đầy đủ, null = chưa đặt (fallback về full_name). */
  nickname: string | null;
  avatar_url: string | null;
  team_name: string | null;
}

/** Cột "Công ty làm" — chưa có bảng công ty hợp tác thật, giữ hình dạng ổn định sẵn cho khi có nguồn thật (xem GET /sales-entry/ds-sale/companies). */
export interface DsSaleCompanyOption {
  id: string;
  name: string;
}

/** 4 tab nhỏ của "Nhập doanh số" (2026-11-12) dùng chung bảng/API DS Sale. */
export type DsKind = "sale" | "media" | "recruitment" | "shuttle" | "bonus";
/** Nhập thưởng lao động (2026-11-15): 4 tab con = bộ phận của khoản thưởng. */
export type BonusGroup = "sale" | "media" | "recruitment" | "shuttle";
export const BONUS_GROUP_LABEL: Record<BonusGroup, string> = {
  sale: "Sale",
  media: "Media",
  recruitment: "Tuyển dụng",
  shuttle: "Đưa đón",
};

export interface DsSaleRow {
  id: string;
  kind: DsKind;
  /** Kỳ (tháng/năm) của dòng — khớp bộ lọc Tháng/Năm của trang. */
  period_year: number;
  period_month: number;
  /** Các cột chỉ DS Media / DS Tuyển dụng / DS Đưa đón dùng; ở các tab này `sale` là "Người tuyển". */
  work_status: string | null;
  check: DsSaleAccountOption | null;
  total_days: number | null;
  total_hours: number | null;
  /** Các cột của tab Nhập thưởng (kind = bonus). */
  amount: number | null;
  bank_account_number: string | null;
  bank_account_name: string | null;
  bank_name: string | null;
  referrer_name: string | null;
  /** Kế toán tick "Đã chi" ở trang Thưởng lao động — có ngày chi thì dòng bị khoá. */
  paid_date: string | null;
  bonus_group: BonusGroup | null;
  paid_by: NamedRef | null;
  employee_code: string | null;
  full_name: string | null;
  date_of_birth: string | null;
  identity_number: string | null;
  hometown: string | null;
  phone: string | null;
  join_date: string | null;
  company: DsSaleCompanyOption | null;
  sale: DsSaleAccountOption | null;
  pickup: DsSaleAccountOption | null;
  note: string | null;
  created_by: NamedRef;
  updated_by: NamedRef;
  created_at: string;
  updated_at: string;
}

/** Payload gửi lên khi tạo mới/lưu lại 1 dòng DS Sale (POST/PUT) — mọi trường đều tùy chọn, dòng trống hoàn toàn bị chặn ở service backend. */
export interface DsSaleRowInput {
  employee_code?: string;
  full_name?: string;
  date_of_birth?: string | null;
  identity_number?: string;
  hometown?: string;
  phone?: string;
  join_date?: string | null;
  company_id?: string | null;
  sale_user_id?: string | null;
  pickup_user_id?: string | null;
  note?: string;
  /** Nhập thưởng lao động: bộ phận — chỉ dùng khi tạo dòng. */
  bonus_group?: BonusGroup;
  /** Chỉ dùng khi tạo dòng; không gửi = DS Sale. */
  kind?: DsKind;
  /** Kỳ đang xem — chỉ dùng khi tạo dòng. */
  period_year?: number;
  period_month?: number;
  work_status?: string;
  check_user_id?: string | null;
  total_days?: number | null;
  total_hours?: number | null;
  amount?: number | null;
  bank_account_number?: string;
  bank_account_name?: string;
  bank_name?: string;
  referrer_name?: string;
  paid_date?: string | null;
}

/** Trang danh sách DS — tab Nhập thưởng có thêm tổng số tiền theo bộ lọc đang xem. */
export type DsSalePage = PaginatedResult<DsSaleRow> & { total_amount?: number };

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-26, yêu cầu trực tiếp người dùng):
 * GET/POST/PUT/DELETE /order-management — danh sách đơn hàng, mỗi tên đơn
 * hàng chọn được màu nền/màu chữ riêng (khớp đúng cơ chế color_key/
 * text_color_key của ShuttleOptionItem — "giống như trang đưa đón lao động").
 */
export interface OrderRecord {
  id: string;
  name: string;
  color_key: string | null;
  text_color_key: string | null;
  created_at: string;
}

/** Lịch tuyển dụng (2026-11-11) — 1 "thẻ tuyển dụng" của 1 công ty. Các mục chữ tự do: mỗi dòng 1 ý. */
export type RecruitmentKind = "official" | "seasonal";
export type RecruitmentStatus = "open" | "limited" | "paused";
export interface RecruitmentPosting {
  id: string;
  company_name: string;
  /** Nhóm sở hữu thẻ (mỗi nhóm một lịch riêng); null = chưa gán nhóm. */
  team_id: string | null;
  team_name: string | null;
  order_record_id: string | null;
  kind: RecruitmentKind;
  status: RecruitmentStatus;
  area: string | null;
  accept_male: boolean;
  accept_female: boolean;
  age_min: number | null;
  age_max: number | null;
  requirement: string | null;
  /** Đồng. */
  base_salary: number | null;
  allowance: number | null;
  salary_note: string | null;
  bonus_summary: string | null;
  bonus: string | null;
  tags: string[];
  interview_slot: string | null;
  work: string | null;
  documents: string | null;
  housing: string | null;
  pros: string | null;
  cons: string | null;
  notes: string | null;
  /** Tin Zalo tự viết; null = phần mềm tự soạn. */
  zalo_message: string | null;
  updated_by_name: string;
  created_at: string;
  updated_at: string;
}

/** GET /recruitment-schedule/teams — phạm vi lịch tuyển của người đang đăng nhập. */
export interface RecruitmentTeamScope {
  /** true = thấy/sửa lịch mọi nhóm (Admin, Quản lý chưa được chọn nhóm). */
  can_see_all: boolean;
  teams: { id: string; name: string }[];
}

/** 1 điện thoại/máy tính bảng của 1 nhân viên (2026-12-04) — GET /checkin/devices. */
export interface AccountDeviceItem {
  id: string;
  account_id: string;
  full_name: string;
  device_id: string;
  device: string;
  operating_system: string | null;
  browser: string | null;
  first_seen_at: string;
  last_seen_at: string;
  /** Tên các tài khoản khác cũng đã mở app trên đúng máy này. */
  shared_with: string[];
}
