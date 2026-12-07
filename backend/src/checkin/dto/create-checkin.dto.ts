import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
 * docs/09-13, yêu cầu trực tiếp người dùng): "Check in GPS" — PHASE 2. GPS
 * do trình duyệt cung cấp — backend validate biên độ hợp lệ nhưng KHÔNG
 * (và không thể) xác thực đây có phải vị trí thật hay không (Mục 9).
 */
export class CreateCheckinDto {
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;

  /** Mét — độ chính xác GPS trình duyệt trả về. */
  @IsNumber()
  @Min(0)
  accuracy: number;

  /** Địa chỉ dễ đọc từ reverse geocoding phía client — chỉ để hiển thị/lưu tham khảo, không dùng tính trạng thái. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  resolved_address?: string;

  /** Mã thiết bị trình duyệt tự tạo và nhớ (2026-11-30) — để phát hiện 1 máy check in cho nhiều người. */
  @IsOptional()
  @Matches(/^[A-Za-z0-9-]{8,64}$/)
  device_id?: string;

  /** Màn hình cảm ứng (2026-12-04): iPad đời mới báo mình là máy Mac — cần cờ này để không chặn nhầm. */
  @IsOptional()
  @IsBoolean()
  is_touch?: boolean;
}
