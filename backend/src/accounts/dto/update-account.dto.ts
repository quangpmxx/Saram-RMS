import {
  IsBoolean,
  IsIn,
  IsDateString,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { AccountRole, AccountStatus } from '../../../generated/prisma/enums';
import { OFFICES, type Office } from '../../common/constants/office';

/**
 * Mục 2, docs/13-api-design.md — PUT /account/:id (full_name, team_id,
 * status sửa được). Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm
 * vi Design Freeze docs/09-13, yêu cầu trực tiếp người dùng): thêm 5 field
 * hồ sơ nhân sự, CHỈ Admin sửa được (đã gắn @Roles('admin') cấp controller
 * cho toàn bộ /account, xem accounts.controller.ts). Cho phép `null` ở mọi
 * field mới để Admin xóa/reset về trống — @IsOptional() bỏ qua validate khi
 * giá trị là null hoặc undefined (class-validator), khớp cách team_id đã
 * làm.
 *
 * Dự án phụ — nâng cấp toàn diện (2026-07-24, yêu cầu trực tiếp người
 * dùng): "Cho phép admin chỉnh sửa tên đăng nhập của tất cả mọi người" —
 * thêm `username` (tùy chọn, không phải mọi lần sửa đều đổi tên đăng
 * nhập). Trùng tên đăng nhập với tài khoản khác → 409 (xem
 * AccountsService#mapKnownError, bắt lỗi unique P2002 có sẵn).
 */
export class UpdateAccountDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  full_name?: string;

  /** Bổ sung 2026-07-26 (yêu cầu trực tiếp người dùng): biệt danh, CHỈ
   * Admin sửa được — hiển thị thay họ tên đầy đủ ở cột Sale/Đưa đón. */
  @IsOptional()
  @IsString()
  @MaxLength(150)
  nickname?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Tên đăng nhập không được để trống' })
  @MaxLength(50)
  username?: string;

  @IsOptional()
  @IsUUID('4', { message: 'team_id không hợp lệ' })
  team_id?: string | null;

  /** Lịch tuyển dụng (2026-11-11): tài khoản xem/sửa lịch tuyển của nhóm này; null = theo nhóm của tài khoản. */
  @IsOptional()
  @IsUUID('4', { message: 'recruitment_team_id không hợp lệ' })
  recruitment_team_id?: string | null;

  @IsOptional()
  @IsEnum(AccountStatus)
  status?: AccountStatus;

  /** Ô "Chấm công" (2026-11-07): false = không có dòng trong bảng chấm công, không cộng phép. */
  @IsOptional()
  @IsBoolean()
  attendance_tracked?: boolean;

  /** Ngày nghỉ việc "YYYY-MM-DD" (2026-12-02); null = đang làm. Khác Vô hiệu hoá. */
  @IsOptional()
  @IsDateString()
  resigned_on?: string | null;

  /** Số câu hỏi Trợ lý AI mỗi ngày (2026-11-25); null = không giới hạn, 0 = không cho hỏi. */
  @IsOptional()
  @IsInt({ message: 'Số câu hỏi AI mỗi ngày phải là số nguyên' })
  @Min(0)
  @Max(10000)
  ai_daily_limit?: number | null;

  /** Văn phòng (2026-11-12): nhân viên nằm ở bảng chấm công / check in / đơn nghỉ của văn phòng nào. */
  @IsOptional()
  @IsIn(OFFICES)
  office?: Office;

  /** Đổi vai trò (yêu cầu người dùng 2026-11-07) — CHỈ Admin, không đổi được vai trò của chính mình. */
  @IsOptional()
  @IsEnum(AccountRole, { message: 'Vai trò không hợp lệ' })
  role?: AccountRole;

  /** "YYYY-MM-DD" */
  @IsOptional()
  @IsDateString()
  date_of_birth?: string | null;

  /** "YYYY-MM-DD" */
  @IsOptional()
  @IsDateString()
  hire_date?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  personal_phone?: string | null;

  @IsOptional()
  @IsEmail()
  personal_email?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  remaining_leave_days?: number | null;

  /** Bổ sung 2026-07-15 (yêu cầu trực tiếp người dùng): CCCD + STK. */
  @IsOptional()
  @IsString()
  @MaxLength(20)
  citizen_id?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  bank_account_number?: string | null;
}
