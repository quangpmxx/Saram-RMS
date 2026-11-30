import { ForbiddenException, Injectable } from '@nestjs/common';
import { can } from '../common/permissions/capability-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import {
  DutyRosterResponseDto,
  SaveDutyRosterDto,
} from './dto/duty-roster.dto';

const TIMEZONE = 'Asia/Ho_Chi_Minh';
const DAY_MS = 24 * 60 * 60 * 1000;

/** Ca trực hợp lệ: Thứ 2–7 Sáng/Trưa/Tối; Chủ nhật Sáng/Chiều (theo mẫu user gửi). */
const VALID_KEYS = new Set<string>([
  ...[1, 2, 3, 4, 5, 6].flatMap((d) =>
    ['morning', 'noon', 'evening'].map((s) => `${d}_${s}`),
  ),
  '7_morning',
  '7_afternoon',
]);

const MAX_PER_CELL = 10;

/** Thứ 2 của tuần chứa ngày `dateOnly` (hoặc hôm nay giờ VN) — Date UTC nửa đêm. */
function mondayOf(dateOnly?: string): Date {
  const day =
    dateOnly?.slice(0, 10) ??
    new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date());
  const d = new Date(`${day}T00:00:00.000Z`);
  const weekday = (d.getUTCDay() + 6) % 7; // Thứ 2 = 0
  return new Date(d.getTime() - weekday * DAY_MS);
}

/**
 * Lịch trực (2026-11-30, yêu cầu user): tab "Lịch trực" ở trang Báo cáo. Ai mở
 * được trang Báo cáo thì xem được; sửa cần quyền `duty.edit` (mặc định Admin,
 * Quản lý, Leader mọi nhóm). Ô chọn hiện biệt danh của tài khoản (chưa đặt
 * thì họ tên) và có thể chọn cả nhóm (vd "Nhóm 2").
 */
@Injectable()
export class DutyRosterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  async get(
    weekStart: string | undefined,
    currentUser: AuthenticatedUser,
  ): Promise<DutyRosterResponseDto> {
    const monday = mondayOf(weekStart);
    const [roster, accounts, teams] = await Promise.all([
      this.prisma.dutyRoster.findUnique({ where: { weekStart: monday } }),
      this.prisma.account.findMany({
        where: { status: 'active', role: { not: 'admin' } },
        select: { id: true, fullName: true, nickname: true },
      }),
      this.prisma.team.findMany({ select: { id: true, name: true } }),
    ]);
    const updatedBy = roster
      ? await this.prisma.account.findUnique({
          where: { id: roster.updatedById },
          select: { fullName: true },
        })
      : null;

    const people = accounts
      .map((a) => ({
        value: `a:${a.id}`,
        label: a.nickname?.trim() || a.fullName,
      }))
      .sort((x, y) => x.label.localeCompare(y.label, 'vi'));
    const teamOptions = teams
      .map((t) => ({ value: `t:${t.id}`, label: t.name }))
      .sort((x, y) => x.label.localeCompare(y.label, 'vi'));

    return {
      week_start: monday.toISOString().slice(0, 10),
      cells: (roster?.cells as Record<string, string[]> | undefined) ?? {},
      people,
      teams: teamOptions,
      can_edit: can(currentUser, 'duty.edit'),
      updated_at: roster?.updatedAt.toISOString() ?? null,
      updated_by_name: updatedBy?.fullName ?? null,
    };
  }

  async save(
    dto: SaveDutyRosterDto,
    currentUser: AuthenticatedUser,
  ): Promise<DutyRosterResponseDto> {
    if (!can(currentUser, 'duty.edit')) {
      throw new ForbiddenException('Bạn không có quyền sửa lịch trực');
    }
    const monday = mondayOf(dto.week_start);

    // Chỉ giữ ô hợp lệ + giá trị đúng dạng a:/t:<uuid>, bỏ trùng.
    const valuePattern =
      /^[at]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const cells: Record<string, string[]> = {};
    for (const [key, raw] of Object.entries(dto.cells ?? {})) {
      if (!VALID_KEYS.has(key) || !Array.isArray(raw)) continue;
      const values = [
        ...new Set(
          raw.filter(
            (v): v is string => typeof v === 'string' && valuePattern.test(v),
          ),
        ),
      ].slice(0, MAX_PER_CELL);
      if (values.length > 0) cells[key] = values;
    }

    const old = await this.prisma.dutyRoster.findUnique({
      where: { weekStart: monday },
    });
    const saved = await this.prisma.dutyRoster.upsert({
      where: { weekStart: monday },
      create: { weekStart: monday, cells, updatedById: currentUser.id },
      update: { cells, updatedById: currentUser.id },
    });

    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: old ? 'update' : 'create',
      entityType: 'duty_roster',
      entityId: saved.id,
      fieldChanged: monday.toISOString().slice(0, 10),
      oldValue: old ? JSON.stringify(old.cells) : undefined,
      newValue: JSON.stringify(cells),
    });

    return this.get(monday.toISOString().slice(0, 10), currentUser);
  }
}
