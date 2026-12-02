import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { can } from '../common/permissions/capability-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import {
  LatePenaltyEmployeeSummary,
  LatePenaltyListResponse,
  LatePenaltyRow,
  LatePenaltySettingsResponse,
  ListLatePenaltyQueryDto,
  SaveLatePenaltyNoteDto,
  SaveLatePenaltySettingsDto,
} from './dto/late-penalty.dto';

const TIMEZONE = 'Asia/Ho_Chi_Minh';
const DAY_MS = 24 * 60 * 60 * 1000;
/** Khớp NO_CHECKIN_ROLES ở checkin.service.ts — Admin/Quản lý không phải check in. */
const NO_CHECKIN_ROLES = ['admin', 'manager'] as const;

function toDateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function utcMidnight(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function todayVn(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(
    new Date(),
  );
}

/** Đi muộn từ số phút này → nghỉ nửa buổi (khớp HALF_DAY_LATE_MINUTES ở checkin.service.ts). */
export const HALF_DAY_LATE_MINUTES = 60;

/**
 * Cột `tiers` (JSON) giữ tiền phạt muộn dưới 1 tiếng dạng [{ amount }] — giữ
 * nguyên cột cũ để không phải đổi DB. Dữ liệu kiểu nhiều mức cũ → lấy mức đầu.
 */
function readLateAmount(raw: unknown): number {
  const first: unknown = Array.isArray(raw) ? raw[0] : null;
  const amount =
    first && typeof first === 'object'
      ? (first as { amount?: unknown }).amount
      : 0;
  return typeof amount === 'number' && amount > 0 ? Math.round(amount) : 0;
}

/** Tiền phạt cho m phút muộn: 1–59 phút → late_amount; từ 60 phút → 0 (nghỉ nửa buổi). */
export function lateAmount(minutes: number, amountUnderHour: number): number {
  if (minutes <= 0 || minutes >= HALF_DAY_LATE_MINUTES) return 0;
  return amountUnderHour;
}

/**
 * Phạt đi muộn (2026-11-30, yêu cầu user): trang con ở Chấm công, chỉ quyền
 * `late_penalty.manage` (mặc định Admin, Quản lý). Lượt phạt TỰ TÍNH, không lưu:
 * - Đi muộn: lượt Check in GPS còn hiệu lực có late_minutes > 0 (lượt Admin đã
 *   "Duyệt hợp lệ" về 0 phút → hết phạt). Tiền theo mức phút đã đặt.
 * - Không check in: ngày T2–T7 đã qua (tới hôm qua), nhân viên đang làm, phải
 *   check in, đang được chấm công, đã vào làm, KHÔNG có lượt check in và KHÔNG
 *   có ô nào ở bảng chấm công thủ công (✓/NP/N/L/B, đơn nghỉ đã duyệt...).
 * Người quản lý nhập Lý do / Miễn phạt → lưu ở late_penalty_notes.
 * Tiền tính theo mức HIỆN TẠI — đổi mức thì các tháng cũ tính lại theo mức mới.
 */
@Injectable()
export class LatePenaltyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLog: AuditLogService,
  ) {}

  private assertCan(currentUser: AuthenticatedUser) {
    if (!can(currentUser, 'late_penalty.manage')) {
      throw new ForbiddenException('Bạn không có quyền xem phạt đi muộn');
    }
  }

  private async loadSettings(): Promise<LatePenaltySettingsResponse> {
    const row = await this.prisma.latePenaltySetting.findFirst();
    return {
      late_amount: readLateAmount(row?.tiers),
      absent_amount: row?.absentAmount ?? 0,
      updated_at: row?.updatedAt.toISOString() ?? null,
    };
  }

  async list(
    query: ListLatePenaltyQueryDto,
    currentUser: AuthenticatedUser,
  ): Promise<LatePenaltyListResponse> {
    this.assertCan(currentUser);
    return this.compute(query);
  }

  /**
   * Tổng tiền phạt (đi muộn + không check in, trừ dòng đã miễn) của từng người
   * trong tháng — cho biến TIEN_PHAT_DI_MUON của Bảng lương (2026-12-02).
   */
  async totalsByAccount(
    year: number,
    month: number,
  ): Promise<Map<string, number>> {
    const { employees } = await this.compute({ year, month });
    return new Map(employees.map((e) => [e.account_id, e.total_amount]));
  }

  /**
   * Số lần đi muộn / quên chấm công (không check in) của 1 người trong tháng —
   * cho Bảng công tháng (2026-12-02, chỉ đếm, không ghi tiền). Lượt đã miễn không đếm.
   */
  async countsForAccount(
    accountId: string,
    year: number,
    month: number,
  ): Promise<{ late: number; forgot_checkin: number }> {
    const { rows } = await this.compute({ year, month }, accountId);
    const mine = rows.filter((r) => !r.waived);
    return {
      late: mine.filter((r) => r.type === 'late').length,
      forgot_checkin: mine.filter((r) => r.type === 'absent').length,
    };
  }

  private async compute(
    query: Pick<ListLatePenaltyQueryDto, 'year' | 'month' | 'office'>,
    accountId?: string,
  ): Promise<LatePenaltyListResponse> {
    const settings = await this.loadSettings();

    const monthStart = utcMidnight(
      `${query.year}-${String(query.month).padStart(2, '0')}-01`,
    );
    const monthEnd = new Date(
      Date.UTC(query.year, query.month, 0), // ngày cuối tháng
    );
    const yesterday = new Date(utcMidnight(todayVn()).getTime() - DAY_MS);
    const absentUntil = monthEnd < yesterday ? monthEnd : yesterday;

    const accounts = await this.prisma.account.findMany({
      where: {
        attendanceTracked: true,
        role: { notIn: [...NO_CHECKIN_ROLES] },
        ...(query.office ? { office: query.office } : {}),
        ...(accountId ? { id: accountId } : {}),
      },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        avatarUrl: true,
        status: true,
        hireDate: true,
      },
    });
    const accountIds = accounts.map((a) => a.id);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const range = { gte: monthStart, lte: monthEnd };

    const [checkins, records, notes] =
      accountIds.length === 0
        ? [[], [], []]
        : await Promise.all([
            this.prisma.checkinRecord.findMany({
              where: {
                accountId: { in: accountIds },
                isVoided: false,
                attendanceDate: range,
              },
              select: {
                accountId: true,
                attendanceDate: true,
                checkedInAt: true,
                lateMinutes: true,
              },
            }),
            this.prisma.attendanceRecord.findMany({
              where: { accountId: { in: accountIds }, date: range },
              select: { accountId: true, date: true },
            }),
            this.prisma.latePenaltyNote.findMany({
              where: { accountId: { in: accountIds }, date: range },
              select: {
                accountId: true,
                date: true,
                reason: true,
                waived: true,
              },
            }),
          ]);

    const key = (accountId: string, date: Date) =>
      `${accountId}_${toDateOnly(date)}`;
    const noteByKey = new Map(notes.map((n) => [key(n.accountId, n.date), n]));
    const checkedIn = new Set(
      checkins.map((c) => key(c.accountId, c.attendanceDate)),
    );
    const hasRecord = new Set(records.map((r) => key(r.accountId, r.date)));

    const rows: LatePenaltyRow[] = [];
    const base = (accountId: string) => {
      const a = byId.get(accountId)!;
      return {
        account_id: a.id,
        full_name: a.fullName,
        nickname: a.nickname,
        avatar_url: a.avatarUrl,
      };
    };

    for (const c of checkins) {
      if (!c.lateMinutes || c.lateMinutes <= 0) continue;
      const note = noteByKey.get(key(c.accountId, c.attendanceDate));
      rows.push({
        ...base(c.accountId),
        date: toDateOnly(c.attendanceDate),
        type: 'late',
        checked_in_at: c.checkedInAt.toISOString(),
        late_minutes: c.lateMinutes,
        half_day: c.lateMinutes >= HALF_DAY_LATE_MINUTES,
        amount: lateAmount(c.lateMinutes, settings.late_amount),
        waived: note?.waived ?? false,
        reason: note?.reason ?? null,
      });
    }

    for (
      let t = monthStart.getTime();
      t <= absentUntil.getTime();
      t += DAY_MS
    ) {
      const day = new Date(t);
      if (day.getUTCDay() === 0) continue; // Chủ nhật
      for (const a of accounts) {
        if (a.status !== 'active') continue;
        if (a.hireDate && a.hireDate.getTime() > t) continue;
        const k = key(a.id, day);
        if (checkedIn.has(k) || hasRecord.has(k)) continue;
        const note = noteByKey.get(k);
        rows.push({
          ...base(a.id),
          date: toDateOnly(day),
          type: 'absent',
          checked_in_at: null,
          late_minutes: null,
          half_day: false,
          amount: settings.absent_amount,
          waived: note?.waived ?? false,
          reason: note?.reason ?? null,
        });
      }
    }

    rows.sort(
      (x, y) =>
        y.date.localeCompare(x.date) ||
        x.full_name.localeCompare(y.full_name, 'vi'),
    );

    const summary = new Map<string, LatePenaltyEmployeeSummary>();
    for (const r of rows) {
      const s = summary.get(r.account_id) ?? {
        ...base(r.account_id),
        late_count: 0,
        late_minutes_total: 0,
        half_day_count: 0,
        absent_count: 0,
        waived_count: 0,
        total_amount: 0,
      };
      if (r.type === 'late') {
        s.late_count += 1;
        s.late_minutes_total += r.late_minutes ?? 0;
        if (r.half_day) s.half_day_count += 1;
      } else {
        s.absent_count += 1;
      }
      if (r.waived) s.waived_count += 1;
      else s.total_amount += r.amount;
      summary.set(r.account_id, s);
    }
    const employees = [...summary.values()].sort(
      (x, y) =>
        y.total_amount - x.total_amount ||
        x.full_name.localeCompare(y.full_name, 'vi'),
    );

    return {
      rows,
      employees,
      totals: {
        amount: employees.reduce((sum, e) => sum + e.total_amount, 0),
        late_count: employees.reduce((sum, e) => sum + e.late_count, 0),
        half_day_count: employees.reduce((sum, e) => sum + e.half_day_count, 0),
        absent_count: employees.reduce((sum, e) => sum + e.absent_count, 0),
        waived_count: employees.reduce((sum, e) => sum + e.waived_count, 0),
        people: employees.filter((e) => e.total_amount > 0).length,
      },
      settings,
      absent_checked_until:
        absentUntil >= monthStart ? toDateOnly(absentUntil) : null,
    };
  }

  async saveSettings(
    dto: SaveLatePenaltySettingsDto,
    currentUser: AuthenticatedUser,
  ): Promise<LatePenaltySettingsResponse> {
    this.assertCan(currentUser);
    const tiers = [{ amount: dto.late_amount }];
    const existing = await this.prisma.latePenaltySetting.findFirst();
    const data = {
      tiers: tiers as unknown as Prisma.InputJsonValue,
      absentAmount: dto.absent_amount,
      updatedById: currentUser.id,
    };
    if (existing) {
      await this.prisma.latePenaltySetting.update({
        where: { id: existing.id },
        data,
      });
    } else {
      await this.prisma.latePenaltySetting.create({ data });
    }
    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'late_penalty_setting',
      oldValue: existing
        ? JSON.stringify({
            tiers: existing.tiers,
            absent: existing.absentAmount,
          })
        : undefined,
      newValue: JSON.stringify({
        late_under_1h: dto.late_amount,
        absent: dto.absent_amount,
      }),
    });
    return this.loadSettings();
  }

  async saveNote(
    dto: SaveLatePenaltyNoteDto,
    currentUser: AuthenticatedUser,
  ): Promise<{ reason: string | null; waived: boolean }> {
    this.assertCan(currentUser);
    const date = utcMidnight(dto.date.slice(0, 10));
    const where = {
      accountId_date: { accountId: dto.account_id, date },
    };
    const old = await this.prisma.latePenaltyNote.findUnique({ where });
    const reason =
      dto.reason === undefined
        ? (old?.reason ?? null)
        : dto.reason.trim() || null;
    const waived = dto.waived ?? old?.waived ?? false;
    await this.prisma.latePenaltyNote.upsert({
      where,
      create: {
        accountId: dto.account_id,
        date,
        reason,
        waived,
        updatedById: currentUser.id,
      },
      update: { reason, waived, updatedById: currentUser.id },
    });
    await this.auditLog.log({
      accountId: currentUser.id,
      actionType: 'update',
      entityType: 'late_penalty_note',
      entityId: dto.account_id,
      fieldChanged: toDateOnly(date),
      oldValue: old
        ? `${old.waived ? 'miễn phạt' : 'phạt'}; ${old.reason ?? ''}`
        : undefined,
      newValue: `${waived ? 'miễn phạt' : 'phạt'}; ${reason ?? ''}`,
    });
    return { reason, waived };
  }
}
