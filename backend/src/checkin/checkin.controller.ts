import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { CheckinService } from './checkin.service';
import { CreateCheckinDto } from './dto/create-checkin.dto';
import { UpdateCompanyLocationDto } from './dto/update-company-location.dto';
import { UpdateWorkTimeDto } from './dto/update-work-time.dto';
import {
  ListCheckinQueryDto,
  OfficeQueryDto,
} from './dto/list-checkin-query.dto';
import { ResetCheckinDto } from './dto/reset-checkin.dto';
import { UpdateCheckinNoteDto } from './dto/update-checkin-note.dto';
import { ReportDeviceDto } from './dto/report-device.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';

/**
 * Dự án phụ — nâng cấp toàn diện (2026-07-15, ngoài phạm vi Design Freeze
 * docs/09-13 — module mới, yêu cầu trực tiếp người dùng): "Check in GPS"
 * (Phase 3/4). Không gắn @Roles() ở tầng controller — CheckinService tự
 * kiểm tra vai trò (Mục 1: chỉ Nhân viên/Sale/MKT/Leader Check in; Mục 7:
 * chỉ Admin xem/sửa cấu hình vị trí công ty; Mục 10: phạm vi xem khác nhau
 * theo vai trò), giống cách AttendanceModule đã làm.
 */
@Controller('checkin')
export class CheckinController {
  constructor(private readonly checkinService: CheckinService) {}

  @Get('status')
  getStatus(@Req() req: Request, @CurrentUser() user: AuthenticatedUser) {
    return this.checkinService.getStatus(
      user,
      req.ip,
      req.headers['user-agent'],
    );
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  checkin(
    @Body() dto: CreateCheckinDto,
    @Req() req: Request,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.checkin(
      dto,
      user,
      req.ip,
      req.headers['user-agent'],
    );
  }

  /** Máy đang mở app (2026-12-04) — điện thoại/máy tính bảng ghi vào danh sách thiết bị. */
  @Post('devices/seen')
  @HttpCode(HttpStatus.OK)
  reportDevice(
    @Body() dto: ReportDeviceDto,
    @Req() req: Request,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.reportDevice(
      dto,
      user,
      req.ip,
      req.headers['user-agent'],
    );
  }

  /** Danh sách thiết bị theo nhân viên (2026-12-04) — quyền checkin.manage. */
  @Get('devices')
  listDevices(
    @Query() query: OfficeQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.listDevices(user, query.office);
  }

  /** Mục 11, yêu cầu người dùng: "trang quản lý Check in" — lọc theo ngày/nhóm/nhân viên/trạng thái. */
  @Get('records')
  listRecords(
    @Query() query: ListCheckinQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.listRecords(query, user);
  }

  /** Mục 7: "Chỉ Admin được xem và thay đổi cấu hình này." */
  @Get('company-location')
  getCompanyLocation(
    @Query() query: OfficeQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.getCompanyLocation(user, query.office);
  }

  @Put('company-location')
  updateCompanyLocation(
    @Query() query: OfficeQueryDto,
    @Body() dto: UpdateCompanyLocationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.updateCompanyLocation(dto, user, query.office);
  }

  /** Giờ đi làm theo văn phòng (2026-11-30) — để phát hiện đi muộn. */
  @Get('work-time')
  getWorkTime(
    @Query() query: OfficeQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.getWorkTime(user, query.office);
  }

  @Put('work-time')
  updateWorkTime(
    @Query() query: OfficeQueryDto,
    @Body() dto: UpdateWorkTimeDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.updateWorkTime(dto, user, query.office);
  }

  /** Mục 8, yêu cầu người dùng: "Admin được Reset bản ghi Check in... Bắt buộc nhập lý do." */
  @Post(':id/reset')
  @HttpCode(HttpStatus.OK)
  reset(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResetCheckinDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.reset(id, dto.reason, user);
  }

  /** Yêu cầu trực tiếp người dùng (2026-07-16): Admin xác nhận thủ công 1 bản ghi Check in sang trạng thái "Hợp lệ". */
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.approveAsValid(id, user);
  }

  /** Yêu cầu trực tiếp người dùng (2026-07-16): cột "Ghi chú" ở trang quản lý Check in GPS — chỉ Admin sửa được. */
  @Patch(':id/note')
  updateNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCheckinNoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.checkinService.updateNote(id, dto.note, user);
  }
}
