import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  SORT_ORDERS,
  type SortOrder,
} from '../../common/utils/sort-order.util';

/** Cột bấm tiêu đề để sắp xếp (yêu cầu người dùng 2026-10-30): STT (thứ tự mặc định: ngày giờ lên số mới nhất trước). */
export const CARE_WAREHOUSE_SORTS = ['stt'] as const;
export type CareWarehouseSort = (typeof CARE_WAREHOUSE_SORTS)[number];

export const NOTE_COLOR_FILTERS = ['green', 'red', 'yellow'] as const;
export type NoteColorFilter = (typeof NOTE_COLOR_FILTERS)[number];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Kho chăm sóc — GET /care-warehouse (query). Ngày dạng "YYYY-MM-DD" giờ Việt Nam. */
export class ListCareWarehouseQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(300)
  page_size: number = 20;

  /** "assigned" = chỉ data đang được giao cho chính người xem (bộ lọc "Được giao" của Sale). */
  @IsOptional()
  @IsIn(['all', 'assigned'])
  scope: 'all' | 'assigned' = 'all';

  @IsOptional()
  @IsIn(['not_cared', 'cared', 'assigned_pending', 'never_cared'])
  status?: 'not_cared' | 'cared' | 'assigned_pending' | 'never_cared';

  @IsOptional()
  @IsUUID('4')
  team_id?: string;

  /** Sale đang được giao (lượt giao còn hiệu lực). */
  @IsOptional()
  @IsUUID('4')
  assignee_id?: string;

  /** Lọc theo TỔNG số lần chăm sóc từ trước đến nay. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  care_count_min?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  care_count_max?: number;

  @IsOptional()
  @Matches(DATE_ONLY)
  last_care_from?: string;

  @IsOptional()
  @Matches(DATE_ONLY)
  last_care_to?: string;

  /** Khoảng ngày cho thống kê Được giao / Đã xử lý / Chưa xử lý ở đầu Kho. Bỏ trống from = không giới hạn đầu. */
  @IsOptional()
  @Matches(DATE_ONLY)
  stats_from?: string;

  @IsOptional()
  @Matches(DATE_ONLY)
  stats_to?: string;

  /** Lọc nhóm riêng cho thanh Tiến độ — chỉ Quản lý/Admin/MKT (vai trò khác luôn là nhóm mình). */
  @IsOptional()
  @IsUUID('4')
  stats_team_id?: string;

  /** Lọc nhân viên riêng cho thanh Tiến độ — Sale luôn là chính mình. */
  @IsOptional()
  @IsUUID('4')
  stats_assignee_id?: string;

  /** Lọc theo ngày phân công gần nhất. */
  @IsOptional()
  @Matches(DATE_ONLY)
  assigned_from?: string;

  @IsOptional()
  @Matches(DATE_ONLY)
  assigned_to?: string;

  /** Lọc theo ngày lên số (leads.uploaded_at) — yêu cầu người dùng 2026-11-06. */
  @IsOptional()
  @Matches(DATE_ONLY)
  uploaded_from?: string;

  @IsOptional()
  @Matches(DATE_ONLY)
  uploaded_to?: string;

  /** Bộ lọc "Đánh giá" — màu đánh dấu của data (2026-11-06). */
  @IsOptional()
  @IsIn(NOTE_COLOR_FILTERS)
  note_color?: NoteColorFilter;

  /** Tìm theo họ tên hoặc số điện thoại. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsIn(CARE_WAREHOUSE_SORTS)
  sort?: CareWarehouseSort;

  @IsOptional()
  @IsIn(SORT_ORDERS)
  order?: SortOrder;
}
