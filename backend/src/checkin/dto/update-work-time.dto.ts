import { IsOptional, Matches } from 'class-validator';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** PUT /checkin/work-time?office= — giờ đi làm cố định của văn phòng (2026-11-30). */
export class UpdateWorkTimeDto {
  /** Giờ đi làm chung "HH:mm"; bỏ trống = tắt xét đi muộn. */
  @IsOptional()
  @Matches(HHMM, { message: 'Giờ đi làm phải có dạng HH:mm' })
  work_start_time?: string | null;

  /** Giờ đi làm của người trực ca Sáng (T2–T7, theo Lịch trực); bỏ trống = dùng giờ chung. */
  @IsOptional()
  @Matches(HHMM, { message: 'Giờ đi làm người trực phải có dạng HH:mm' })
  duty_start_time?: string | null;
}
