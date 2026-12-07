import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { OFFICES, type Office } from '../../common/constants/office';

export class UpsertComponentDto {
  @Matches(/^[A-Z][A-Z0-9_]*$/, {
    message:
      'Mã chỉ gồm chữ in hoa không dấu, số và gạch dưới (vd PHU_CAP_AN_TRUA)',
  })
  @MaxLength(50)
  code: string;

  @IsString()
  @MaxLength(150)
  name: string;

  @IsIn(['income', 'allowance', 'deduction', 'info'])
  nature: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  formula?: string | null;

  @IsOptional()
  @IsBoolean()
  show_on_payslip?: boolean;

  @IsOptional()
  @IsInt()
  sort_order?: number;
}

export class TemplateItemDto {
  @IsString()
  @MaxLength(50)
  code: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  formula?: string | null;
}

export class UpsertTemplateDto {
  @IsString()
  @MaxLength(150)
  name: string;

  @IsArray()
  @IsString({ each: true })
  roles: string[];

  @IsOptional()
  @IsBoolean()
  is_default?: boolean;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TemplateItemDto)
  items: TemplateItemDto[];
}

export class UpdateAccountSettingDto {
  @IsNumber()
  @Min(0)
  base_salary: number;

  @IsNumber()
  @Min(0)
  commission_rate: number;

  @IsOptional()
  @IsUUID()
  template_id?: string | null;

  /** { MÃ_THÀNH_PHẦN: "công thức riêng" } */
  @IsOptional()
  @IsObject()
  overrides?: Record<string, string>;

  /** Ngày chính thức (YYYY-MM-DD) — trước ngày này hưởng lương thử việc. */
  @IsOptional()
  @IsDateString()
  official_date?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  bank_name?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  bank_account_holder?: string | null;
}

export class CommissionRateItemDto {
  @IsUUID()
  company_id: string;

  /** DS Sale: tiền hoa hồng mỗi đầu lao động. */
  @IsNumber()
  @Min(0)
  rate_per_head: number;

  /** DS Media / Tuyển dụng / Đưa đón: tiền hoa hồng mỗi giờ công nhân làm. */
  @IsNumber()
  @Min(0)
  rate_per_hour_media: number;

  @IsNumber()
  @Min(0)
  rate_per_hour_recruitment: number;

  @IsNumber()
  @Min(0)
  rate_per_hour_shuttle: number;
}

export class SaveCommissionRatesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CommissionRateItemDto)
  rates: CommissionRateItemDto[];
}

export class CreatePayrollDto {
  @IsInt()
  @Min(2020)
  @Max(2100)
  year: number;

  @IsInt()
  @Min(1)
  @Max(12)
  month: number;

  /** Văn phòng của bảng lương (2026-12-07); bỏ trống = Hà Nội. */
  @IsOptional()
  @IsIn(OFFICES)
  office?: Office;
}

export class PayrollStatusDto {
  @IsIn(['lock', 'unlock', 'send', 'complete'])
  action: 'lock' | 'unlock' | 'send' | 'complete';
}

export class UpdateSlipDto {
  /** Số tiền các khoản nhập tay: { MÃ_KHOẢN: số tiền }. */
  @IsObject()
  manual_values: Record<string, number>;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class RespondSlipDto {
  @IsIn(['confirm', 'question'])
  action: 'confirm' | 'question';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  question?: string;
}

export class PreviewTemplateDto {
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => TemplateItemDto)
  items: TemplateItemDto[];

  @IsOptional()
  @IsUUID()
  account_id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;
}

export class PreviewQueryDto {
  @IsOptional()
  @IsUUID()
  account_id?: string;
}

/** 1 tên sale trong file doanh số + nhân viên kế toán đã chọn (null = bỏ qua). */
export class SalesImportGroupDto {
  @IsString()
  @MaxLength(150)
  name: string;

  @IsOptional()
  @IsUUID()
  account_id?: string | null;

  @IsInt()
  @Min(0)
  ct: number;

  @IsInt()
  @Min(0)
  tv: number;

  @IsInt()
  @Min(0)
  rows: number;
}

/** PUT /payroll/periods/:id/sales-import — lưu doanh số Sale từ file + tính lại bảng lương. */
export class SaveSalesImportDto {
  @IsString()
  @MaxLength(255)
  file_name: string;

  /** Hoa hồng 1 lao động chính thức / thời vụ (đồng). */
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  rate_ct: number;

  @IsInt()
  @Min(0)
  @Max(100_000_000)
  rate_tv: number;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SalesImportGroupDto)
  groups: SalesImportGroupDto[];
}

/** POST /payroll/account-settings/bulk-base-salary — đặt lương cơ bản cho nhiều người (2026-12-07). */
export class BulkBaseSalaryDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  account_ids: string[];

  @IsInt()
  @Min(0)
  @Max(1_000_000_000)
  base_salary: number;
}
