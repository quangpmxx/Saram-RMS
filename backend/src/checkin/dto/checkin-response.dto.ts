import { CheckinStatus as CheckinStatusValue } from '../../../generated/prisma/client';

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
 * docs/09-13, yêu cầu trực tiếp người dùng): "Check in GPS" — PHASE 1+2+3.
 * voided/reset (Phase 4) sẽ bổ sung vào ĐÚNG DTO này sau, không tạo DTO
 * riêng theo Phase.
 *
 * Các field GPS/IP/thiết bị khai báo `| null` dù bản ghi TỰ CHECK-IN (GET
 * /checkin/status, POST /checkin) luôn có giá trị thật — lý do: DTO này
 * dùng CHUNG cho danh sách quản lý (GET /checkin/records), nơi Leader xem
 * bản ghi của người KHÁC (không phải chính mình) sẽ bị ẩn các field này
 * (redactRecordResponse() ở checkin.service.ts, Mục 10: chỉ Admin/Quản lý
 * "xem chi tiết GPS, IP, thiết bị").
 */
export interface CheckinRecordResponseDto {
  id: string;
  account_id: string;
  /** "YYYY-MM-DD" theo timezone hệ thống (Asia/Ho_Chi_Minh). */
  attendance_date: string;
  /** ISO — lấy từ đồng hồ server tại thời điểm ghi record. */
  checked_in_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  resolved_address: string | null;
  /** Snapshot cấu hình công ty TẠI THỜI ĐIỂM check-in (Mục 6) — không đổi dù Admin sửa cấu hình sau đó. */
  company_latitude: number | null;
  company_longitude: number | null;
  allowed_radius_meters: number;
  distance_from_company_meters: number;
  status: CheckinStatusValue;
  /** Phút đi muộn (0 = đúng giờ, null = văn phòng chưa đặt giờ đi làm). */
  late_minutes: number | null;
  ip_address: string | null;
  /** Mã thiết bị (2026-11-30) — trùng giữa 2 người cùng ngày = nghi check in hộ. */
  device_id: string | null;
  user_agent: string | null;
  device: string | null;
  operating_system: string | null;
  browser: string | null;
  /** Yêu cầu trực tiếp người dùng (2026-07-16): ghi chú tự do của Admin cho bản ghi này — không bị redactRecordResponse() ẩn đi (không phải dữ liệu GPS/IP/thiết bị nhạy cảm). */
  note: string | null;
  created_at: string;
}

export interface CheckinStatusResponseDto {
  checked_in_today: boolean;
  today_record: CheckinRecordResponseDto | null;
  /** ISO — giờ server hiện tại, frontend dùng để đồng bộ đồng hồ hiển thị (Mục 2, yêu cầu người dùng: "không tin thời gian trên thiết bị người dùng"). */
  server_time: string;
  /** Mục 7: chưa cấu hình vị trí công ty thì Nhân viên không được Check in. */
  company_location_configured: boolean;
  /** Preview thông tin sẽ được lưu nếu Check in ngay bây giờ (Mục 2/5) — suy từ chính request GET này, KHÔNG lưu gì. */
  ip_address: string | null;
  device: string;
  operating_system: string;
  browser: string;
}

export interface CompanyLocationResponseDto {
  /** Văn phòng của vị trí này: hanoi | bac_ninh | bac_giang. */
  office: string;
  address: string;
  latitude: number;
  longitude: number;
  allowed_radius_meters: number;
  updated_at: string;
  updated_by_name: string;
}

/** Giờ đi làm của 1 văn phòng (2026-11-30). */
export interface WorkTimeResponseDto {
  office: string;
  /** false = văn phòng chưa cài vị trí → chưa đặt giờ được. */
  location_configured: boolean;
  work_start_time: string | null;
  /** Giờ đi làm người trực ca Sáng (T2–T7) — null = dùng giờ chung. */
  duty_start_time: string | null;
}

/** Mục 11: 1 dòng trong "trang quản lý Check in" — 1 nhân viên + bản ghi Check in của họ (null nếu chưa Check in ngày đang xem). */
export interface CheckinListEmployeeDto {
  account_id: string;
  full_name: string;
  avatar_url: string | null;
  role: string;
  position: string | null;
  team_id: string | null;
  team_name: string | null;
  checkin: CheckinRecordResponseDto | null;
}

export interface CheckinListResponseDto {
  /** "YYYY-MM-DD" */
  date: string;
  employees: CheckinListEmployeeDto[];
}

/** 1 điện thoại/máy tính bảng của 1 nhân viên (2026-12-04). */
export interface AccountDeviceListItemDto {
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
