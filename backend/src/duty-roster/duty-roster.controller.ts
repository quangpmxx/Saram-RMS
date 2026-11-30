import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import { DutyRosterService } from './duty-roster.service';
import { DutyRosterQueryDto, SaveDutyRosterDto } from './dto/duty-roster.dto';

/** Lịch trực (2026-11-30) — thuộc trang Báo cáo (module-registry 'reports'). */
@Controller('duty-roster')
export class DutyRosterController {
  constructor(private readonly dutyRosterService: DutyRosterService) {}

  @Get()
  get(
    @Query() query: DutyRosterQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.dutyRosterService.get(query.week_start, user);
  }

  @Put()
  save(@Body() dto: SaveDutyRosterDto, @CurrentUser() user: AuthenticatedUser) {
    return this.dutyRosterService.save(dto, user);
  }
}
