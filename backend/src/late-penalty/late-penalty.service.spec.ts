import { ForbiddenException } from '@nestjs/common';
import { LatePenaltyService, lateAmount } from './late-penalty.service';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';

const A1 = '11111111-1111-4111-8111-111111111111';
const A2 = '22222222-2222-4222-8222-222222222222';
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('LatePenaltyService (Phạt đi muộn 2026-11-30)', () => {
  // Muộn dưới 1 tiếng: 30.000đ/lần; từ 1 tiếng: nghỉ nửa buổi (0đ).
  const tiers = [{ amount: 30000 }];
  const manager: AuthenticatedUser = {
    id: 'm1',
    role: 'manager',
    sessionId: 's',
  };
  const leader: AuthenticatedUser = {
    id: 'l1',
    role: 'leader',
    sessionId: 's',
  };

  let prisma: Record<string, Record<string, jest.Mock>>;
  let service: LatePenaltyService;

  beforeEach(() => {
    // "Hôm nay" = Thứ 5 05/11/2026 giờ VN → xét không check in tới Thứ 4 04/11.
    jest.useFakeTimers().setSystemTime(new Date('2026-11-05T03:00:00.000Z'));
    prisma = {
      latePenaltySetting: {
        findFirst: jest.fn().mockResolvedValue({
          tiers,
          absentAmount: 200000,
          updatedAt: new Date(),
        }),
      },
      account: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: A1,
            fullName: 'An',
            nickname: null,
            avatarUrl: null,
            status: 'active',
            hireDate: null,
          },
          {
            id: A2,
            fullName: 'Bình',
            nickname: null,
            avatarUrl: null,
            status: 'active',
            hireDate: d('2026-11-04'),
          },
        ]),
      },
      checkinRecord: {
        findMany: jest.fn().mockResolvedValue([
          // A1: 02/11 muộn 10p, 03/11 muộn 40p, 04/11 muộn 75p (nghỉ nửa buổi).
          {
            accountId: A1,
            attendanceDate: d('2026-11-02'),
            checkedInAt: new Date(),
            lateMinutes: 10,
          },
          {
            accountId: A1,
            attendanceDate: d('2026-11-03'),
            checkedInAt: new Date(),
            lateMinutes: 40,
          },
          {
            accountId: A1,
            attendanceDate: d('2026-11-04'),
            checkedInAt: new Date(),
            lateMinutes: 75,
          },
        ]),
      },
      attendanceRecord: {
        // A2 ngày 04/11 có NP → không tính vắng.
        findMany: jest
          .fn()
          .mockResolvedValue([{ accountId: A2, date: d('2026-11-04') }]),
      },
      latePenaltyNote: {
        findMany: jest.fn().mockResolvedValue([
          {
            accountId: A1,
            date: d('2026-11-03'),
            reason: 'Kẹt xe',
            waived: true,
          },
        ]),
      },
    };
    service = new LatePenaltyService(
      prisma as never,
      { log: jest.fn() } as never,
    );
  });

  afterEach(() => jest.useRealTimers());

  it('2 mốc: muộn 1–59 phút phạt tiền; từ 60 phút = nghỉ nửa buổi, không phạt tiền', () => {
    expect(lateAmount(1, 30000)).toBe(30000);
    expect(lateAmount(59, 30000)).toBe(30000);
    expect(lateAmount(60, 30000)).toBe(0);
    expect(lateAmount(120, 30000)).toBe(0);
    expect(lateAmount(0, 30000)).toBe(0);
  });

  it('chỉ người có quyền late_penalty.manage xem được', async () => {
    await expect(
      service.list({ year: 2026, month: 11 }, leader),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('tính đi muộn + không check in, trừ lượt miễn, bỏ Chủ nhật / trước ngày vào làm / ngày có công tay', async () => {
    const res = await service.list({ year: 2026, month: 11 }, manager);

    const late = res.rows.filter((r) => r.type === 'late');
    expect(
      late.map((r) => [r.date, r.amount, r.half_day, r.waived, r.reason]),
    ).toEqual([
      ['2026-11-04', 0, true, false, null],
      ['2026-11-03', 30000, false, true, 'Kẹt xe'],
      ['2026-11-02', 30000, false, false, null],
    ]);

    // A1 có check in 02–04/11 → không vắng; 01/11 là Chủ nhật. A2 vào làm 04/11, ngày đó có NP.
    const absent = res.rows.filter((r) => r.type === 'absent');
    expect(absent).toEqual([]);
    expect(res.absent_checked_until).toBe('2026-11-04');

    expect(res.totals).toEqual({
      amount: 30000,
      late_count: 3,
      half_day_count: 1,
      absent_count: 0,
      waived_count: 1,
      people: 1,
    });
  });

  it('ngày làm việc không check in, không có công tay → phạt vắng', async () => {
    prisma.checkinRecord.findMany.mockResolvedValue([]);
    prisma.attendanceRecord.findMany.mockResolvedValue([]);
    prisma.latePenaltyNote.findMany.mockResolvedValue([]);

    const res = await service.list({ year: 2026, month: 11 }, manager);

    // A1: 02, 03, 04/11 (bỏ CN 01/11); A2: chỉ 04/11 (vào làm 04/11).
    const absent = res.rows.filter((r) => r.type === 'absent');
    expect(absent.map((r) => `${r.full_name} ${r.date}`).sort()).toEqual([
      'An 2026-11-02',
      'An 2026-11-03',
      'An 2026-11-04',
      'Bình 2026-11-04',
    ]);
    expect(res.totals.amount).toBe(4 * 200000);
  });
});
