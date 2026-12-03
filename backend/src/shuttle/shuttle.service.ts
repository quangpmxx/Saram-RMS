import type { AccountRole } from '../../generated/prisma/enums';
import { RECRUITER_ROLES } from '../common/utils/sale-roles';

/** Thứ tự trong 1 nhóm ở ô chọn Sale: Leader → Sub Leader → Sale. */
const IN_TEAM_ORDER: Partial<Record<AccountRole, number>> = {
  leader: 0,
  sup_leader: 1,
  sale: 2,
};
import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { RealtimeService } from '../realtime/realtime.service';
import { ModulePermissionService } from '../module-permission/module-permission.service';
import { toNotificationResponse } from '../notification/dto/notification-response.dto';
import { PaginatedResult } from '../common/interfaces/paginated-result.interface';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import { CreateShuttleDto } from './dto/create-shuttle.dto';
import { UpdateShuttleDto } from './dto/update-shuttle.dto';
import { ReorderShuttleDto } from './dto/reorder-shuttle.dto';
import {
  ListShuttleQueryDto,
  type ShuttleSort,
} from './dto/list-shuttle-query.dto';
import type { SortOrder } from '../common/utils/sort-order.util';
import {
  CreateShuttleOptionDto,
  isLockedShuttleOption,
} from './dto/create-shuttle-option.dto';
import { UpdateShuttleOptionDto } from './dto/update-shuttle-option.dto';
import {
  ShuttleOptionItemDto,
  ShuttleOptionsResponseDto,
  toShuttleOptionItem,
} from './dto/shuttle-options-response.dto';
import { AccountOptionItemDto } from './dto/sale-account-response.dto';
import {
  SHUTTLE_INCLUDE,
  ShuttleResponseDto,
  ShuttleWithRelations,
  toShuttleResponse,
} from './dto/shuttle-response.dto';
import { ROLE_LABEL } from '../common/constants/role-label';

/** notifications.meta của loại shuttle_update — frontend dựng câu + tô màu nhãn theo color_key. */
export interface ShuttleNoticeDto {
  record_id: string;
  kind: 'created' | 'status' | 'interview_result';
  worker_name: string;
  company_name: string | null;
  actor_name: string;
  actor_role: string;
  /** Giá trị Tình trạng/Kết quả mới (kind khác 'created'). */
  value: string | null;
  color_key: string | null;
  text_color_key: string | null;
}

const OPTION_FIELDS = [
  'area',
  'type',
  'sale',
  'driver',
  'contractor',
  'status',
  'interview_result',
  'interview_time',
  'lead_source',
] as const;
type OptionField = (typeof OPTION_FIELDS)[number];

/**
 * Dự án phụ — nâng cấp toàn diện: "Danh sách đưa đón" — module ĐỘC LẬP, nhập
 * tay tự do, không liên kết Lead/module nghiệp vụ khác (yêu cầu trực tiếp
 * người dùng). Mọi vai trò đã đăng nhập đều được xem/thêm/sửa/xóa tự do —
 * không giới hạn theo nhóm/người phụ trách (khớp @Roles() bỏ trống ở
 * controller).
 */
/**
 * Thứ tự Danh sách đưa đón khi bấm tiêu đề Ngày/STT/Giờ PV (yêu cầu người
 * dùng 2026-10-30). Các dòng luôn gom theo ngày (STT đánh riêng từng ngày):
 * - Ngày: đổi chiều ngày, trong ngày giữ thứ tự mặc định.
 * - STT giảm dần: ngày mới nhất trước, trong ngày đảo ngược thứ tự.
 * - Giờ PV: ngày mới nhất trước, trong ngày theo giờ PV (giờ trống cuối).
 */
