import { findOwnTeamId } from '../common/utils/account-team.util';
import { can } from '../common/permissions/capability-catalog';
import { NO_MATCH_UUID } from '../common/utils/no-match-uuid';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { RealtimeService } from '../realtime/realtime.service';
import { toNotificationResponse } from '../notification/dto/notification-response.dto';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import { CreateLeaveRequestDto } from './dto/create-leave-request.dto';
import { LeaveRequestDecisionDto } from './dto/leave-request-decision.dto';
import { ListLeaveRequestQueryDto } from './dto/list-leave-request-query.dto';
import {
  LEAVE_REQUEST_INCLUDE,
  LeaveRequestResponseDto,
  toLeaveRequestResponse,
} from './dto/leave-request-response.dto';

/**
 * Yêu cầu trực tiếp người dùng (2026-07-16, ngoài phạm vi Design Freeze
 * docs/09-13 — module mới "Tạo đơn"): Sale/MKT/Leader được tạo đơn xin
 * nghỉ phép. Leader tạo đơn cho CHÍNH MÌNH thì tự động là "Leader phụ
 * trách" của chính đơn đó (Team.leaderId === chính họ) — logic
 * pending_leader/leaderDecide() bên dưới KHÔNG cần đổi gì thêm, tự nhiên
 * cho phép Leader tự duyệt bước của mình rồi mới chuyển tiếp Admin.
 * Admin/Quản lý vẫn KHÔNG tạo đơn — không phải "nhân viên".
 */

/** "YYYY-MM-DD" -> Date UTC nửa đêm — đủ dùng cho cột @db.Date, không cần theo timezone hệ thống vì đây là NGÀY LỊCH đơn thuần (không phải mốc "hôm nay" như attendance/checkin). */
/** Kết quả tự chấm công khi duyệt đơn — dùng cho Nhật ký và thông báo. */
interface LeaveAttendanceChanges {
  npDays: number;
  unpaidDays: number;
  oldBalance: number;
  newBalance: number;
}

