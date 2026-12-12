import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  StreamableFile,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { randomUUID } from 'crypto';
import { createReadStream, existsSync } from 'fs';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { join } from 'path';
import * as ExcelJS from 'exceljs';
import { Prisma } from '../../generated/prisma/client';
import { AuditLogService } from '../audit-log/audit-log.service';
import { CandidatesService } from '../candidates/candidates.service';
import { LeadPipelineService } from '../candidates/lead-pipeline.service';
import { can } from '../common/permissions/capability-catalog';
import { findOwnTeamId } from '../common/utils/account-team.util';
import type { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import { normalizePhone } from '../pancake/pancake.util';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import {
  PgListener,
  ZALO_CMD_CHANNEL,
  ZALO_EVT_CHANNEL,
  ZALO_UPLOAD_SUBDIR,
  pgNotify,
  type ZaloCommand,
  type ZaloEvent,
} from './zalo-channel';
import type {
  CreateZaloAccountDto,
  UpdateZaloAccountDto,
  ZaloConversationsQueryDto,
  ZaloCreateLeadDto,
  ZaloSendImageDto,
} from './zalo-hub.dto';

const UPLOAD_DIR = join(process.cwd(), ...ZALO_UPLOAD_SUBDIR);
export const ZALO_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** Giữ tin nhắn 6 tháng (user 2026-12-08). */
const RETENTION_MONTHS = 6;
const FIND_TIMEOUT_MS = 20000;
const MESSAGES_PAGE = 50;

type ConvWithContact = Prisma.ZaloConversationGetPayload<{
  include: { contact: true; zaloAccount: true };
}>;

/**
 * Zalo Hub (2026-12-08) — phía CRM: đọc/ghi DB và gửi lệnh cho tiến trình Zalo (zalo-worker).
 * Ai thấy tài khoản Zalo nào: người phụ trách + người được giao chăm sóc chung; quyền
 * `zalo.manage` (mặc định Quản lý, Admin luôn có) thấy và quản lý mọi tài khoản.
 * Liên kết hồ sơ / ghi chú / tạo data: luôn do nhân viên bấm, đi qua đúng service của Data lao
 * động nên giữ nguyên luật phạm vi xem, kiểm trùng số — không tự đổi trạng thái data.
 */
@Injectable()
export class ZaloHubService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ZaloHubService.name);
  private listener: PgListener | null = null;
  private readonly pendingFind = new Map<
    string,
    (e: Extract<ZaloEvent, { t: 'found' }>) => void
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly realtime: RealtimeService,
    private readonly audit: AuditLogService,
    private readonly candidates: CandidatesService,
    private readonly pipeline: LeadPipelineService,
  ) {}

  async onModuleInit(): Promise<void> {
    const url = this.config.get<string>('DATABASE_URL');
    if (!url) return;
    this.listener = new PgListener(
      url,
      ZALO_EVT_CHANNEL,
      (p) => void this.onWorkerEvent(p as ZaloEvent),
      this.logger,
    );
    await this.listener.start();
  }

  async onModuleDestroy(): Promise<void> {
    await this.listener?.stop();
  }

  private async onWorkerEvent(evt: ZaloEvent): Promise<void> {
    if (evt.t === 'found') {
      this.pendingFind.get(evt.reqId)?.(evt);
      return;
    }
    const acc = await this.prisma.zaloAccount.findUnique({
      where: { id: evt.accountId },
      select: {
        ownerId: true,
        owner: { select: { teamId: true } },
        members: { select: { accountId: true } },
      },
    });
    if (!acc) return;
    const viewers = [acc.ownerId, ...acc.members.map((m) => m.accountId)];
    if (evt.t === 'message') {
      this.realtime.emitZalo(
        viewers,
        'conversation',
        evt.conversationId,
        { zalo_account_id: evt.accountId },
        acc.owner.teamId,
      );
    } else {
      this.realtime.emitZalo(
        viewers,
        'account',
        evt.accountId,
        { zalo_account_id: evt.accountId },
        acc.owner.teamId,
      );
    }
  }

  private command(cmd: ZaloCommand): Promise<void> {
    return pgNotify(this.prisma, ZALO_CMD_CHANNEL, cmd);
  }

  // ------------------------------------------------------------------ quyền

  private canManage(user: AuthenticatedUser): boolean {
    return can(user, 'zalo.manage');
  }

  /** Nhóm mà người dùng được xem Zalo của nhân viên (quyền zalo.view_team, mặc định Leader). */
  private async viewTeamId(user: AuthenticatedUser): Promise<string | null> {
    if (!can(user, 'zalo.view_team')) return null;
    return findOwnTeamId(this.prisma, user.id);
  }

  /** Người phụ trách được tự sửa/gỡ tài khoản của mình (quyền zalo.link_own). */
  private isSelfOwner(acc: { ownerId: string }, user: AuthenticatedUser) {
    return acc.ownerId === user.id && can(user, 'zalo.link_own');
  }

  /** null = mọi tài khoản (zalo.manage). */
  private async accessibleIds(
    user: AuthenticatedUser,
  ): Promise<string[] | null> {
    if (this.canManage(user)) return null;
    const teamId = await this.viewTeamId(user);
    const rows = await this.prisma.zaloAccount.findMany({
      where: {
        deletedAt: null,
        OR: [
          { ownerId: user.id },
          { members: { some: { accountId: user.id } } },
          ...(teamId ? [{ owner: { teamId } }] : []),
        ],
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  private async loadAccount(id: string, user: AuthenticatedUser) {
    const acc = await this.prisma.zaloAccount.findFirst({
      where: { id, deletedAt: null },
      include: {
        members: { select: { accountId: true } },
        owner: { select: { teamId: true } },
      },
    });
    if (!acc) throw new NotFoundException('Không tìm thấy tài khoản Zalo');
    let allowed =
      this.canManage(user) ||
      acc.ownerId === user.id ||
      acc.members.some((m) => m.accountId === user.id);
    if (!allowed && acc.owner.teamId) {
      allowed = (await this.viewTeamId(user)) === acc.owner.teamId;
    }
    if (!allowed)
      throw new ForbiddenException('Bạn không được giao tài khoản Zalo này');
    return acc;
  }

  private async loadConversation(
    id: string,
    user: AuthenticatedUser,
  ): Promise<ConvWithContact> {
    const conv = await this.prisma.zaloConversation.findUnique({
      where: { id },
      include: { contact: true, zaloAccount: true },
    });
    if (!conv || conv.zaloAccount.deletedAt) {
      throw new NotFoundException('Không tìm thấy hội thoại');
    }
    await this.loadAccount(conv.zaloAccountId, user);
    return conv;
  }

  private assertManage(user: AuthenticatedUser): void {
    if (!this.canManage(user)) {
      throw new ForbiddenException('Bạn không có quyền quản lý tài khoản Zalo');
    }
  }

  private async assertStaff(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const n = await this.prisma.account.count({
      where: { id: { in: ids }, deletedAt: null, status: 'active' },
    });
    if (n !== new Set(ids).size) {
      throw new BadRequestException('Có nhân viên không tồn tại hoặc đã nghỉ');
    }
  }

  // ------------------------------------------------------------------ tài khoản Zalo

  async listAccounts(user: AuthenticatedUser) {
    const ids = await this.accessibleIds(user);
    const accounts = await this.prisma.zaloAccount.findMany({
      where: { deletedAt: null, ...(ids ? { id: { in: ids } } : {}) },
      include: {
        owner: { select: { id: true, fullName: true } },
        members: {
          include: { account: { select: { id: true, fullName: true } } },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    const accIds = accounts.map((a) => a.id);
    const [unread, waiting, stats] = await Promise.all([
      this.prisma.zaloConversation.groupBy({
        by: ['zaloAccountId'],
        where: { zaloAccountId: { in: accIds }, unreadCount: { gt: 0 } },
        _count: { _all: true },
      }),
      this.prisma.zaloConversation.groupBy({
        by: ['zaloAccountId'],
        where: { zaloAccountId: { in: accIds }, ...this.waitingWhere() },
        _count: { _all: true },
      }),
      this.responseStats(accIds),
    ]);
    const count = (
      rows: { zaloAccountId: string; _count: { _all: number } }[],
      id: string,
    ) => rows.find((r) => r.zaloAccountId === id)?._count._all ?? 0;
    const manage = this.canManage(user);
    return accounts.map((a) => {
      const st = stats.get(a.id);
      const mayLogin = manage || a.ownerId === user.id;
      return {
        id: a.id,
        label: a.label,
        zalo_uid: a.zaloUid,
        zalo_name: a.zaloName,
        avatar_url: a.avatarUrl,
        status: a.status,
        last_error: a.lastError,
        qr_image: mayLogin && a.status === 'pending_qr' ? a.qrImage : null,
        connected_at: a.connectedAt,
        zalo_phone: a.zaloPhone,
        friend_count: a.friendCount,
        updated_at: a.updatedAt,
        owner: { id: a.owner.id, name: a.owner.fullName },
        members: a.members.map((m) => ({
          id: m.account.id,
          name: m.account.fullName,
        })),
        unread_conversations: count(unread, a.id),
        waiting_conversations: count(waiting, a.id),
        inbound_7d: st?.inbound ?? 0,
        avg_response_minutes_7d: st?.avgMinutes ?? null,
        can_login: mayLogin,
        can_edit: manage || this.isSelfOwner(a, user),
      };
    });
  }

  /**
   * Thời gian phản hồi 7 ngày, tính 24/7 (user 2026-12-08): mỗi lượt khách nhắn (tin đến đầu
   * tiên sau tin đi / đầu hội thoại) → tới tin đi đầu tiên sau nó.
   */
  private async responseStats(
    ids: string[],
  ): Promise<Map<string, { inbound: number; avgMinutes: number | null }>> {
    const out = new Map<
      string,
      { inbound: number; avgMinutes: number | null }
    >();
    if (!ids.length) return out;
    const since = new Date(Date.now() - 7 * 86400000);
    const rows = await this.prisma.$queryRaw<
      { acc: string; inbound: bigint; avg_min: number | null }[]
    >`
      WITH m AS (
        SELECT c.zalo_account_id AS acc, m.conversation_id, m.direction, m.sent_at,
               LAG(m.direction) OVER (PARTITION BY m.conversation_id ORDER BY m.sent_at) AS prev_dir
        FROM zalo_messages m JOIN zalo_conversations c ON c.id = m.conversation_id
        WHERE m.sent_at >= ${since} AND c.zalo_account_id::text = ANY(${ids})
      ), starts AS (
        SELECT * FROM m WHERE direction = 'in' AND (prev_dir IS NULL OR prev_dir = 'out')
      )
      SELECT s.acc::text AS acc,
             (SELECT COUNT(*) FROM m WHERE m.acc = s.acc AND m.direction = 'in') AS inbound,
             AVG(EXTRACT(EPOCH FROM (r.sent_at - s.sent_at)) / 60)::float AS avg_min
      FROM starts s
      LEFT JOIN LATERAL (
        SELECT o.sent_at FROM zalo_messages o
        WHERE o.conversation_id = s.conversation_id AND o.direction = 'out' AND o.sent_at > s.sent_at
        ORDER BY o.sent_at LIMIT 1
      ) r ON true
      GROUP BY s.acc`;
    for (const r of rows) {
      out.set(r.acc, {
        inbound: Number(r.inbound),
        avgMinutes: r.avg_min === null ? null : Math.round(r.avg_min),
      });
    }
    return out;
  }

  async createAccount(dto: CreateZaloAccountDto, user: AuthenticatedUser) {
    if (!this.canManage(user)) {
      // Tự liên kết Zalo của chính mình (quyền zalo.link_own) — luôn là người phụ trách.
      if (!can(user, 'zalo.link_own')) {
        throw new ForbiddenException(
          'Bạn không có quyền liên kết tài khoản Zalo',
        );
      }
      dto.owner_id = user.id;
      dto.remote = false;
    }
    if (!dto.owner_id) {
      throw new BadRequestException('Chọn nhân viên phụ trách');
    }
    const ownerId = dto.owner_id;
    await this.assertStaff([ownerId]);
    const acc = await this.prisma.zaloAccount.create({
      data: {
        label: dto.label.trim(),
        ownerId,
        status: 'pending_qr',
      },
    });
    await this.audit.log({
      accountId: user.id,
      actionType: 'create',
      entityType: 'zalo_account',
      entityId: acc.id,
      newValue: acc.label,
    });
    if (!dto.remote) {
      await this.command({ t: 'login', accountId: acc.id, qr: true });
    } else {
      // Liên kết từ xa: người phụ trách tự vào Zalo Hub › Cài đặt bấm "Quét QR" trên máy mình.
      await this.prisma.zaloAccount.update({
        where: { id: acc.id },
        data: {
          status: 'disconnected',
          lastError: 'Chờ người phụ trách quét QR trên máy của mình',
        },
      });
    }
    return { id: acc.id };
  }

  async login(id: string, qr: boolean, user: AuthenticatedUser) {
    const acc = await this.loadAccount(id, user);
    if (!this.canManage(user) && acc.ownerId !== user.id) {
      throw new ForbiddenException(
        'Chỉ người phụ trách hoặc người quản lý Zalo được đăng nhập lại',
      );
    }
    if (!qr && !acc.encryptedSession) {
      throw new BadRequestException(
        'Tài khoản chưa có phiên đăng nhập — bấm "Quét QR"',
      );
    }
    await this.prisma.zaloAccount.update({
      where: { id },
      data: qr
        ? { status: 'pending_qr', lastError: 'Đang lấy mã QR…', qrImage: null }
        : { lastError: 'Đang kết nối lại…' },
    });
    await this.command({ t: 'login', accountId: id, qr });
    return { ok: true };
  }

  /** Xin điện thoại đồng bộ tin nhắn cũ — cùng quyền với đăng nhập lại. */
  async syncOld(id: string, user: AuthenticatedUser) {
    const acc = await this.loadAccount(id, user);
    if (!this.canManage(user) && acc.ownerId !== user.id) {
      throw new ForbiddenException(
        'Chỉ người phụ trách hoặc người quản lý Zalo được đồng bộ tin nhắn',
      );
    }
    if (acc.status !== 'connected') {
      throw new BadRequestException(
        'Tài khoản Zalo chưa kết nối — kết nối lại trước khi đồng bộ',
      );
    }
    await this.prisma.zaloAccount.update({
      where: { id },
      data: { lastError: 'Đang gửi yêu cầu đồng bộ tới điện thoại…' },
    });
    await this.command({ t: 'sync', accountId: id });
    return { ok: true };
  }

  async updateAccount(
    id: string,
    dto: UpdateZaloAccountDto,
    user: AuthenticatedUser,
  ) {
    const acc = await this.loadAccount(id, user);
    if (!this.canManage(user)) {
      // Người phụ trách tự đổi biệt danh; đổi phụ trách / chăm sóc chung cần zalo.manage.
      if (!this.isSelfOwner(acc, user) || dto.owner_id || dto.member_ids) {
        throw new ForbiddenException(
          'Bạn không có quyền quản lý tài khoản Zalo này',
        );
      }
    }
    await this.assertStaff([
      ...(dto.owner_id ? [dto.owner_id] : []),
      ...(dto.member_ids ?? []),
    ]);
    await this.prisma.$transaction(async (tx) => {
      await tx.zaloAccount.update({
        where: { id },
        data: {
          ...(dto.label ? { label: dto.label.trim() } : {}),
          ...(dto.owner_id ? { ownerId: dto.owner_id } : {}),
        },
      });
      if (dto.member_ids) {
        await tx.zaloAccountMember.deleteMany({ where: { zaloAccountId: id } });
        const members = [...new Set(dto.member_ids)];
        if (members.length) {
          await tx.zaloAccountMember.createMany({
            data: members.map((accountId) => ({
              zaloAccountId: id,
              accountId,
            })),
          });
        }
      }
    });
    await this.audit.log({
      accountId: user.id,
      actionType: 'update',
      entityType: 'zalo_account',
      entityId: id,
      oldValue: JSON.stringify({
        label: acc.label,
        owner_id: acc.ownerId,
        member_ids: acc.members.map((m) => m.accountId),
      }),
      newValue: JSON.stringify(dto),
    });
    return { ok: true };
  }

  async removeAccount(id: string, user: AuthenticatedUser) {
    const acc = await this.loadAccount(id, user);
    if (!this.canManage(user) && !this.isSelfOwner(acc, user)) {
      throw new ForbiddenException('Bạn không có quyền gỡ tài khoản Zalo này');
    }
    await this.prisma.zaloAccount.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        zaloUid: null,
        encryptedSession: null,
        qrImage: null,
        status: 'disconnected',
      },
    });
    await this.command({ t: 'logout', accountId: id });
    await this.audit.log({
      accountId: user.id,
      actionType: 'delete',
      entityType: 'zalo_account',
      entityId: id,
      oldValue: acc.label,
    });
  }

  /** Nhân viên để chọn người phụ trách / chăm sóc chung. */
  /** Xuất Excel danh sách tài khoản Zalo đang xem được. */
  async exportAccounts(user: AuthenticatedUser): Promise<StreamableFile> {
    const rows = await this.listAccounts(user);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Tài khoản Zalo');
    ws.columns = [
      { header: 'STT', key: 'stt', width: 6 },
      { header: 'Biệt danh', key: 'label', width: 28 },
      { header: 'Tên Zalo', key: 'name', width: 28 },
      { header: 'Số điện thoại', key: 'phone', width: 16 },
      { header: 'Bạn bè', key: 'friends', width: 10 },
      { header: 'Trạng thái', key: 'status', width: 16 },
      { header: 'Phụ trách', key: 'owner', width: 24 },
      { header: 'Chăm sóc chung', key: 'members', width: 36 },
      { header: 'Tin đến 7 ngày', key: 'inbound', width: 14 },
      { header: 'Phản hồi TB (phút)', key: 'avg', width: 18 },
      { header: 'Cập nhật lúc', key: 'updated', width: 20 },
    ];
    const STATUS: Record<string, string> = {
      connected: 'Đang kết nối',
      pending_qr: 'Chờ quét QR',
      disconnected: 'Mất kết nối',
      error: 'Lỗi',
    };
    rows.forEach((a, i) =>
      ws.addRow({
        stt: i + 1,
        label: a.label,
        name: a.zalo_name ?? '',
        phone: a.zalo_phone ?? '',
        friends: a.friend_count ?? '',
        status: STATUS[a.status] ?? a.status,
        owner: a.owner.name,
        members: a.members.map((m) => m.name).join(', '),
        inbound: a.inbound_7d,
        avg: a.avg_response_minutes_7d ?? '',
        updated: a.updated_at.toLocaleString('vi-VN', {
          timeZone: 'Asia/Ho_Chi_Minh',
        }),
      }),
    );
    ws.getRow(1).font = { bold: true };
    const buf = await wb.xlsx.writeBuffer();
    return new StreamableFile(Buffer.from(buf), {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="tai-khoan-zalo.xlsx"`,
    });
  }

  async staffOptions(user: AuthenticatedUser) {
    this.assertManage(user);
    const rows = await this.prisma.account.findMany({
      where: { deletedAt: null, status: 'active' },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: 'asc' },
    });
    return rows.map((r) => ({ id: r.id, name: r.fullName, role: r.role }));
  }

  // ------------------------------------------------------------------ hội thoại

  private waitingWhere(): Prisma.ZaloConversationWhereInput {
    return {
      lastInboundAt: { not: null },
      OR: [
        { lastOutboundAt: null },
        {
          lastInboundAt: {
            gt: this.prisma.zaloConversation.fields.lastOutboundAt,
          },
        },
      ],
    };
  }

  async listConversations(
    q: ZaloConversationsQueryDto,
    user: AuthenticatedUser,
  ) {
    let ids = await this.accessibleIds(user);
    if (q.account_id) {
      await this.loadAccount(q.account_id, user);
      ids = [q.account_id];
    }
    const and: Prisma.ZaloConversationWhereInput[] = [
      { zaloAccount: { deletedAt: null } },
    ];
    if (ids) and.push({ zaloAccountId: { in: ids } });
    // 'personal' (hội thoại cá nhân, không nhóm): hiện chỉ lưu chat 1-1 nên trùng 'all'.
    if (q.filter === 'unread') and.push({ unreadCount: { gt: 0 } });
    if (q.filter === 'waiting') and.push(this.waitingWhere());
    if (q.filter === 'important') and.push({ important: true });
    if (q.filter === 'unlinked') and.push({ contact: { leadId: null } });
    const kw = q.q?.trim();
    if (kw) {
      const phone = normalizePhone(kw);
      and.push({
        contact: {
          OR: [
            { displayName: { contains: kw, mode: 'insensitive' } },
            { phone: { contains: phone ?? kw } },
            { lead: { fullName: { contains: kw, mode: 'insensitive' } } },
          ],
        },
      });
    }
    const rows = await this.prisma.zaloConversation.findMany({
      where: { AND: and },
      include: {
        zaloAccount: { select: { id: true, label: true } },
        contact: {
          include: {
            lead: { select: { id: true, fullName: true, phoneNumber: true } },
          },
        },
      },
      orderBy: [
        { pinned: 'desc' },
        { lastMessageAt: { sort: 'desc', nulls: 'last' } },
      ],
      take: q.limit ?? 200,
    });
    return rows.map((c) => this.serializeConversation(c));
  }

  private serializeConversation(
    c: Prisma.ZaloConversationGetPayload<{
      include: {
        zaloAccount: { select: { id: true; label: true } };
        contact: {
          include: {
            lead: { select: { id: true; fullName: true; phoneNumber: true } };
          };
        };
      };
    }>,
  ) {
    const waiting =
      !!c.lastInboundAt &&
      (!c.lastOutboundAt || c.lastInboundAt > c.lastOutboundAt);
    return {
      id: c.id,
      zalo_account: { id: c.zaloAccount.id, label: c.zaloAccount.label },
      contact: {
        id: c.contact.id,
        name: c.contact.displayName,
        avatar_url: c.contact.avatarUrl,
        phone: c.contact.phone,
      },
      lead: c.contact.lead
        ? {
            id: c.contact.lead.id,
            name: c.contact.lead.fullName,
            phone: c.contact.lead.phoneNumber,
          }
        : null,
      pinned: c.pinned,
      important: c.important,
      unread_count: c.unreadCount,
      last_message_at: c.lastMessageAt,
      last_message_text: c.lastMessageText,
      waiting_since: waiting ? c.lastInboundAt : null,
    };
  }

  async getConversation(id: string, user: AuthenticatedUser) {
    await this.loadConversation(id, user);
    const c = await this.prisma.zaloConversation.findUniqueOrThrow({
      where: { id },
      include: {
        zaloAccount: { select: { id: true, label: true } },
        contact: {
          include: {
            lead: { select: { id: true, fullName: true, phoneNumber: true } },
          },
        },
      },
    });
    return this.serializeConversation(c);
  }

  async listMessages(
    id: string,
    before: string | undefined,
    user: AuthenticatedUser,
  ) {
    await this.loadConversation(id, user);
    const beforeDate = before ? new Date(before) : null;
    const rows = await this.prisma.zaloMessage.findMany({
      where: {
        conversationId: id,
        ...(beforeDate && !isNaN(beforeDate.getTime())
          ? { sentAt: { lt: beforeDate } }
          : {}),
      },
      include: { sentBy: { select: { fullName: true } } },
      orderBy: { sentAt: 'desc' },
      take: MESSAGES_PAGE,
    });
    return {
      has_more: rows.length === MESSAGES_PAGE,
      items: rows.reverse().map((m) => {
        const att = (m.attachment ?? null) as Record<string, unknown> | null;
        return {
          id: m.id,
          direction: m.direction,
          kind: m.kind,
          text: m.text,
          attachment: att
            ? {
                url: att.path
                  ? `/zalo-hub/messages/${m.id}/file`
                  : (att.url ?? null),
                thumb: att.path ? null : (att.thumb ?? null),
                name: att.name ?? null,
                size: att.size ?? null,
                local: Boolean(att.path),
              }
            : null,
          status: m.status,
          error: m.error,
          sent_by: m.sentBy?.fullName ?? null,
          sent_at: m.sentAt,
        };
      }),
    };
  }

  async markRead(id: string, user: AuthenticatedUser) {
    await this.loadConversation(id, user);
    await this.prisma.zaloConversation.update({
      where: { id },
      data: { unreadCount: 0 },
    });
    return { ok: true };
  }

  async setFlags(
    id: string,
    flags: { pinned?: boolean; important?: boolean },
    user: AuthenticatedUser,
  ) {
    await this.loadConversation(id, user);
    await this.prisma.zaloConversation.update({
      where: { id },
      data: {
        ...(flags.pinned !== undefined ? { pinned: flags.pinned } : {}),
        ...(flags.important !== undefined
          ? { important: flags.important }
          : {}),
      },
    });
    return { ok: true };
  }

  // ------------------------------------------------------------------ gửi tin

  private async queue(
    conv: ConvWithContact,
    data: {
      kind: string;
      text: string | null;
      attachment?: Prisma.InputJsonValue;
    },
    preview: string,
    user: AuthenticatedUser,
  ) {
    if (conv.zaloAccount.status !== 'connected') {
      throw new BadRequestException(
        'Tài khoản Zalo đang mất kết nối — báo người phụ trách đăng nhập lại rồi gửi',
      );
    }
    const now = new Date();
    const msg = await this.prisma.zaloMessage.create({
      data: {
        conversationId: conv.id,
        direction: 'out',
        status: 'queued',
        sentById: user.id,
        sentAt: now,
        ...data,
      },
    });
    await this.prisma.zaloConversation.update({
      where: { id: conv.id },
      data: {
        lastMessageAt: now,
        lastMessageText: preview.slice(0, 500),
        unreadCount: 0,
      },
    });
    await this.command({ t: 'send', messageId: msg.id });
    return { id: msg.id };
  }

  async sendText(id: string, text: string, user: AuthenticatedUser) {
    const conv = await this.loadConversation(id, user);
    const t = text.trim();
    if (!t) throw new BadRequestException('Nội dung tin nhắn trống');
    return this.queue(conv, { kind: 'text', text: t }, t, user);
  }

  async sendImage(
    id: string,
    dto: ZaloSendImageDto,
    file: Express.Multer.File | undefined,
    user: AuthenticatedUser,
  ) {
    const conv = await this.loadConversation(id, user);
    if (!file) throw new BadRequestException('Chưa chọn ảnh');
    const ext = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    }[file.mimetype];
    if (!ext)
      throw new BadRequestException('Chỉ gửi được ảnh JPG, PNG hoặc WEBP');
    await mkdir(UPLOAD_DIR, { recursive: true });
    const path = `${randomUUID()}.${ext}`;
    await writeFile(join(UPLOAD_DIR, path), file.buffer);
    const text = dto.text?.trim() || null;
    return this.queue(
      conv,
      {
        kind: 'image',
        text,
        attachment: {
          path,
          name: `anh.${ext}`,
          size: file.size,
          ...(dto.width ? { width: dto.width } : {}),
          ...(dto.height ? { height: dto.height } : {}),
        },
      },
      '[Ảnh]' + (text ? ` ${text}` : ''),
      user,
    );
  }

  async messageFile(messageId: string, user: AuthenticatedUser) {
    const m = await this.prisma.zaloMessage.findUnique({
      where: { id: messageId },
      select: { conversationId: true, attachment: true },
    });
    if (!m) throw new NotFoundException('Không có ảnh');
    await this.loadConversation(m.conversationId, user);
    const rawPath = (m.attachment as Record<string, unknown> | null)?.path;
    const path = typeof rawPath === 'string' ? rawPath : '';
    if (!/^[\w-]+\.[a-z0-9]+$/.test(path))
      throw new NotFoundException('Không có ảnh');
    const full = join(UPLOAD_DIR, path);
    if (!existsSync(full))
      throw new NotFoundException('Ảnh không còn trên máy chủ');
    const type = path.endsWith('.png')
      ? 'image/png'
      : path.endsWith('.webp')
        ? 'image/webp'
        : 'image/jpeg';
    return new StreamableFile(createReadStream(full), { type });
  }

  /** "Nhắn Zalo" theo SĐT: mở hội thoại sẵn có, chưa có thì nhờ tiến trình Zalo tìm. */
  async startChat(
    accountId: string,
    rawPhone: string,
    user: AuthenticatedUser,
  ) {
    await this.loadAccount(accountId, user);
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new BadRequestException('Số điện thoại không hợp lệ');
    const existing = await this.prisma.zaloContact.findFirst({
      where: { zaloAccountId: accountId, phone, conversation: { isNot: null } },
      select: { conversation: { select: { id: true } } },
    });
    if (existing?.conversation)
      return { conversation_id: existing.conversation.id };
    const reqId = randomUUID();
    const result = await new Promise<Extract<ZaloEvent, { t: 'found' }> | null>(
      (resolve) => {
        const timer = setTimeout(() => resolve(null), FIND_TIMEOUT_MS);
        this.pendingFind.set(reqId, (e) => {
          clearTimeout(timer);
          resolve(e);
        });
        this.command({ t: 'find', reqId, accountId, phone }).catch(() =>
          resolve(null),
        );
      },
    ).finally(() => this.pendingFind.delete(reqId));
    if (!result) {
      throw new BadRequestException(
        'Tiến trình Zalo không phản hồi — thử lại sau ít phút',
      );
    }
    if (result.error || !result.conversationId) {
      throw new BadRequestException(
        result.error ?? 'Không tìm được người dùng Zalo',
      );
    }
    return { conversation_id: result.conversationId };
  }

  // ------------------------------------------------------------------ hồ sơ ứng viên

  /** Hồ sơ có cùng SĐT người chat (chỉ những hồ sơ người dùng được xem) — chỉ để gợi ý. */
  async leadSuggestions(id: string, user: AuthenticatedUser) {
    const conv = await this.loadConversation(id, user);
    const phone = conv.contact.phone;
    if (!phone) return [];
    const leads = await this.prisma.lead.findMany({
      where: { phoneNumber: phone, deletedAt: null },
      select: { id: true },
      take: 20,
    });
    const visible = await this.candidates.filterViewableLeadIds(
      leads.map((l) => l.id),
      user,
    );
    if (!visible.length) return [];
    const rows = await this.prisma.lead.findMany({
      where: { id: { in: visible } },
      select: {
        id: true,
        fullName: true,
        phoneNumber: true,
        createdAt: true,
        assignedTo: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((l) => ({
      id: l.id,
      name: l.fullName,
      phone: l.phoneNumber,
      created_at: l.createdAt,
      assigned_to: l.assignedTo?.fullName ?? null,
    }));
  }

  async linkLead(id: string, leadId: string | null, user: AuthenticatedUser) {
    const conv = await this.loadConversation(id, user);
    let leadPhone: string | null = null;
    if (leadId) {
      await this.candidates.assertCanView(leadId, user);
      const lead = await this.prisma.lead.findUnique({
        where: { id: leadId },
        select: { phoneNumber: true },
      });
      leadPhone = normalizePhone(lead?.phoneNumber);
    }
    await this.prisma.zaloContact.update({
      where: { id: conv.contactId },
      data: {
        leadId,
        ...(leadId && !conv.contact.phone && leadPhone
          ? { phone: leadPhone }
          : {}),
      },
    });
    await this.audit.log({
      accountId: user.id,
      actionType: leadId ? 'assign' : 'update',
      entityType: 'zalo_contact',
      entityId: conv.contactId,
      fieldChanged: 'lead_id',
      oldValue: conv.contact.leadId ?? undefined,
      newValue: leadId ?? undefined,
    });
    return this.getConversation(id, user);
  }

  /** Ghi chú chăm sóc vào hồ sơ đã liên kết — đi qua đúng luồng ghi chú của Data lao động. */
  async addNote(id: string, content: string, user: AuthenticatedUser) {
    const conv = await this.loadConversation(id, user);
    if (!conv.contact.leadId) {
      throw new BadRequestException('Hội thoại chưa liên kết hồ sơ ứng viên');
    }
    return this.pipeline.createNote(
      conv.contact.leadId,
      { content: `[Zalo] ${content.trim()}` },
      user,
    );
  }

  /** Tạo data từ hội thoại: dùng đúng luồng "Thêm data thủ công" (kiểm trùng số, nhóm giữ số). */
  async createLead(
    id: string,
    dto: ZaloCreateLeadDto,
    user: AuthenticatedUser,
  ) {
    if (!can(user, 'lead.create')) {
      throw new ForbiddenException('Bạn không có quyền thêm data');
    }
    const conv = await this.loadConversation(id, user);
    if (conv.contact.leadId) {
      throw new BadRequestException(
        'Hội thoại đã liên kết hồ sơ — bỏ liên kết trước nếu muốn tạo mới',
      );
    }
    const result = await this.candidates.create(
      {
        full_name: dto.full_name,
        phone_number: dto.phone_number,
        source_id: dto.source_id,
        team_id: dto.team_id,
        mkt_note: dto.mkt_note,
      },
      user,
    );
    const phone = normalizePhone(dto.phone_number);
    await this.prisma.zaloContact.update({
      where: { id: conv.contactId },
      data: {
        leadId: result.candidate.id,
        ...(!conv.contact.phone && phone ? { phone } : {}),
      },
    });
    return {
      conversation: await this.getConversation(id, user),
      duplicate_warning: result.duplicate_warning,
    };
  }

  // ------------------------------------------------------------------ dọn dữ liệu

  /** Giữ tin nhắn 6 tháng (user 2026-12-08) — xoá tin + ảnh RMS gửi cũ hơn. */
  @Cron('40 3 * * *', { timeZone: 'Asia/Ho_Chi_Minh' })
  async purgeOld(): Promise<void> {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - RETENTION_MONTHS);
    try {
      const files = await this.prisma.zaloMessage.findMany({
        where: {
          sentAt: { lt: cutoff },
          kind: 'image',
          sentById: { not: null },
        },
        select: { attachment: true },
      });
      for (const f of files) {
        const path = (f.attachment as Record<string, unknown> | null)?.path;
        if (typeof path === 'string' && /^[\w-]+\.[a-z0-9]+$/.test(path)) {
          await unlink(join(UPLOAD_DIR, path)).catch(() => undefined);
        }
      }
      const { count } = await this.prisma.zaloMessage.deleteMany({
        where: { sentAt: { lt: cutoff } },
      });
      if (count)
        this.logger.log(
          `Đã xoá ${count} tin Zalo cũ hơn ${RETENTION_MONTHS} tháng`,
        );
    } catch (e) {
      this.logger.error(`Dọn tin Zalo cũ lỗi: ${String(e)}`);
    }
  }
}
