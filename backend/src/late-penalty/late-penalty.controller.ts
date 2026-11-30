import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import { LatePenaltyService } from './late-penalty.service';
import {
  ListLatePenaltyQueryDto,
  SaveLatePenaltyNoteDto,
  SaveLatePenaltySettingsDto,
} from './dto/late-penalty.dto';

/** Phạt đi muộn (2026-11-30) — trang Chấm công; quyền late_penalty.manage kiểm ở service. */
@Controller('late-penalty')
export class LatePenaltyController {
  constructor(private readonly latePenaltyService: LatePenaltyService) {}

  @Get()
  list(
    @Query() query: ListLatePenaltyQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.latePenaltyService.list(query, user);
  }

  @Put('settings')
  saveSettings(
    @Body() dto: SaveLatePenaltySettingsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.latePenaltyService.saveSettings(dto, user);
  }

  @Put('note')
  saveNote(
    @Body() dto: SaveLatePenaltyNoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.latePenaltyService.saveNote(dto, user);
  }
}