function dateOnlyToUtcMidnight(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Ghi chú ô chấm công do duyệt đơn nghỉ — dùng để nhận ra ô cần huỷ khi xoá đơn. */
const LEAVE_ATTENDANCE_NOTE = 'Theo đơn nghỉ phép đã duyệt';

@Injectable()
export class LeaveRequestsService {
  private readonly logger = new Logger(LeaveRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly realtime: RealtimeService,
  ) {}

  /**
   * Mục yêu cầu người dùng: "Ấn gửi đơn thì leader sẽ nhận được thông báo
   * cần duyệt" — nhân viên KHÔNG thuộc nhóm nào, hoặc nhóm chưa có Leader,
   * thì bỏ qua bước Leader (không có ai để duyệt), lên thẳng Admin.
   */
  async create(
    dto: CreateLeaveRequestDto,
    currentUser: AuthenticatedUser,
  ): Promise<LeaveRequestResponseDto> {
    if (!can(currentUser, 'leave.create')) {
      throw new ForbiddenException('Bạn không có quyền tạo đơn xin nghỉ phép');
    }

    const startDate = dateOnlyToUtcMidnight(dto.start_date);
    const endDate = dateOnlyToUtcMidnight(dto.end_date);
    if (endDate.getTime() < startDate.getTime()) {
      throw new BadRequestException(
        'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu',
      );
    }
    const daysCount =
      Math.round((endDate.getTime() - startDate.getTime()) / MS_PER_DAY) + 1;

    const account = await this.prisma.account.findUnique({
      where: { id: currentUser.id },
      include: { team: true },
    });
    if (!account) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    const useLeave = dto.use_leave === true;
    if (useLeave && (account.remainingLeaveDays ?? 0) <= 0) {
      throw new BadRequestException(
        'Bạn đã hết ngày phép — không tick "Dùng phép" được',
      );
    }

    // Người duyệt bước Leader: Leader ghi trên nhóm; nhóm chưa ghi Leader thì
    // mọi tài khoản vai trò Leader đang hoạt động trong nhóm (trừ chính người
    // gửi) — trước đây ô Leader của nhóm trống là bỏ qua Leader, lên thẳng
    // Admin dù nhóm có Leader (yêu cầu người dùng 2026-11-09).
    const leaderIds = await this.findTeamLeaderIds(account);
    const hasLeader = leaderIds.length > 0;
    const status = hasLeader ? 'pending_leader' : 'pending_admin';

    const created = await this.prisma.leaveRequest.create({
      data: {
        accountId: currentUser.id,
        recipientText: dto.recipient_text?.trim() || 'Ban Giám đốc / Quản lý',
        startDate,
        endDate,
        daysCount,
        reason: dto.reason.trim(),
        handoverTo: dto.handover_to.trim(),
        useLeave,
        status,
      },
      include: LEAVE_REQUEST_INCLUDE,
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'create',
      entityType: 'leave_request',
      entityId: created.id,
      newValue: `${dto.start_date} -> ${dto.end_date} (${daysCount} ngày, ${useLeave ? 'dùng phép' : 'nghỉ thường'})`,
    });

    if (hasLeader) {
      await this.notify(
        leaderIds,
        'leave_request_pending_leader',
        created.id,
        `${account.fullName} gửi đơn xin nghỉ phép ${daysCount} ngày, cần bạn duyệt`,
        currentUser,
      );
    } else {
      await this.notifyAdmins(
        created.id,
        `${account.fullName} gửi đơn xin nghỉ phép ${daysCount} ngày, cần bạn duyệt`,
        currentUser,
      );
    }

    return toLeaveRequestResponse(created);
  }

  private async findTeamLeaderIds(account: {
    id: string;
    teamId: string | null;
    team: { leaderId: string | null } | null;
  }): Promise<string[]> {
    if (!account.teamId) return [];
    if (account.team?.leaderId) {
      const leader = await this.prisma.account.findUnique({
        where: { id: account.team.leaderId },
        select: { status: true },
      });
      if (leader?.status === 'active') return [account.team.leaderId];
    }
    const leaders = await this.prisma.account.findMany({
      where: {
        teamId: account.teamId,
        role: 'leader',
        status: 'active',
        id: { not: account.id },
      },
      select: { id: true },
    });
    return leaders.map((l) => l.id);
  }

  /**
   * Mục yêu cầu người dùng: phạm vi xem — Sale/MKT chỉ đơn của chính mình;
   * Leader xem đơn của thành viên nhóm mình; Admin/Quản lý xem toàn bộ
   * (Quản lý CHỈ xem — không có quyền duyệt, khớp đúng nguyên văn yêu cầu
   * "leader duyệt xong... chuyển cho ADMIN duyệt tiếp", không nhắc Quản lý).
   */
  async list(
    query: ListLeaveRequestQueryDto,
    currentUser: AuthenticatedUser,
  ): Promise<LeaveRequestResponseDto[]> {
    const where: Prisma.LeaveRequestWhereInput = {};
    if (query.status_filter && query.status_filter !== 'all') {
      where.status = query.status_filter;
    }
    if (query.date_from || query.date_to) {
      where.createdAt = {
        gte: query.date_from ? new Date(query.date_from) : undefined,
        lte: query.date_to ? new Date(query.date_to) : undefined,
      };
    }

    const accountWhere: Prisma.AccountWhereInput = {};
    const scope = leaveScope(currentUser);
    if (scope === 'team') {
      const account = await this.prisma.account.findUnique({
        where: { id: currentUser.id },
      });
      accountWhere.teamId = account?.teamId ?? NO_MATCH_UUID;
    } else if (scope === 'own') {
      // Sale/MKT và vai trò khác (NV Đưa đón, Kế toán...) được cấp trang: chỉ
      // đơn của chính mình — trước đây vai trò khác bị 403 làm sập trang Chấm
      // công (2026-11-06).
      where.accountId = currentUser.id;
    }
    // Tab văn phòng đang xem (2026-11-12) — gộp với điều kiện nhóm, không ghi đè.
    if (query.office) accountWhere.office = query.office;
    if (Object.keys(accountWhere).length > 0) where.account = accountWhere;

    const requests = await this.prisma.leaveRequest.findMany({
      where,
      include: LEAVE_REQUEST_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    return requests.map(toLeaveRequestResponse);
  }

  async getById(
    id: string,
    currentUser: AuthenticatedUser,
  ): Promise<LeaveRequestResponseDto> {
    const request = await this.findOwnedOrScoped(id, currentUser);
    return toLeaveRequestResponse(request);
  }

  /** Mục yêu cầu người dùng: "leader duyệt xong sẽ hiện đã duyệt... chuyển cho admin duyệt tiếp". */
  async leaderDecide(
    id: string,
    dto: LeaveRequestDecisionDto,
    currentUser: AuthenticatedUser,
  ): Promise<LeaveRequestResponseDto> {
    if (!can(currentUser, 'leave.approve_team')) {
      throw new ForbiddenException('Bạn không có quyền duyệt bước này');
    }

    const request = await this.prisma.leaveRequest.findUnique({
      where: { id },
      include: { account: { include: { team: true } } },
    });
    if (!request) {
      throw new NotFoundException('Không tìm thấy đơn xin nghỉ phép');
    }
    if (request.status !== 'pending_leader') {
      throw new BadRequestException(
        'Đơn này không ở trạng thái chờ Leader duyệt',
      );
    }
    // Leader của nhóm; hoặc người được cấp quyền duyệt cấp 1 trong cùng nhóm
    // (không tự duyệt đơn của chính mình).
    const isTeamLeader = request.account.team?.leaderId === currentUser.id;
    const ownTeamId = isTeamLeader
      ? null
      : await findOwnTeamId(this.prisma, currentUser.id);
    const isGrantedSameTeam = Boolean(
      ownTeamId &&
      request.account.teamId === ownTeamId &&
      request.accountId !== currentUser.id,
    );
    if (!isTeamLeader && !isGrantedSameTeam) {
      throw new ForbiddenException(
        'Bạn chỉ được duyệt đơn của thành viên trong nhóm mình',
      );
    }

    const nextStatus =
      dto.decision === 'approved' ? 'pending_admin' : 'rejected';
    const updated = await this.updateIfStillPending(id, ['pending_leader'], {
      status: nextStatus,
      leaderDecision: dto.decision,
      leaderDecisionById: currentUser.id,
      leaderDecisionAt: new Date(),
      leaderNote: dto.note?.trim() || undefined,
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: dto.decision === 'approved' ? 'update' : 'reject',
      entityType: 'leave_request',
      entityId: id,
      fieldChanged: 'leader_decision',
      newValue: dto.decision,
    });

    if (dto.decision === 'approved') {
      await this.notifyAdmins(
        id,
        `Đơn xin nghỉ phép của ${request.account.fullName} đã qua Leader duyệt, cần bạn duyệt tiếp`,
        currentUser,
      );
    } else {
      await this.notify(
        [request.accountId],
        'leave_request_decided',
        id,
        `Đơn xin nghỉ phép của bạn đã bị Leader từ chối${dto.note ? `: ${dto.note.trim()}` : ''}`,
        currentUser,
      );
    }

    return toLeaveRequestResponse(updated);
  }

  /**
   * Xoá đơn — mặc định chỉ Admin (2026-11-09; quyền nhỏ leave.delete), mọi trạng thái.
   * Xoá hẳn (bảng không có cột xoá mềm): xoá kèm thông báo gắn đơn (khoá
   * ngoại), để lại dấu vết trong Nhật ký (người nộp, khoảng ngày, trạng thái).
   */
  async remove(id: string, currentUser: AuthenticatedUser): Promise<void> {
    if (!can(currentUser, 'leave.delete')) {
      throw new ForbiddenException('Bạn không có quyền xoá đơn xin nghỉ phép');
    }
    const request = await this.prisma.leaveRequest.findUnique({
      where: { id },
      include: { account: { select: { fullName: true } } },
    });
    if (!request) {
      throw new NotFoundException('Không tìm thấy đơn xin nghỉ phép');
    }

    // Xoá đơn đã duyệt → huỷ các ô chấm công còn ghi "theo đơn" trong khoảng
    // ngày của đơn (ô đã sửa tay giữ nguyên) và trả lại ngày phép cho ô NP
    // (user 2026-11-30).
    let clearedDays = 0;
    let refundedDays = 0;
    await this.prisma.$transaction(async (tx) => {
      if (request.status === 'approved') {
        await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${request.accountId}::uuid FOR UPDATE`;
        const where = {
          accountId: request.accountId,
          date: { gte: request.startDate, lte: request.endDate },
          note: LEAVE_ATTENDANCE_NOTE,
        };
        const cells = await tx.attendanceRecord.findMany({
          where,
          select: { status: true },
        });
        refundedDays = cells.filter((c) => c.status === 'paid_leave').length;
        clearedDays = cells.length;
        if (clearedDays > 0) {
          await tx.attendanceRecord.deleteMany({ where });
        }
        if (refundedDays > 0) {
          const acc = await tx.account.findUnique({
            where: { id: request.accountId },
            select: { remainingLeaveDays: true },
          });
          await tx.account.update({
            where: { id: request.accountId },
            data: {
              remainingLeaveDays: (acc?.remainingLeaveDays ?? 0) + refundedDays,
            },
          });
        }
      }
      await tx.notification.deleteMany({ where: { leaveRequestId: id } });
      await tx.leaveRequest.delete({ where: { id } });
    });

    const day = (d: Date) => d.toISOString().slice(0, 10);
    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'delete',
      entityType: 'leave_request',
      entityId: id,
      oldValue: `${request.account.fullName}: ${day(request.startDate)} -> ${day(request.endDate)} (${request.daysCount} ngày, ${request.status})`,
      newValue:
        clearedDays > 0
          ? `Huỷ ${clearedDays} ô chấm công theo đơn, trả lại ${refundedDays} ngày phép`
          : undefined,
    });
  }

  /**
   * Bước duyệt cuối — Admin và Quản lý (rà soát phân quyền 2026-10-30).
   * Admin/Quản lý duyệt tắt được cả đơn đang chờ Leader (không cần Leader
   * duyệt trước) — 1 lần duyệt là xong cả 2 bước.
   */
  async adminDecide(
    id: string,
    dto: LeaveRequestDecisionDto,
    currentUser: AuthenticatedUser,
  ): Promise<LeaveRequestResponseDto> {
    if (!can(currentUser, 'leave.approve_final')) {
      throw new ForbiddenException('Bạn không có quyền duyệt bước này');
    }

    const request = await this.prisma.leaveRequest.findUnique({
      where: { id },
      include: { account: true },
    });
    if (!request) {
      throw new NotFoundException('Không tìm thấy đơn xin nghỉ phép');
    }
    if (
      request.status !== 'pending_admin' &&
      request.status !== 'pending_leader'
    ) {
      throw new BadRequestException('Đơn này không còn ở trạng thái chờ duyệt');
    }

    const nextStatus = dto.decision === 'approved' ? 'approved' : 'rejected';
    const decisionData = {
      status: nextStatus,
      adminDecision: dto.decision,
      adminDecisionById: currentUser.id,
      adminDecisionAt: new Date(),
      adminNote: dto.note?.trim() || undefined,
    } as const;
    let updated: Awaited<ReturnType<typeof this.updateIfStillPending>>;
    let attendanceChanges: LeaveAttendanceChanges | null = null;
    if (dto.decision === 'approved') {
      // Đơn được duyệt → tự chấm công NP cho cả khoảng ngày nghỉ (yêu cầu
      // người dùng 2026-11-09). Cùng 1 transaction với việc đổi trạng thái:
      // lỗi giữa chừng thì cả hai cùng huỷ.
      const result = await this.prisma.$transaction(
        async (tx) => {
          const u = await this.updateIfStillPending(
            id,
            ['pending_admin', 'pending_leader'],
            decisionData,
            tx,
          );
          const changes = await this.applyApprovedLeaveToAttendance(
            tx,
            request,
            currentUser.id,
          );
          return { u, changes };
        },
        { timeout: 30000 },
      );
      updated = result.u;
      attendanceChanges = result.changes;
    } else {
      updated = await this.updateIfStillPending(
        id,
        ['pending_admin', 'pending_leader'],
        decisionData,
      );
    }
    if (attendanceChanges) {
      await this.auditLog.log({
        accountId: currentUser.id,
        actionType: 'update',
        entityType: 'attendance_record',
        entityId: request.accountId,
        fieldChanged: 'leave_request_auto',
        newValue: `Đơn nghỉ phép ${id}: ${attendanceChanges.npDays} ngày NP, ${attendanceChanges.unpaidDays} ngày N`,
      });
      if (attendanceChanges.oldBalance !== attendanceChanges.newBalance) {
        await this.auditLog.log({
          accountId: currentUser.id,
          actionType: 'update',
          entityType: 'account',
          entityId: request.accountId,
          fieldChanged: 'remaining_leave_days',
          oldValue: String(attendanceChanges.oldBalance),
          newValue: String(attendanceChanges.newBalance),
        });
      }
    }

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: dto.decision === 'approved' ? 'update' : 'reject',
      entityType: 'leave_request',
      entityId: id,
      fieldChanged: 'admin_decision',
      newValue: dto.decision,
    });

    await this.notify(
      [request.accountId],
      'leave_request_decided',
      id,
      dto.decision === 'approved'
        ? 'Đơn xin nghỉ phép của bạn đã được duyệt'
        : `Đơn xin nghỉ phép của bạn đã bị ${currentUser.role === 'manager' ? 'Quản lý' : 'Admin'} từ chối${dto.note ? `: ${dto.note.trim()}` : ''}`,
      currentUser,
    );

    return toLeaveRequestResponse(updated);
  }

  /**
   * Đơn được duyệt → tự chấm công cho MỌI ngày từ ngày bắt đầu đến ngày kết
   * thúc, kể cả Chủ nhật (yêu cầu người dùng 2026-11-09):
   * - Ghi đè ô đã có (✓, ½, L...) — đơn đã duyệt là chuẩn.
   * - Ô đã là NP sẵn → giữ, không trừ phép lần nữa.
   * - Còn phép → NP (trừ 1 ngày phép, giống tick tay); hết phép → N (nghỉ
   *   không phép) — khớp quy tắc "hết phép không tick được NP" ở bulkSave().
   * - Bỏ qua nhân viên Admin đã tắt "Chấm công" (không có dòng trên bảng).
   * - Đơn KHÔNG tick "Dùng phép" (2026-11-30) → mọi ngày chấm N; ô đang là NP
   *   đổi thành N và hoàn lại 1 ngày phép (giống bỏ NP tay).
   * Khoá hàng tài khoản (FOR UPDATE) như bulkSave() để không lệch số phép
   * khi có người đang lưu bảng chấm công cùng lúc.
   */
  private async applyApprovedLeaveToAttendance(
    tx: Prisma.TransactionClient,
    request: {
      accountId: string;
      startDate: Date;
      endDate: Date;
      useLeave: boolean;
    },
    actorId: string,
  ): Promise<LeaveAttendanceChanges | null> {
    await tx.$queryRaw`SELECT id FROM accounts WHERE id = ${request.accountId}::uuid FOR UPDATE`;
    const account = await tx.account.findUnique({
      where: { id: request.accountId },
      select: { remainingLeaveDays: true, attendanceTracked: true },
    });
    if (!account || !account.attendanceTracked) return null;

    const DAY_MS = 24 * 60 * 60 * 1000;
    const days: Date[] = [];
    for (
      let t = request.startDate.getTime();
      t <= request.endDate.getTime();
      t += DAY_MS
    ) {
      days.push(new Date(t));
    }
    const existing = await tx.attendanceRecord.findMany({
      where: { accountId: request.accountId, date: { in: days } },
      select: { date: true, status: true },
    });
    const statusByDay = new Map(
      existing.map((r) => [r.date.getTime(), r.status]),
    );

    const oldBalance = account.remainingLeaveDays ?? 0;
    let balance = oldBalance;
    let npDays = 0;
    let unpaidDays = 0;
    for (const day of days) {
      const current = statusByDay.get(day.getTime());
      let status: 'paid_leave' | 'unpaid_leave';
      if (request.useLeave) {
        if (current === 'paid_leave') {
          npDays += 1;
          continue;
        }
        status = balance > 0 ? 'paid_leave' : 'unpaid_leave';
        if (status === 'paid_leave') balance -= 1;
      } else {
        status = 'unpaid_leave';
        if (current === 'paid_leave') balance += 1;
      }
      if (status === 'paid_leave') npDays += 1;
      else unpaidDays += 1;
      await tx.attendanceRecord.upsert({
        where: { accountId_date: { accountId: request.accountId, date: day } },
        create: {
          accountId: request.accountId,
          date: day,
          status,
          note: LEAVE_ATTENDANCE_NOTE,
          createdById: actorId,
          updatedById: actorId,
        },
        update: {
          status,
          note: LEAVE_ATTENDANCE_NOTE,
          updatedById: actorId,
        },
      });
    }
    if (balance !== oldBalance) {
      await tx.account.update({
        where: { id: request.accountId },
        data: { remainingLeaveDays: balance },
      });
    }
    return { npDays, unpaidDays, oldBalance, newBalance: balance };
  }

  /**
   * Rà soát 2026-10-30 (M1): kiểm trạng thái rồi mới ghi là hai bước rời nhau —
   * hai người duyệt cùng lúc sẽ ghi đè quyết định của nhau. Đưa điều kiện trạng
   * thái vào chính câu UPDATE; người đến sau (không khớp, Prisma P2025) nhận 409.
   */
  private async updateIfStillPending(
    id: string,
    allowedStatuses: Array<'pending_leader' | 'pending_admin'>,
    data: Prisma.LeaveRequestUncheckedUpdateInput,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    try {
      return await db.leaveRequest.update({
        where: { id, status: { in: allowedStatuses } },
        data,
        include: LEAVE_REQUEST_INCLUDE,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new ConflictException(
          'Đơn này vừa được người khác xử lý — vui lòng tải lại',
        );
      }
      throw error;
    }
  }

  private async findOwnedOrScoped(id: string, currentUser: AuthenticatedUser) {
    const request = await this.prisma.leaveRequest.findUnique({
      where: { id },
      include: LEAVE_REQUEST_INCLUDE,
    });
    if (!request) {
      throw new NotFoundException('Không tìm thấy đơn xin nghỉ phép');
    }

    const scope = leaveScope(currentUser);
    if (scope === 'own') {
      // Không có quyền duyệt: chỉ đơn của chính mình (2026-11-06).
      if (request.accountId !== currentUser.id) {
        throw new ForbiddenException('Bạn chỉ được xem đơn của chính mình');
      }
    } else if (scope === 'team' && request.accountId !== currentUser.id) {
      const [leaderAccount, requestAccount] = await Promise.all([
        this.prisma.account.findUnique({ where: { id: currentUser.id } }),
        this.prisma.account.findUnique({ where: { id: request.accountId } }),
      ]);
      if (
        !leaderAccount?.teamId ||
        requestAccount?.teamId !== leaderAccount.teamId
      ) {
        throw new ForbiddenException(
          'Bạn chỉ được xem đơn của thành viên trong nhóm mình',
        );
      }
    }

    return request;
  }

  private async notifyAdmins(
    leaveRequestId: string,
    content: string,
    currentUser: AuthenticatedUser,
  ): Promise<void> {
    const admins = await this.prisma.account.findMany({
      // Quản lý cũng duyệt bước cuối → nhận thông báo cùng Admin.
      where: { role: { in: ['admin', 'manager'] }, status: 'active' },
      select: { id: true },
    });
    await this.notify(
      admins.map((a) => a.id),
      'leave_request_pending_admin',
      leaveRequestId,
      content,
      currentUser,
    );
  }

  private async notify(
    accountIds: string[],
    type:
      | 'leave_request_pending_leader'
      | 'leave_request_pending_admin'
      | 'leave_request_decided',
    leaveRequestId: string,
    content: string,
    currentUser: AuthenticatedUser,
  ): Promise<void> {
    if (accountIds.length === 0) return;
    try {
      const now = new Date();
      const senderId = currentUser.id;
      await this.prisma.notification.createMany({
        data: accountIds.map((accountId) => ({
          accountId,
          leaveRequestId,
          type,
          channel: 'in_app' as const,
          content,
          senderId,
          scheduledAt: now,
          sentAt: now,
          status: 'sent' as const,
        })),
      });

      // createMany() không trả lại các dòng vừa tạo — truy vấn lại đúng lô
      // vừa ghi bằng (leaveRequestId, type, scheduledAt) — đủ định danh (1
      // bước duyệt chỉ kích hoạt notify() đúng 1 lần cho đúng type đó).
      const created = await this.prisma.notification.findMany({
        where: {
          accountId: { in: accountIds },
          leaveRequestId,
          type,
          scheduledAt: now,
        },
        include: {
          sender: {
            select: { id: true, fullName: true, role: true, avatarUrl: true },
          },
        },
      });
      for (const notification of created) {
        this.realtime.emitNotificationCreated(
          toNotificationResponse(notification),
          currentUser,
        );
      }
    } catch (error) {
      this.logger.error(
        `Gửi thông báo đơn xin nghỉ phép thất bại (leave_request=${leaveRequestId})`,
        error as Error,
      );
    }
  }
}

/** Phân quyền chi tiết (2026-11-07): phạm vi xem đơn nghỉ phép theo quyền duyệt. */
function leaveScope(user: AuthenticatedUser): 'all' | 'team' | 'own' {
  if (can(user, 'leave.approve_final')) return 'all';
  if (can(user, 'leave.approve_team')) return 'team';
  return 'own';
}
