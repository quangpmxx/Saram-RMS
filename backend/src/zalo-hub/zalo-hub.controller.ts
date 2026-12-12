import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import {
  CreateZaloAccountDto,
  UpdateZaloAccountDto,
  ZaloConversationFlagsDto,
  ZaloConversationsQueryDto,
  ZaloCreateLeadDto,
  ZaloLinkLeadDto,
  ZaloLoginDto,
  ZaloMessagesQueryDto,
  ZaloNoteDto,
  ZaloSendImageDto,
  ZaloSendTextDto,
  ZaloStartChatDto,
} from './zalo-hub.dto';
import { ZALO_MAX_IMAGE_BYTES, ZaloHubService } from './zalo-hub.service';

/**
 * Zalo Hub (2026-12-08). Vào trang: module "zalo-hub" (trang Phân quyền). Phạm vi từng tài khoản
 * Zalo (phụ trách / chăm sóc chung / zalo.manage) kiểm trong service.
 */
@Controller('zalo-hub')
export class ZaloHubController {
  constructor(private readonly service: ZaloHubService) {}

  // ---------------------------------------------------------------- tài khoản Zalo
  @Get('accounts')
  accounts(@CurrentUser() user: AuthenticatedUser) {
    return this.service.listAccounts(user);
  }

  @Get('accounts/export')
  exportAccounts(@CurrentUser() user: AuthenticatedUser) {
    return this.service.exportAccounts(user);
  }

  @Get('staff')
  staff(@CurrentUser() user: AuthenticatedUser) {
    return this.service.staffOptions(user);
  }

  @Post('accounts')
  createAccount(
    @Body() dto: CreateZaloAccountDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.createAccount(dto, user);
  }

  @Post('accounts/:id/login')
  @HttpCode(HttpStatus.OK)
  login(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ZaloLoginDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.login(id, dto.qr, user);
  }

  @Post('accounts/:id/sync')
  @HttpCode(HttpStatus.OK)
  syncOld(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.syncOld(id, user);
  }

  @Patch('accounts/:id')
  updateAccount(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateZaloAccountDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.updateAccount(id, dto, user);
  }

  @Delete('accounts/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeAccount(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.removeAccount(id, user);
  }

  @Post('start-chat')
  @HttpCode(HttpStatus.OK)
  startChat(
    @Body() dto: ZaloStartChatDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.startChat(dto.account_id, dto.phone, user);
  }

  // ---------------------------------------------------------------- hội thoại
  @Get('conversations')
  conversations(
    @Query() q: ZaloConversationsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listConversations(q, user);
  }

  @Get('conversations/:id')
  conversation(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.getConversation(id, user);
  }

  @Get('conversations/:id/messages')
  messages(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: ZaloMessagesQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.listMessages(id, q.before, user);
  }

  @Post('conversations/:id/read')
  @HttpCode(HttpStatus.OK)
  read(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.markRead(id, user);
  }

  @Patch('conversations/:id')
  flags(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ZaloConversationFlagsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.setFlags(id, dto, user);
  }

  @Post('conversations/:id/messages')
  sendText(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ZaloSendTextDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.sendText(id, dto.text, user);
  }

  @Post('conversations/:id/images')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: ZALO_MAX_IMAGE_BYTES },
    }),
  )
  sendImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ZaloSendImageDto,
    @UploadedFile() file: Express.Multer.File | undefined,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.sendImage(id, dto, file, user);
  }

  @Get('messages/:id/file')
  file(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.messageFile(id, user);
  }

  // ---------------------------------------------------------------- hồ sơ ứng viên
  @Get('conversations/:id/lead-suggestions')
  suggestions(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.leadSuggestions(id, user);
  }

  @Post('conversations/:id/link')
  @HttpCode(HttpStatus.OK)
  link(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ZaloLinkLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.linkLead(id, dto.lead_id, user);
  }

  @Delete('conversations/:id/link')
  unlink(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.linkLead(id, null, user);
  }

  @Post('conversations/:id/note')
  note(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ZaloNoteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.addNote(id, dto.content, user);
  }

  @Post('conversations/:id/create-lead')
  createLead(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ZaloCreateLeadDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.service.createLead(id, dto, user);
  }
}
