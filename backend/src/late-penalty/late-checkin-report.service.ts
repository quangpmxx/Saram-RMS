import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { toNotificationResponse } from '../notification/dto/notification-response.dto';
import { HALF_DAY_LATE_MINUTES } from './late-penalty.service';

const TIMEZONE = 'Asia/Ho_Chi_Minh';

export interface LateToday {
  name: string;
  minutes: number;
}

function formatMinutes(m: number): string {
  if (m < 60) return `${m}p`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h${rest}p` : `${h}h`;
}

/** Nội dung chuông: "Hôm nay có 3 người đi muộn: A 15p · B 1h20p (nửa buổi) · C 5p". */
export function lateReportMessage(rows: LateToday[]): string {
  const parts = rows.map(
    (r) =>
      `${r.name} ${formatMinutes(r.minutes)}${r.minutes >= HALF_DAY_LATE_MINUTES ? ' (nửa buổi)' : ''}`,
  );
  return `Hôm nay có ${rows.length} người đi muộn: ${parts.join(' · ')}`;
}

/**
 * Báo cáo 22h30 (2026-11-30, yêu cầu người dùng): gửi chuông cho Admin/Quản lý
 * "Hôm nay có ... người đi muộn". Chỉ tính lượt check in còn số phút muộn > 0 —
 * lượt đã "Duyệt hợp lệ" được đưa về 0 nên không báo nữa; lượt đã Reset (huỷ)
 * cũng bỏ. Không ai muộn → không gửi. Mỗi người nhận tối đa 1 lần/ngày.
 */
@Injectable()
export class LateCheckinReportService {
  private readonly logger = new Logger(LateCheckinReportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  @Cron('30 22 * * *', { timeZone: TIMEZONE })
  async tick(): Promise<void> {
    try {
      const r = await this.run();
      this.logger.log(
        `Báo cáo đi muộn: ${r.rows.length} người, gửi ${r.notified} người nhận`,
      );
    } catch (e) {
      this.logger.error('Báo cáo đi muộn thất bại', e as Error);
    }
  }

  async lateToday(now = new Date()): Promise<LateToday[]> {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
    }).format(now);
    const records = await this.prisma.checkinRecord.findMany({
      where: {
        attendanceDate: new Date(`${today}T00:00:00.000Z`),
        isVoided: false,
        lateMinutes: { gt: 0 },
        account: { status: 'active' },
      },
      select: {
        lateMinutes: true,
        account: { select: { fullName: true } },
      },
    });
    return records
      .map((r) => ({ name: r.account.fullName, minutes: r.lateMinutes ?? 0 }))
      .sort((a, b) => b.minutes - a.minutes);
  }

  async run(
    now = new Date(),
  ): Promise<{ rows: LateToday[]; notified: number }> {
    const rows = await this.lateToday(now);
    if (!rows.length) return { rows, notified: 0 };
    const recipients = await this.prisma.account.findMany({
      where: { status: 'active', role: { in: ['admin', 'manager'] } },
      select: { id: true },
    });
    // Đầu ngày giờ VN (UTC+7) — để không gửi trùng khi khởi động lại máy chủ.
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE,
    }).format(now);
    const dayStart = new Date(`${today}T00:00:00.000+07:00`);
    const content = lateReportMessage(rows);
    let notified = 0;
    for (const r of recipients) {
      const already = await this.prisma.notification.findFirst({
        where: {
          accountId: r.id,
          type: 'late_checkin_report',
          createdAt: { gte: dayStart },
        },
        select: { id: true },
      });
      if (already) continue;
      const created = await this.prisma.notification.create({
        data: {
          accountId: r.id,
          type: 'late_checkin_report',
          channel: 'in_app',
          content,
          meta: { link: '/attendance?tab=penalty' },
          scheduledAt: now,
          sentAt: now,
          status: 'sent',
        },
      });
      this.realtime.emitNotificationCreated(
        toNotificationResponse(created),
        null,
      );
      notified += 1;
    }
    return { rows, notified };
  }
}
