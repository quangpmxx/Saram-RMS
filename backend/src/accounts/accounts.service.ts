import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { hashPassword } from '../common/utils/password.util';
import { PaginatedResult } from '../common/interfaces/paginated-result.interface';
import {
  AccountResponseDto,
  toAccountResponse,
} from './dto/account-response.dto';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { ListAccountsQueryDto } from './dto/list-accounts-query.dto';
import { RealtimeService } from '../realtime/realtime.service';

const TEAM_SELECT = { id: true, name: true } as const;

/** Vai trò bắt buộc phải thuộc 1 nhóm — Mục 2.2, docs/11-database-design.md. */
const ROLES_REQUIRING_TEAM = new Set(['leader', 'sale', 'sup_leader']);

/** Không ai được tự khóa/xóa tài khoản đang đăng nhập (yêu cầu người dùng 2026-10-30). */
const SELF_DEACTIVATE_MESSAGE =
  'Không thể vô hiệu hóa tài khoản đang đăng nhập của chính bạn';
const SELF_DELETE_MESSAGE =
  'Không thể xóa tài khoản đang đăng nhập của chính bạn';

/** Số câu hỏi Trợ lý AI mỗi ngày mặc định cho tài khoản mới (trừ Admin). */
export const DEFAULT_AI_DAILY_LIMIT = 30;

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly auditLog: AuditLogService,
    private readonly realtime: RealtimeService,
  ) {}

  async list(
    query: ListAccountsQueryDto,
  ): Promise<PaginatedResult<AccountResponseDto>> {
    const where: Prisma.AccountWhereInput = {
      role: query.role,
      teamId: query.team_id,
      status: query.status,
      // Tài khoản Admin đã xoá — ẩn hẳn (2026-11-09).
      deletedAt: null,
    };

    const [total, accounts] = await this.prisma.$transaction([
      this.prisma.account.count({ where }),
      this.prisma.account.findMany({
        where,
        include: { team: { select: TEAM_SELECT } },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.page_size,
        take: query.page_size,
      }),
    ]);

    return {
      total,
      page: query.page,
      page_size: query.page_size,
      items: accounts.map(toAccountResponse),
    };
  }

  async findOne(id: string): Promise<AccountResponseDto> {
    const account = await this.prisma.account.findUnique({
      where: { id },
      include: { team: { select: TEAM_SELECT } },
    });

    if (!account || account.deletedAt) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    return toAccountResponse(account);
  }

  async create(
    dto: CreateAccountDto,
    createdById: string,
  ): Promise<AccountResponseDto> {
    const requiresTeam = ROLES_REQUIRING_TEAM.has(dto.role);
    if (requiresTeam && !dto.team_id) {
      throw new UnprocessableEntityException(
        'Vai trò leader/sale bắt buộc phải thuộc 1 nhóm (team_id)',
      );
    }

    // Mục 2.2, tài liệu 11: team_id chỉ áp dụng cho leader/sale, NULL với admin/manager/mkt.
    const teamId = requiresTeam ? dto.team_id! : undefined;

    if (teamId) {
      await this.assertTeamExists(teamId);
    }

    const defaultPassword = this.configService.get<string>(
      'DEFAULT_PASSWORD',
      '123456',
    );
    const passwordHash = await hashPassword(defaultPassword);

    try {
      const account = await this.prisma.account.create({
        data: {
          fullName: dto.full_name,
          username: dto.username,
          passwordHash,
          mustChangePassword: true,
          role: dto.role,
          teamId,
          createdById,
          // Trợ lý AI: mặc định 30 câu hỏi/ngày, Admin không giới hạn (user 2026-11-25); sửa ở Sửa tài khoản.
          aiDailyLimit: dto.role === 'admin' ? null : DEFAULT_AI_DAILY_LIMIT,
        },
        include: { team: { select: TEAM_SELECT } },
      });

      await this.auditLog.log({
        accountId: createdById,
        actionType: 'create',
        entityType: 'account',
        entityId: account.id,
        newValue: `username=${account.username}, role=${account.role}`,
      });

      return toAccountResponse(account);
    } catch (error) {
      throw this.mapKnownError(error);
    }
  }

  async update(
    id: string,
    dto: UpdateAccountDto,
    actorId: string,
  ): Promise<AccountResponseDto> {
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    if (id === actorId && dto.status === 'inactive') {
      throw new UnprocessableEntityException(SELF_DEACTIVATE_MESSAGE);
    }

    if (dto.team_id) {
      await this.assertTeamExists(dto.team_id);
    }
    if (dto.recruitment_team_id) {
      await this.assertTeamExists(dto.recruitment_team_id);
    }

    // Đổi vai trò (yêu cầu người dùng 2026-11-07): chỉ Admin (người được cấp
    // trang Quản lý tài khoản không tự nâng mình/người khác lên Admin được),
    // không đổi vai trò của chính mình (tránh Admin tự khoá mình).
    const roleChanged = dto.role !== undefined && dto.role !== existing.role;
    let teamIdForRole: string | null | undefined = undefined;
    if (roleChanged) {
      const actor = await this.prisma.account.findUnique({
        where: { id: actorId },
        select: { role: true },
      });
      if (actor?.role !== 'admin') {
        throw new ForbiddenException('Chỉ Admin được đổi vai trò tài khoản');
      }
      if (id === actorId) {
        throw new UnprocessableEntityException(
          'Không thể đổi vai trò của chính bạn',
        );
      }
      const nextTeamId =
        dto.team_id === undefined ? existing.teamId : dto.team_id;
      if (ROLES_REQUIRING_TEAM.has(dto.role!)) {
        if (!nextTeamId) {
          throw new UnprocessableEntityException(
            'Vai trò Leader/Sale/Sub Leader bắt buộc phải thuộc 1 nhóm — chọn nhóm trước',
          );
        }
      } else {
        // Vai trò không thuộc nhóm (Admin/Quản lý/MKT...) → bỏ nhóm, khớp create().
        teamIdForRole = null;
      }
    }

    // Dự án phụ — nâng cấp toàn diện (2026-07-24, yêu cầu trực tiếp người
    // dùng): cho phép Admin sửa `username` — bọc try/catch để bắt trùng tên
    // đăng nhập với tài khoản khác (unique constraint, P2002) → 409 thân
    // thiện thay vì lỗi 500 (khớp cách create() đã xử lý).
    let account: Prisma.AccountGetPayload<{
      include: { team: { select: { id: true; name: true } } };
    }>;
    try {
      account = await this.prisma.account.update({
        where: { id },
        data: {
          fullName: dto.full_name,
          nickname: dto.nickname,
          username: dto.username,
          teamId:
            teamIdForRole !== undefined
              ? teamIdForRole
              : dto.team_id === undefined
                ? undefined
                : dto.team_id,
          recruitmentTeamId: dto.recruitment_team_id,
          status: dto.status,
          attendanceTracked: dto.attendance_tracked,
          resignedOn:
            dto.resigned_on === undefined
              ? undefined
              : dto.resigned_on === null
                ? null
                : new Date(dto.resigned_on),
          aiDailyLimit: dto.ai_daily_limit,
          office: dto.office,
          role: roleChanged ? dto.role : undefined,
          dateOfBirth:
            dto.date_of_birth === undefined
              ? undefined
              : dto.date_of_birth === null
                ? null
                : new Date(dto.date_of_birth),
          hireDate:
            dto.hire_date === undefined
              ? undefined
              : dto.hire_date === null
                ? null
                : new Date(dto.hire_date),
          personalPhone: dto.personal_phone,
          personalEmail: dto.personal_email,
          remainingLeaveDays: dto.remaining_leave_days,
          citizenId: dto.citizen_id,
          bankAccountNumber: dto.bank_account_number,
        },
        include: { team: { select: TEAM_SELECT } },
      });
    } catch (error) {
      throw this.mapKnownError(error);
    }

    // Không còn là Leader → gỡ khỏi vị trí Leader của nhóm (nhóm phải có Leader là vai trò Leader).
    if (roleChanged && existing.role === 'leader') {
      await this.prisma.team.updateMany({
        where: { leaderId: id },
        data: { leaderId: null },
      });
    }

    await this.logFieldChanges(actorId, id, existing, dto);
    if (roleChanged) {
      await this.auditLog.log({
        accountId: actorId,
        actionType: 'update',
        entityType: 'account',
        entityId: id,
        fieldChanged: 'role',
        oldValue: existing.role,
        newValue: account.role,
      });
    }
    // Bị khoá, đổi nhóm hoặc đổi vai trò → ngắt realtime để không nhận sự kiện phạm vi cũ.
    if (
      roleChanged ||
      account.status !== existing.status ||
      account.teamId !== existing.teamId
    ) {
      this.realtime.disconnectAccount(id);
    }

    return toAccountResponse(account);
  }

  /** Xóa mềm — chuyển status = inactive (Mục 5, docs/11-database-design.md). */
  async deactivate(id: string, actorId: string): Promise<void> {
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    if (id === actorId) {
      throw new UnprocessableEntityException(SELF_DEACTIVATE_MESSAGE);
    }

    await this.prisma.account.update({
      where: { id },
      data: { status: 'inactive' },
    });
    this.realtime.disconnectAccount(id);

    await this.auditLog.log({
      accountId: actorId,
      actionType: 'delete',
      entityType: 'account',
      entityId: id,
      fieldChanged: 'status',
      oldValue: existing.status,
      newValue: 'inactive',
    });
  }

  /**
   * Xóa vĩnh viễn (yêu cầu trực tiếp người dùng, 2026-07-15) — KHÁC
   * deactivate() ở trên: xóa hẳn khỏi database, không phải khóa tài khoản.
   * CHỈ cho phép khi tài khoản CHƯA có bất kỳ dữ liệu liên quan nào (chấm
   * công, báo cáo, data ứng viên, nhật ký...) — dựa thẳng vào ràng buộc
   * khóa ngoại thật của DB (bắt lỗi P2003) thay vì tự liệt kê từng bảng một
   * (Account có > 20 quan hệ khác nhau trong toàn hệ thống, dễ sót nếu tự
   * kiểm — để chính DB làm nguồn xác thực). Nếu bị chặn, hướng dẫn dùng
   * "Vô hiệu hóa" thay thế (không mất lịch sử thật).
   */
  async deletePermanently(id: string, actorId: string): Promise<void> {
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    if (id === actorId) {
      throw new UnprocessableEntityException(SELF_DELETE_MESSAGE);
    }

    try {
      await this.prisma.account.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2003'
      ) {
        throw new ConflictException(
          'Không thể xóa vĩnh viễn — tài khoản này đã có dữ liệu liên quan trong hệ thống (chấm công, báo cáo, data ứng viên, nhật ký...). Vui lòng dùng chức năng "Vô hiệu hóa" thay thế.',
        );
      }
      throw error;
    }

    this.realtime.disconnectAccount(id);

    await this.auditLog.log({
      accountId: actorId,
      actionType: 'delete',
      entityType: 'account',
      entityId: id,
      oldValue: `${existing.username} (${existing.fullName}) — xóa vĩnh viễn`,
    });
  }

  /**
   * Xoá tài khoản đã vô hiệu hoá — CHỈ Admin (yêu cầu người dùng 2026-11-09).
   * KHÁC deletePermanently(): không xoá dòng trong DB (lịch sử ghi chú/nhật
   * ký/đưa đón/doanh số vẫn giữ và vẫn hiện tên) — chỉ đặt deleted_at để ẩn
   * khỏi danh sách tài khoản, không sửa/bật lại được. Trong 1 transaction:
   * - Data đang được giao (assigned_to) → bỏ người phụ trách, giữ nhóm →
   *   về "Chờ phân chia".
   * - Lượt giao Kho chăm sóc đang mở → đóng (lý do "thu hồi") → data trở về
   *   Kho, ai trong nhóm cũng nhận lại được.
   * - Gỡ giữ số / khoá "đang ở trong data" / vị trí Leader nhóm của người đó.
   */
  async removeInactive(
    id: string,
    actor: { id: string; role: string },
  ): Promise<{ released_leads: number; released_care: number }> {
    if (actor.role !== 'admin') {
      throw new ForbiddenException('Chỉ Admin được xoá tài khoản');
    }
    if (id === actor.id) {
      throw new UnprocessableEntityException(SELF_DELETE_MESSAGE);
    }
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }
    if (existing.status !== 'inactive') {
      throw new UnprocessableEntityException(
        'Chỉ xoá được tài khoản đã vô hiệu hoá — hãy vô hiệu hoá trước',
      );
    }

    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const assignedLeads = await tx.lead.findMany({
        where: { assignedToId: id, deletedAt: null },
        select: { id: true },
      });
      if (assignedLeads.length > 0) {
        await tx.lead.updateMany({
          where: { id: { in: assignedLeads.map((l) => l.id) } },
          data: { assignedToId: null },
        });
        await tx.auditLog.createMany({
          data: assignedLeads.map((l) => ({
            accountId: actor.id,
            actionType: 'update' as const,
            entityType: 'lead',
            entityId: l.id,
            fieldChanged: 'assigned_to',
            oldValue: existing.fullName,
            newValue: null,
          })),
        });
      }

      const openCare = await tx.careAssignment.findMany({
        where: { assigneeId: id, endedAt: null },
        select: { id: true },
      });
      if (openCare.length > 0) {
        await tx.careAssignment.updateMany({
          where: { id: { in: openCare.map((c) => c.id) } },
          data: { endedAt: now, endedById: actor.id, endReason: 'revoked' },
        });
        await tx.auditLog.createMany({
          data: openCare.map((c) => ({
            accountId: actor.id,
            actionType: 'update' as const,
            entityType: 'care_assignment',
            entityId: c.id,
            fieldChanged: 'end_reason',
            newValue: 'revoked',
          })),
        });
      }

      await tx.lead.updateMany({
        where: { heldById: id },
        data: { isHeld: false, heldById: null, heldAt: null },
      });
      await tx.lead.updateMany({
        where: { carePoolLockedById: id },
        data: { carePoolLockedById: null, carePoolLockedAt: null },
      });
      await tx.team.updateMany({
        where: { leaderId: id },
        data: { leaderId: null },
      });
      await tx.account.update({
        where: { id },
        data: { deletedAt: now },
      });
      await tx.auditLog.create({
        data: {
          accountId: actor.id,
          actionType: 'delete',
          entityType: 'account',
          entityId: id,
          fieldChanged: 'deleted_at',
          oldValue: `${existing.username} (${existing.fullName})`,
          newValue: `${now.toISOString()} — trả ${assignedLeads.length} data về Chờ phân chia, ${openCare.length} data về Kho chăm sóc`,
        },
      });
      return {
        released_leads: assignedLeads.length,
        released_care: openCare.length,
      };
    });

    this.realtime.disconnectAccount(id);
    return result;
  }

  /** Reset mật khẩu về mặc định — chỉ Admin (Mục 8, docs/09-business-specification.md). */
  async resetPassword(id: string, actorId: string): Promise<void> {
    const existing = await this.prisma.account.findUnique({ where: { id } });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Không tìm thấy tài khoản');
    }

    const defaultPassword = this.configService.get<string>(
      'DEFAULT_PASSWORD',
      '123456',
    );
    const passwordHash = await hashPassword(defaultPassword);

    // Đặt lại về mật khẩu mặc định → bắt đổi ở lần đăng nhập tới.
    await this.prisma.account.update({
      where: { id },
      data: { passwordHash, mustChangePassword: true },
    });

    await this.auditLog.log({
      accountId: actorId,
      actionType: 'reset_password',
      entityType: 'account',
      entityId: id,
    });
  }

  private async assertTeamExists(teamId: string): Promise<void> {
    const team = await this.prisma.team.findUnique({ where: { id: teamId } });
    if (!team) {
      throw new NotFoundException(
        'Không tìm thấy nhóm (team_id không tồn tại)',
      );
    }
  }

  private async logFieldChanges(
    actorId: string,
    entityId: string,
    before: {
      fullName: string;
      nickname: string | null;
      username: string;
      teamId: string | null;
      recruitmentTeamId: string | null;
      status: string;
      attendanceTracked: boolean;
      resignedOn: Date | null;
      aiDailyLimit: number | null;
      office: string;
      dateOfBirth: Date | null;
      hireDate: Date | null;
      personalPhone: string | null;
      personalEmail: string | null;
      remainingLeaveDays: number | null;
      citizenId: string | null;
      bankAccountNumber: string | null;
    },
    dto: UpdateAccountDto,
  ): Promise<void> {
    const changes: Array<{
      field: string;
      oldValue: string | null;
      newValue: string | null;
    }> = [];

    if (dto.full_name !== undefined && dto.full_name !== before.fullName) {
      changes.push({
        field: 'full_name',
        oldValue: before.fullName,
        newValue: dto.full_name,
      });
    }
    if (dto.nickname !== undefined && dto.nickname !== before.nickname) {
      changes.push({
        field: 'nickname',
        oldValue: before.nickname,
        newValue: dto.nickname,
      });
    }
    if (dto.username !== undefined && dto.username !== before.username) {
      changes.push({
        field: 'username',
        oldValue: before.username,
        newValue: dto.username,
      });
    }
    if (dto.team_id !== undefined && dto.team_id !== before.teamId) {
      changes.push({
        field: 'team_id',
        oldValue: before.teamId,
        newValue: dto.team_id,
      });
    }
    if (
      dto.recruitment_team_id !== undefined &&
      dto.recruitment_team_id !== before.recruitmentTeamId
    ) {
      changes.push({
        field: 'recruitment_team_id',
        oldValue: before.recruitmentTeamId,
        newValue: dto.recruitment_team_id,
      });
    }
    if (
      dto.attendance_tracked !== undefined &&
      dto.attendance_tracked !== before.attendanceTracked
    ) {
      changes.push({
        field: 'attendance_tracked',
        oldValue: String(before.attendanceTracked),
        newValue: String(dto.attendance_tracked),
      });
    }
    const beforeResignedOn =
      before.resignedOn?.toISOString().slice(0, 10) ?? null;
    if (
      dto.resigned_on !== undefined &&
      dto.resigned_on !== beforeResignedOn
    ) {
      changes.push({
        field: 'resigned_on',
        oldValue: beforeResignedOn,
        newValue: dto.resigned_on,
      });
    }
    if (
      dto.ai_daily_limit !== undefined &&
      dto.ai_daily_limit !== before.aiDailyLimit
    ) {
      changes.push({
        field: 'ai_daily_limit',
        oldValue: String(before.aiDailyLimit ?? 'không giới hạn'),
        newValue: String(dto.ai_daily_limit ?? 'không giới hạn'),
      });
    }
    if (dto.office !== undefined && dto.office !== before.office) {
      changes.push({
        field: 'office',
        oldValue: before.office,
        newValue: dto.office,
      });
    }
    if (dto.status !== undefined && dto.status !== before.status) {
      changes.push({
        field: 'status',
        oldValue: before.status,
        newValue: dto.status,
      });
    }
    const beforeDob = before.dateOfBirth?.toISOString().slice(0, 10) ?? null;
    if (dto.date_of_birth !== undefined && dto.date_of_birth !== beforeDob) {
      changes.push({
        field: 'date_of_birth',
        oldValue: beforeDob,
        newValue: dto.date_of_birth,
      });
    }
    const beforeHireDate = before.hireDate?.toISOString().slice(0, 10) ?? null;
    if (dto.hire_date !== undefined && dto.hire_date !== beforeHireDate) {
      changes.push({
        field: 'hire_date',
        oldValue: beforeHireDate,
        newValue: dto.hire_date,
      });
    }
    if (
      dto.personal_phone !== undefined &&
      dto.personal_phone !== before.personalPhone
    ) {
      changes.push({
        field: 'personal_phone',
        oldValue: before.personalPhone,
        newValue: dto.personal_phone,
      });
    }
    if (
      dto.personal_email !== undefined &&
      dto.personal_email !== before.personalEmail
    ) {
      changes.push({
        field: 'personal_email',
        oldValue: before.personalEmail,
        newValue: dto.personal_email,
      });
    }
    if (
      dto.remaining_leave_days !== undefined &&
      dto.remaining_leave_days !== before.remainingLeaveDays
    ) {
      changes.push({
        field: 'remaining_leave_days',
        oldValue:
          before.remainingLeaveDays === null
            ? null
            : String(before.remainingLeaveDays),
        newValue:
          dto.remaining_leave_days === null
            ? null
            : String(dto.remaining_leave_days),
      });
    }
    if (dto.citizen_id !== undefined && dto.citizen_id !== before.citizenId) {
      changes.push({
        field: 'citizen_id',
        oldValue: before.citizenId,
        newValue: dto.citizen_id,
      });
    }
    if (
      dto.bank_account_number !== undefined &&
      dto.bank_account_number !== before.bankAccountNumber
    ) {
      changes.push({
        field: 'bank_account_number',
        oldValue: before.bankAccountNumber,
        newValue: dto.bank_account_number,
      });
    }

    for (const change of changes) {
      await this.auditLog.log({
        accountId: actorId,
        actionType: 'update',
        entityType: 'account',
        entityId,
        fieldChanged: change.field,
        oldValue: change.oldValue ?? undefined,
        newValue: change.newValue ?? undefined,
      });
    }
  }

  private mapKnownError(error: unknown): Error {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException('Tên đăng nhập đã tồn tại');
    }
    return error as Error;
  }
}
