import { IsDateString, IsObject, IsOptional } from 'class-validator';

export class DutyRosterQueryDto {
  /** Ngày bất kỳ trong tuần cần xem ("YYYY-MM-DD"); bỏ trống = tuần hiện tại. */
  @IsOptional()
  @IsDateString()
  week_start?: string;
}

export class SaveDutyRosterDto {
  /** Ngày bất kỳ trong tuần — server tự đưa về Thứ 2. */
  @IsDateString()
  week_start: string;

  /** { "<thứ>_<ca>": ["a:<accountId>" | "t:<teamId>"] } — server lọc lại khoá/giá trị hợp lệ. */
  @IsObject()
  cells: Record<string, unknown>;
}

export interface DutyRosterOptionDto {
  /** "a:<accountId>" hoặc "t:<teamId>" */
  value: string;
  label: string;
}

export interface DutyRosterResponseDto {
  /** Thứ 2 của tuần, "YYYY-MM-DD" */
  week_start: string;
  cells: Record<string, string[]>;
  people: DutyRosterOptionDto[];
  teams: DutyRosterOptionDto[];
  can_edit: boolean;
  updated_at: string | null;
  updated_by_name: string | null;
}
