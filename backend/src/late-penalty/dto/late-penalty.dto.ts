import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { OFFICES, type Office } from '../../common/constants/office';

export class ListLatePenaltyQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  month: number;

  @IsOptional()
  @IsIn(OFFICES)
  office?: Office;
}

export class SaveLatePenaltySettingsDto {
  /** Tiền phạt 1 lần đi muộn dưới 1 tiếng. */
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  late_amount: number;

  @IsInt()
  @Min(0)
  @Max(100_000_000)
  absent_amount: number;
}

export class SaveLatePenaltyNoteDto {
  @IsUUID('4')
  account_id: string;

  @IsDateString()
  date: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsBoolean()
  waived?: boolean;
}

export interface LatePenaltySettingsResponse {
  /** Phạt 1 lần đi muộn dưới 1 tiếng. */
  late_amount: number;
  absent_amount: number;
  updated_at: string | null;
}

export interface LatePenaltyRow {
  account_id: string;
  full_name: string;
  nickname: string | null;
  avatar_url: string | null;
  /** "YYYY-MM-DD" */
  date: string;
  type: 'late' | 'absent';
  checked_in_at: string | null;
  late_minutes: number | null;
  /** Muộn từ 1 tiếng → nghỉ nửa buổi (½ công), không phạt tiền. */
  half_day: boolean;
  /** Tiền phạt theo mức hiện tại (chưa trừ miễn phạt). */
  amount: number;
  waived: boolean;
  reason: string | null;
}

export interface LatePenaltyEmployeeSummary {
  account_id: string;
  full_name: string;
  nickname: string | null;
  avatar_url: string | null;
  late_count: number;
  late_minutes_total: number;
  half_day_count: number;
  absent_count: number;
  waived_count: number;
  /** Tổng tiền phải nộp (đã trừ lượt được miễn). */
  total_amount: number;
}

export interface LatePenaltyListResponse {
  rows: LatePenaltyRow[];
  employees: LatePenaltyEmployeeSummary[];
  totals: {
    amount: number;
    late_count: number;
    half_day_count: number;
    absent_count: number;
    waived_count: number;
    people: number;
  };
  settings: LatePenaltySettingsResponse;
  /** Ngày cuối đã xét "không check in" (hôm qua, hoặc cuối tháng nếu tháng đã qua); null = tháng chưa tới. */
  absent_checked_until: string | null;
}
