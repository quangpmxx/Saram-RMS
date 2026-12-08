import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateZaloAccountDto {
  @IsString()
  @IsNotEmpty({ message: 'Nhập tên gợi nhớ cho tài khoản Zalo' })
  @MaxLength(120)
  label: string;

  /** Bỏ trống khi tự liên kết Zalo của mình (máy chủ đặt là chính người gọi). */
  @IsOptional()
  @IsUUID('4', { message: 'Chọn nhân viên phụ trách' })
  owner_id?: string;

  /** true = Liên kết từ xa: chưa lấy QR, người phụ trách tự quét trên máy mình. */
  @IsOptional()
  @IsBoolean()
  remote?: boolean;
}

export class UpdateZaloAccountDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  label?: string;

  @IsOptional()
  @IsUUID('4')
  owner_id?: string;

  /** Người được chăm sóc chung (thay toàn bộ danh sách). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('4', { each: true })
  member_ids?: string[];
}

export class ZaloLoginDto {
  /** true = luôn lấy mã QR mới; false = thử phiên đã lưu ("Kết nối lại"). */
  @IsBoolean()
  qr: boolean;
}

export const ZALO_FILTERS = [
  'all',
  'personal',
  'unread',
  'waiting',
  'important',
  'unlinked',
] as const;

export class ZaloConversationsQueryDto {
  @IsOptional()
  @IsUUID('4')
  account_id?: string;

  @IsOptional()
  @IsIn(ZALO_FILTERS)
  filter?: (typeof ZALO_FILTERS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;
}

export class ZaloMessagesQueryDto {
  /** Lấy tin cũ hơn mốc này (ISO) — cuộn lên xem tiếp. */
  @IsOptional()
  @IsString()
  before?: string;
}

export class ZaloSendTextDto {
  @IsString()
  @IsNotEmpty({ message: 'Nội dung tin nhắn trống' })
  @MaxLength(4000)
  text: string;
}

export class ZaloSendImageDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  text?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  width?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  height?: number;
}

export class ZaloConversationFlagsDto {
  @IsOptional()
  @IsBoolean()
  pinned?: boolean;

  @IsOptional()
  @IsBoolean()
  important?: boolean;
}

export class ZaloLinkLeadDto {
  @IsUUID('4')
  lead_id: string;
}

export class ZaloNoteDto {
  @IsString()
  @IsNotEmpty({ message: 'Nội dung ghi chú trống' })
  @MaxLength(4000)
  content: string;
}

export class ZaloCreateLeadDto {
  @IsString()
  @IsNotEmpty({ message: 'Tên lao động không được để trống' })
  @MaxLength(150)
  full_name: string;

  @IsString()
  @IsNotEmpty({ message: 'Số điện thoại không được để trống' })
  @MaxLength(20)
  phone_number: string;

  @IsUUID('4', { message: 'Chọn nguồn' })
  source_id: string;

  @IsUUID('4', { message: 'Chọn nhóm' })
  team_id: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  mkt_note?: string;
}

export class ZaloStartChatDto {
  @IsUUID('4')
  account_id: string;

  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsNotEmpty({ message: 'Nhập số điện thoại' })
  @MaxLength(20)
  phone: string;
}