function shuttleOrderBy(
  sort: ShuttleSort | undefined,
  order: SortOrder = 'asc',
): Prisma.ShuttleRecordOrderByWithRelationInput[] {
  // Trong 1 ngày: thứ tự kéo thả (sortOrder) trước; dòng chưa sắp (NULL) đứng
  // đầu ngày, mới nhất trước — như trước khi có kéo thả (2026-11-10).
  const newestInDay: Prisma.ShuttleRecordOrderByWithRelationInput[] = [
    { sortOrder: { sort: 'asc', nulls: 'first' } },
    { createdAt: 'desc' },
    { id: 'desc' },
  ];
  if (sort === 'date') return [{ date: order }, ...newestInDay];
  if (sort === 'interview_time') {
    return [
      { date: 'desc' },
      { interviewTime: { sort: order, nulls: 'last' } },
      ...newestInDay,
    ];
  }
  if (sort === 'stt' && order === 'desc') {
    return [
      { date: 'desc' },
      { sortOrder: { sort: 'desc', nulls: 'last' } },
      { createdAt: 'asc' },
      { id: 'asc' },
    ];
  }
  return [{ date: 'desc' }, ...newestInDay];
}

@Injectable()
export class ShuttleService {
  private readonly logger = new Logger(ShuttleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
    private readonly realtime: RealtimeService,
    // forwardRef: module-registry → ShuttleController → ShuttleService →
    // ModulePermissionService → module-registry là vòng import.
    @Inject(forwardRef(() => ModulePermissionService))
    private readonly modulePermission: ModulePermissionService,
  ) {}

  async list(query: ListShuttleQueryDto): Promise<
    PaginatedResult<ShuttleResponseDto> & {
      /**
       * Cột STT đánh số riêng theo từng ngày (yêu cầu người dùng 2026-10-28):
       * số dòng CÙNG NGÀY với dòng đầu trang đã nằm ở các trang trước — để
       * STT của ngày đó nối tiếp đúng thay vì bắt đầu lại từ 1 khi sang trang.
       */
      first_day_offset: number;
      /**
       * Chỉ có khi STT giảm dần (`sort=stt&order=desc`): tổng số dòng của
       * từng ngày có mặt trên trang ("YYYY-MM-DD" → số dòng), để đánh STT
       * đếm ngược từ số lớn nhất của ngày.
       */
      day_counts?: Record<string, number>;
    }
  > {
    // Bỏ qua dòng đã xoá mềm (rà soát 2026-10-30).
    const where: Prisma.ShuttleRecordWhereInput = { deletedAt: null };

    if (query.keyword) {
      where.OR = [
        { fullName: { contains: query.keyword, mode: 'insensitive' } },
        { phoneNumber: { contains: query.keyword, mode: 'insensitive' } },
      ];
    }
    if (query.date_from || query.date_to) {
      where.date = {
        gte: query.date_from ? new Date(query.date_from) : undefined,
        lte: query.date_to ? new Date(query.date_to) : undefined,
      };
    }
    if (query.company_id) where.companyId = query.company_id;
    if (query.type) where.type = query.type;
    if (query.sale_user_id) where.saleUserId = query.sale_user_id;
    if (query.driver_user_id) where.driverUserId = query.driver_user_id;
    if (query.status) where.status = query.status;
    if (query.interview_result) where.interviewResult = query.interview_result;

    const [total, records] = await this.prisma.$transaction([
      this.prisma.shuttleRecord.count({ where }),
      this.prisma.shuttleRecord.findMany({
        where,
        include: SHUTTLE_INCLUDE,
        orderBy: shuttleOrderBy(query.sort, query.order),
        skip: (query.page - 1) * query.page_size,
        take: query.page_size,
      }),
    ]);

    // Các dòng luôn gom theo ngày → chỉ ngày của dòng đầu trang mới có thể
    // bị chia sang trang trước: offset = số dòng đã bỏ qua − số dòng của các
    // ngày đứng trước (mới hơn khi ngày giảm dần, cũ hơn khi tăng dần).
    const dateOrder = query.sort === 'date' ? (query.order ?? 'asc') : 'desc';
    let firstDayOffset = 0;
    const skipped = (query.page - 1) * query.page_size;
    if (skipped > 0 && records.length > 0) {
      const earlierDays = await this.prisma.shuttleRecord.count({
        where: {
          AND: [
            where,
            {
              date:
                dateOrder === 'desc'
                  ? { gt: records[0].date }
                  : { lt: records[0].date },
            },
          ],
        },
      });
      firstDayOffset = Math.max(0, skipped - earlierDays);
    }

    let dayCounts: Record<string, number> | undefined;
    if (query.sort === 'stt' && query.order === 'desc' && records.length) {
      const groups = await this.prisma.shuttleRecord.groupBy({
        by: ['date'],
        where: {
          AND: [where, { date: { in: records.map((r) => r.date) } }],
        },
        _count: { _all: true },
      });
      dayCounts = Object.fromEntries(
        groups.map((g) => [g.date.toISOString().slice(0, 10), g._count._all]),
      );
    }

    return {
      total,
      page: query.page,
      page_size: query.page_size,
      first_day_offset: firstDayOffset,
      ...(dayCounts ? { day_counts: dayCounts } : {}),
      items: records.map(toShuttleResponse),
    };
  }

