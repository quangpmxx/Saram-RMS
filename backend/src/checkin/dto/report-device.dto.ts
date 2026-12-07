import { IsBoolean, IsOptional, Matches } from 'class-validator';

/** Báo máy đang mở app (2026-12-04) — ghi mã máy vào danh sách thiết bị của nhân viên. */
export class ReportDeviceDto {
  @Matches(/^[A-Za-z0-9-]{8,64}$/)
  device_id: string;

  @IsOptional()
  @IsBoolean()
  is_touch?: boolean;
}
