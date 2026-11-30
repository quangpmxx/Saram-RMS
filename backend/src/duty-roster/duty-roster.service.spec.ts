import { ForbiddenException } from '@nestjs/common';
import { DutyRosterService } from './duty-roster.service';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_T = '22222222-2222-4222-8222-222222222222';

describe('DutyRosterService (Lịch trực 2026-11-30)', () => {
  let prisma: {
    dutyRoster: { findUnique: jest.Mock; upsert: jest.Mock };
    account: { findMany: jest.Mock; findUnique: jest.Mock };
    team: { findMany: jest.Mock };
  };
  let service: DutyRosterService;
  const leader: AuthenticatedUser = {
    id: 'l1',
    role: 'leader',
    sessionId: 's',
  };
  const sale: AuthenticatedUser = { id: 's1', role: 'sale', sessionId: 's' };

  beforeEach(() => {
    prisma = {
      dutyRoster: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({ id: 'r1' }),
      },
      account: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: UUID_A, fullName: 'Nguyễn Thị Mùi', nickname: 'Mùi' },
          ]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      team: {
        findMany: jest.fn().mockResolvedValue([{ id: UUID_T, name: 'Nhóm 2' }]),
      },
    };
    service = new DutyRosterService(
      prisma as never,
      { log: jest.fn() } as never,
    );
  });

  it('xem: đưa ngày bất kỳ về Thứ 2, ô chọn hiện biệt danh', async () => {
    const res = await service.get('2026-12-03', sale);
    expect(res.week_start).toBe('2026-11-30');
    expect(res.people).toEqual([{ value: `a:${UUID_A}`, label: 'Mùi' }]);
    expect(res.teams).toEqual([{ value: `t:${UUID_T}`, label: 'Nhóm 2' }]);
    expect(res.can_edit).toBe(false);
  });

  it('Sale không được sửa', async () => {
    await expect(
      service.save({ week_start: '2026-11-30', cells: {} }, sale),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('Leader lưu được; bỏ ô sai / giá trị sai / trùng; Chủ nhật chỉ Sáng–Chiều', async () => {
    await service.save(
      {
        week_start: '2026-12-06',
        cells: {
          '1_morning': [`a:${UUID_A}`, `a:${UUID_A}`, 'rác'],
          '2_noon': [`t:${UUID_T}`],
          '7_evening': [`a:${UUID_A}`],
          '9_morning': [`a:${UUID_A}`],
        },
      },
      leader,
    );
    expect(prisma.dutyRoster.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { weekStart: new Date('2026-11-30T00:00:00.000Z') },
        update: {
          cells: { '1_morning': [`a:${UUID_A}`], '2_noon': [`t:${UUID_T}`] },
          updatedById: 'l1',
        },
      }),
    );
  });
});