  async create(
    dto: CreateShuttleDto,
    currentUser: AuthenticatedUser,
  ): Promise<ShuttleResponseDto> {
    let record: ShuttleWithRelations;
    try {
      record = await this.prisma.shuttleRecord.create({
        data: {
          date: new Date(dto.date),
          fullName: dto.full_name,
          phoneNumber: dto.phone_number,
          companyId: dto.company_id,
          area: dto.area,
          type: dto.type,
          saleUserId: dto.sale_user_id,
          driverUserId: dto.driver_user_id,
          interviewTime: dto.interview_time,
          contractor: dto.contractor,
          status: dto.status,
          interviewResult: dto.interview_result,
          leadSource: dto.lead_source,
          note: dto.note,
          createdById: currentUser.id,
          updatedById: currentUser.id,
        },
        include: SHUTTLE_INCLUDE,
      });
    } catch (error) {
      throw this.mapCompanyForeignKeyError(error);
    }

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'create',
      entityType: 'shuttle_record',
      entityId: record.id,
      newValue: `${record.fullName} - ${record.phoneNumber}`,
    });

    const response = toShuttleResponse(record);
    this.realtime.emitTransportationChange('created', response, currentUser);
    await this.emitNotice('created', record, currentUser);
    return response;
  }

  /**
   * Kéo thả sắp xếp dòng trong 1 ngày (yêu cầu người dùng 2026-11-10, giống
   * Excel). Các dòng gửi lên đổi chỗ cho nhau trong đúng các vị trí chúng đang
   * chiếm; dòng khác của ngày (đang bị lọc ẩn) giữ nguyên chỗ. Sau đó đánh lại
   * sortOrder 1..n cho cả ngày.
   */
  async reorder(dto: ReorderShuttleDto, currentUser: AuthenticatedUser) {
    const date = new Date(dto.date);
    const ids = [...new Set(dto.ids)];
    await this.prisma.$transaction(async (tx) => {
      // Khoá các dòng của ngày để 2 người kéo cùng lúc không lệch thứ tự.
      await tx.$queryRaw`SELECT id FROM shuttle_records WHERE date = ${dto.date}::date AND deleted_at IS NULL FOR UPDATE`;
      const rows = await tx.shuttleRecord.findMany({
        where: { date, deletedAt: null },
        orderBy: shuttleOrderBy(undefined),
        select: { id: true, sortOrder: true },
      });
      const moving = new Set(ids);
      const slots: number[] = [];
      rows.forEach((row, index) => {
        if (moving.has(row.id)) slots.push(index);
      });
      if (slots.length !== ids.length) {
        throw new BadRequestException(
          'Danh sách đã thay đổi, vui lòng tải lại trang rồi thử lại',
        );
      }
      const order = rows.map((row) => row.id);
      slots.forEach((slot, k) => {
        order[slot] = ids[k];
      });
      const current = new Map(rows.map((row) => [row.id, row.sortOrder]));
      for (let i = 0; i < order.length; i++) {
        if (current.get(order[i]) === i + 1) continue;
        await tx.shuttleRecord.update({
          where: { id: order[i] },
          data: { sortOrder: i + 1 },
        });
      }
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'shuttle_record',
      entityId: ids[0],
      fieldChanged: 'sort_order',
      newValue: `Sắp xếp lại ${ids.length} dòng ngày ${dto.date}`,
    });
    this.realtime.emitTransportationReordered(currentUser);
    return { ok: true };
  }

  async update(
    id: string,
    dto: UpdateShuttleDto,
    currentUser: AuthenticatedUser,
  ): Promise<ShuttleResponseDto> {
    const existing = await this.prisma.shuttleRecord.findUnique({
      where: { id },
    });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Không tìm thấy dòng đưa đón');
    }

    let record: ShuttleWithRelations;
    try {
      record = await this.prisma.shuttleRecord.update({
        where: { id },
        data: {
          date: dto.date === undefined ? undefined : new Date(dto.date),
          // Đổi sang ngày khác → bỏ thứ tự cũ, lên đầu ngày mới.
          sortOrder:
            dto.date !== undefined &&
            new Date(dto.date).getTime() !== existing.date.getTime()
              ? null
              : undefined,
          fullName: dto.full_name,
          phoneNumber: dto.phone_number,
          companyId: dto.company_id === undefined ? undefined : dto.company_id,
          area: dto.area,
          type: dto.type,
          saleUserId:
            dto.sale_user_id === undefined ? undefined : dto.sale_user_id,
          driverUserId:
            dto.driver_user_id === undefined ? undefined : dto.driver_user_id,
          interviewTime: dto.interview_time,
          contractor: dto.contractor,
          status: dto.status,
          interviewResult: dto.interview_result,
          leadSource: dto.lead_source,
          note: dto.note,
          updatedById: currentUser.id,
        },
        include: SHUTTLE_INCLUDE,
      });
    } catch (error) {
      throw this.mapCompanyForeignKeyError(error);
    }

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'shuttle_record',
      entityId: id,
      newValue: `${record.fullName} - ${record.phoneNumber}`,
    });

    const response = toShuttleResponse(record);
    this.realtime.emitTransportationChange('updated', response, currentUser);
    if (record.status && record.status !== existing.status) {
      await this.emitNotice('status', record, currentUser);
    }
    if (
      record.interviewResult &&
      record.interviewResult !== existing.interviewResult
    ) {
      await this.emitNotice('interview_result', record, currentUser);
    }
    return response;
  }

  /**
   * Thông báo Đưa đón (yêu cầu người dùng 2026-10-29) — lưu vào chuông của
   * từng người nhận + bật nổi kèm âm thanh. Lỗi ở đây KHÔNG được làm hỏng
   * thao tác lưu — chỉ ghi log.
   */
  private async emitNotice(
    kind: ShuttleNoticeDto['kind'],
    record: ShuttleWithRelations,
    currentUser: AuthenticatedUser,
  ): Promise<void> {
    try {
      const value =
        kind === 'status'
          ? record.status
          : kind === 'interview_result'
            ? record.interviewResult
            : null;
      const [company, option] = await Promise.all([
        record.companyId
          ? this.prisma.orderRecord.findUnique({
              where: { id: record.companyId },
              select: { name: true },
            })
          : null,
        value
          ? this.prisma.shuttleOption.findUnique({
              where: { field_value: { field: kind, value } },
              select: { colorKey: true, textColorKey: true },
            })
          : null,
      ]);
      const actorName =
        kind === 'created'
          ? record.createdBy.fullName
          : record.updatedBy.fullName;
      const meta: ShuttleNoticeDto = {
        record_id: record.id,
        kind,
        worker_name: record.fullName,
        company_name: company?.name ?? null,
        actor_name: actorName,
        actor_role: currentUser.role,
        value,
        color_key: option?.colorKey ?? null,
        text_color_key: option?.textColorKey ?? null,
      };
      const worker = meta.company_name
        ? `${meta.worker_name} (${meta.company_name})`
        : meta.worker_name;
      const content =
        kind === 'created'
          ? `${actorName} (${ROLE_LABEL[currentUser.role] ?? currentUser.role}) đã nhập đưa đón ${worker}`
          : `Lao động ${worker} - ${value}`;

      // Người nhận (yêu cầu người dùng 2026-11-09): chỉ Sale phụ trách dòng
      // đưa đón + Leader đội của Sale đó; Admin/Manager nhận mọi thông báo.
      // Vẫn lọc theo quyền xem Danh sách đưa đón bên dưới.
      const sale = record.saleUserId
        ? await this.prisma.account.findUnique({
            where: { id: record.saleUserId },
            select: { id: true, team: { select: { leaderId: true } } },
          })
        : null;
      const targetIds = [sale?.id, sale?.team?.leaderId].filter(
        (id): id is string => !!id,
      );
      const accounts = await this.prisma.account.findMany({
        where: {
          status: 'active',
          OR: [
            { role: { in: ['admin', 'manager'] } },
            ...(targetIds.length ? [{ id: { in: targetIds } }] : []),
          ],
        },
        select: { id: true, role: true },
      });
      const now = new Date();
      // Chạy song song thay vì từng người một (hệ thống có hàng chục tài khoản).
      await Promise.all(
        accounts.map(async (account) => {
          const level = await this.modulePermission.getEffective(
            account.id,
            account.role,
            'shuttle',
          );
          if (level === 'none') return;
          const notification = await this.prisma.notification.create({
            data: {
              accountId: account.id,
              type: 'shuttle_update',
              channel: 'in_app',
              content: content.slice(0, 500),
              senderId: currentUser.id,
              scheduledAt: now,
              sentAt: now,
              status: 'sent',
              meta: meta as unknown as Prisma.InputJsonValue,
            },
            include: {
              sender: {
                select: {
                  id: true,
                  fullName: true,
                  role: true,
                  avatarUrl: true,
                },
              },
            },
          });
          this.realtime.emitNotificationCreated(
            toNotificationResponse(notification),
            currentUser,
          );
        }),
      );
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo đưa đón: ${String(error)}`);
    }
  }

  /**
   * Đồng bộ Google Sheet thêm được dòng mới (yêu cầu người dùng 2026-11-11): 1 thông báo gộp
   * "<tên> đã nhập đưa đón: N lao động" cho MỌI tài khoản đang xem được Danh sách đưa đón.
   * Lỗi gửi thông báo không làm hỏng lần đồng bộ.
   */
  /**
   * Đồng bộ Google Sheet đổi Tình trạng đón / Kết quả PV (user 2026-12-03: "vẫn báo đã đón, chưa đón
   * được, đỗ, trượt") → báo từng dòng y như sửa tay. Quá 30 dòng 1 lượt (vd lượt đầu sheet lệch nhiều)
   * → 1 thông báo gộp, tránh hàng chục popup kèm âm thanh.
   */
  async notifySheetChanges(
    changes: { id: string; status: boolean; result: boolean }[],
    currentUser: AuthenticatedUser,
  ): Promise<void> {
    if (!changes.length) return;
    if (changes.length > 30) {
      await this.notifyBulkImported(
        changes.length,
        currentUser,
        'đã cập nhật Tình trạng đón / Kết quả PV',
      );
      return;
    }
    try {
      const records = await this.prisma.shuttleRecord.findMany({
        where: { id: { in: changes.map((c) => c.id) } },
        include: SHUTTLE_INCLUDE,
      });
      const byId = new Map(records.map((r) => [r.id, r]));
      for (const c of changes) {
        const record = byId.get(c.id);
        if (!record) continue;
        if (c.status && record.status) {
          await this.emitNotice('status', record, currentUser);
        }
        if (c.result && record.interviewResult) {
          await this.emitNotice('interview_result', record, currentUser);
        }
      }
    } catch (error) {
      this.logger.warn(
        `Không gửi được thông báo đồng bộ sheet: ${String(error)}`,
      );
    }
  }

  async notifyBulkImported(
    count: number,
    currentUser: AuthenticatedUser,
    action = 'đã nhập đưa đón',
  ): Promise<void> {
    try {
      const [actor, accounts] = await Promise.all([
        this.prisma.account.findUnique({
          where: { id: currentUser.id },
          select: { fullName: true },
        }),
        this.prisma.account.findMany({
          where: { status: 'active' },
          select: { id: true, role: true },
        }),
      ]);
      const content = `${actor?.fullName ?? 'Quản lý'} ${action}: ${count} lao động`;
      const now = new Date();
      await Promise.all(
        accounts.map(async (account) => {
          const level = await this.modulePermission.getEffective(
            account.id,
            account.role,
            'shuttle',
          );
          if (level === 'none') return;
          const notification = await this.prisma.notification.create({
            data: {
              accountId: account.id,
              type: 'shuttle_update',
              channel: 'in_app',
              content,
              senderId: currentUser.id,
              scheduledAt: now,
              sentAt: now,
              status: 'sent',
            },
            include: {
              sender: {
                select: {
                  id: true,
                  fullName: true,
                  role: true,
                  avatarUrl: true,
                },
              },
            },
          });
          this.realtime.emitNotificationCreated(
            toNotificationResponse(notification),
            currentUser,
          );
        }),
      );
    } catch (error) {
      this.logger.warn(`Không gửi được thông báo đưa đón: ${String(error)}`);
    }
  }

  async remove(id: string, currentUser: AuthenticatedUser): Promise<void> {
    const existing = await this.prisma.shuttleRecord.findUnique({
      where: { id },
    });
    if (!existing || existing.deletedAt) {
      throw new NotFoundException('Không tìm thấy dòng đưa đón');
    }

    // Xoá mềm — giữ lịch sử, khôi phục được bằng cách xoá deleted_at.
    await this.prisma.shuttleRecord.update({
      where: { id },
      data: { deletedAt: new Date(), deletedById: currentUser.id },
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'delete',
      entityType: 'shuttle_record',
      entityId: id,
      oldValue: `${existing.fullName} - ${existing.phoneNumber}`,
    });

    this.realtime.emitTransportationDeleted(id, currentUser);
  }

  /**
   * Danh sách gợi ý (kèm màu) của các trường "chọn" — đọc từ bảng
   * shuttle_options (LƯU LẠI, khác cách cũ suy ra từ giá trị distinct trong
   * shuttle_records) để hỗ trợ xóa riêng từng giá trị mà không đụng dữ liệu
   * các dòng đưa đón đã nhập. "company" KHÔNG còn ở đây (2026-07-26) — xem
   * listCompanies() bên dưới.
   */
  async getOptions(): Promise<ShuttleOptionsResponseDto> {
    const rows = await this.prisma.shuttleOption.findMany({
      orderBy: { value: 'asc' },
    });

    const byField = new Map<OptionField, ShuttleOptionItemDto[]>();
    for (const field of OPTION_FIELDS) byField.set(field, []);
    for (const row of rows) {
      if (!OPTION_FIELDS.includes(row.field as OptionField)) continue;
      byField.get(row.field as OptionField)?.push(toShuttleOptionItem(row));
    }

    return {
      areas: byField.get('area') ?? [],
      types: byField.get('type') ?? [],
      // "sale"/"driver" chỉ lưu MÀU (value = account.id thật, không phải
      // tên) — xem addOption()/updateOption(), Sale/Driver ComboCell ở
      // frontend dùng key này để tô màu, KHÔNG dùng để liệt kê tên (lấy từ
      // listSaleAccounts()/listDriverAccounts() thay vì đây).
      sales: byField.get('sale') ?? [],
      drivers: byField.get('driver') ?? [],
      contractors: byField.get('contractor') ?? [],
      statuses: byField.get('status') ?? [],
      interviewResults: byField.get('interview_result') ?? [],
      interviewTimes: byField.get('interview_time') ?? [],
      leadSources: byField.get('lead_source') ?? [],
    };
  }

  /**
   * Thêm 1 giá trị mới vào danh sách gợi ý, kèm màu nền tự chọn. Dùng upsert
   * — nếu giá trị đã tồn tại (field, value) thì cập nhật lại màu thay vì báo
   * lỗi trùng, vì trải nghiệm mong muốn là "chọn lại màu cho giá trị này".
   */
  async addOption(
    dto: CreateShuttleOptionDto,
    currentUser: AuthenticatedUser,
  ): Promise<ShuttleOptionItemDto> {
    const option = await this.prisma.shuttleOption.upsert({
      where: { field_value: { field: dto.field, value: dto.value } },
      // update: chỉ ghi đè field nào THỰC SỰ có mặt trong request — bỏ
      // undefined (không phải null) để Prisma GIỮ NGUYÊN giá trị cũ, tránh
      // 1 lần gọi đổi màu nền vô tình xóa mất màu chữ đã chọn riêng trước đó
      // (và ngược lại) — 2 màu độc lập, mỗi lần chỉnh chỉ gửi đúng 1 trường.
      update: {
        colorKey: dto.color_key === undefined ? undefined : dto.color_key,
        textColorKey:
          dto.text_color_key === undefined ? undefined : dto.text_color_key,
      },
      create: {
        field: dto.field,
        value: dto.value,
        colorKey: dto.color_key ?? null,
        textColorKey: dto.text_color_key ?? null,
      },
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'create',
      entityType: 'shuttle_option',
      entityId: option.id,
      fieldChanged: dto.field,
      newValue: dto.value,
    });

    return toShuttleOptionItem(option);
  }

  /**
   * Sửa 1 giá trị gợi ý đã thêm — đổi tên và/hoặc đổi màu. Chỉ sửa dòng
   * shuttle_options — KHÔNG cập nhật lại các dòng shuttle_records đang dùng
   * giá trị cũ (giữ nguyên nguyên tắc "chỉ là gợi ý", giống removeOption()).
   */
  async updateOption(
    id: string,
    dto: UpdateShuttleOptionDto,
    currentUser: AuthenticatedUser,
  ): Promise<ShuttleOptionItemDto> {
    const existing = await this.prisma.shuttleOption.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(
        'Không tìm thấy giá trị này trong danh sách gợi ý',
      );
    }
    if (
      isLockedShuttleOption(existing.field, existing.value) &&
      dto.value !== undefined &&
      dto.value !== existing.value
    ) {
      throw new BadRequestException(
        `"${existing.value}" là giá trị cố định, chỉ đổi được màu`,
      );
    }

    try {
      const option = await this.prisma.shuttleOption.update({
        where: { id },
        data: {
          value: dto.value,
          colorKey: dto.color_key === undefined ? undefined : dto.color_key,
          textColorKey:
            dto.text_color_key === undefined ? undefined : dto.text_color_key,
        },
      });

      await this.auditLog.log({
        accountId: currentUser.id,
        actionType: 'update',
        entityType: 'shuttle_option',
        entityId: id,
        fieldChanged: existing.field,
        oldValue: existing.value,
        newValue: option.value,
      });

      return toShuttleOptionItem(option);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Giá trị này đã tồn tại trong danh sách gợi ý',
        );
      }
      throw error;
    }
  }

  /** Chỉ xóa khỏi danh sách gợi ý — KHÔNG đụng tới các dòng đưa đón đã dùng giá trị này. */
  async removeOption(
    id: string,
    currentUser: AuthenticatedUser,
  ): Promise<void> {
    const existing = await this.prisma.shuttleOption.findUnique({
      where: { id },
    });
    if (!existing) {
      throw new NotFoundException(
        'Không tìm thấy giá trị này trong danh sách gợi ý',
      );
    }
    if (isLockedShuttleOption(existing.field, existing.value)) {
      throw new BadRequestException(
        `"${existing.value}" là giá trị cố định, không xoá được`,
      );
    }

    await this.prisma.shuttleOption.delete({ where: { id } });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'delete',
      entityType: 'shuttle_option',
      entityId: id,
      fieldChanged: existing.field,
      oldValue: existing.value,
    });
  }

  /**
   * Danh sách tài khoản Sale/Sub Leader/Leader (RECRUITER_ROLES — Leader cũng
   * tự tuyển được, 2026-11-07), đang active — nguồn gợi ý cho cột "Sale"
   * (yêu cầu trực tiếp người dùng: "lấy nguồn danh sách nhân viên sale từ
   * danh sách tài khoản... về sau sẽ lấy dữ liệu để làm báo cáo"). Endpoint
   * riêng trong module Shuttle (không dùng /account — chỉ Admin gọi được
   * theo docs/13) để mọi vai trò đang dùng Danh sách đưa đón đều xem được.
   */
  async listSaleAccounts(): Promise<AccountOptionItemDto[]> {
    return this.listAccountOptions(RECRUITER_ROLES);
  }

  /**
   * Yêu cầu trực tiếp người dùng (2026-07-28): "chuyển cả 2 cột sang liên
   * kết tài khoản thật" — nguồn gợi ý cho cột "Đưa đón", khớp đúng cách
   * listSaleAccounts() đã làm cho cột "Sale" (role='shuttle_staff' thay vì
   * 'sale').
   */
  async listDriverAccounts(): Promise<AccountOptionItemDto[]> {
    return this.listAccountOptions(['shuttle_staff']);
  }

  private async listAccountOptions(
    roles: AccountRole[],
  ): Promise<AccountOptionItemDto[]> {
    const accounts = await this.prisma.account.findMany({
      where: { role: { in: roles }, status: 'active' },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        role: true,
        team: { select: { name: true } },
      },
      orderBy: { fullName: 'asc' },
    });
    // Xếp theo nhóm (yêu cầu người dùng 2026-11-07): Sale cùng nhóm đứng liền
    // nhau trong ô chọn — nhóm A→Z, trong nhóm Leader → Sub Leader → Sale, rồi tên A→Z;
    // chưa có nhóm xếp cuối. Danh sách đã theo tên nên sort ổn định giữ thứ tự tên.
    const teamKey = (a: (typeof accounts)[number]) => a.team?.name ?? null;
    accounts.sort((a, b) => {
      const ta = teamKey(a);
      const tb = teamKey(b);
      if (ta !== tb) {
        if (ta === null) return 1;
        if (tb === null) return -1;
        return ta.localeCompare(tb, 'vi');
      }
      return (IN_TEAM_ORDER[a.role] ?? 9) - (IN_TEAM_ORDER[b.role] ?? 9);
    });

    return accounts.map((account) => ({
      id: account.id,
      full_name: account.fullName,
      nickname: account.nickname,
    }));
  }

  /**
   * Yêu cầu trực tiếp người dùng (2026-07-26): "công ty chính là đơn hàng"
   * — nguồn gợi ý cho cột "Công ty" giờ là module Quản lý đơn hàng
   * (OrderRecord), KHÔNG còn quản lý riêng qua shuttle_options nữa. Endpoint
   * riêng trong module Shuttle (không dùng /order-management — endpoint đó
   * chỉ Admin gọi được) để mọi vai trò đang dùng Danh sách đưa đón đều xem
   * được, khớp đúng nguyên tắc của listSaleAccounts() ở trên.
   */
  async listCompanies(): Promise<ShuttleOptionItemDto[]> {
    const records = await this.prisma.orderRecord.findMany({
      orderBy: { name: 'asc' },
    });

    return records.map((record) => ({
      id: record.id,
      value: record.name,
      color_key: record.colorKey,
      text_color_key: record.textColorKey,
    }));
  }

  /** company_id hợp lệ định dạng nhưng không tồn tại (đơn hàng vừa bị xóa ở tab khác) → P2003 lúc ghi. */
  private mapCompanyForeignKeyError(error: unknown): Error {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2003'
    ) {
      return new BadRequestException(
        'Công ty đã chọn không tồn tại hoặc đã bị xóa — vui lòng chọn lại',
      );
    }
    return error as Error;
  }
}
