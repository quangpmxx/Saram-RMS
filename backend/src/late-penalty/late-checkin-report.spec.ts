import {
  LateCheckinReportService,
  lateReportMessage,
} from './late-checkin-report.service';

describe('Báo cáo đi muộn 22h30', () => {
  it('nội dung chuông ghi số người + phút muộn, đánh dấu nửa buổi', () => {
    expect(
      lateReportMessage([
        { name: 'An', minutes: 80 },
        { name: 'Bình', minutes: 15 },
      ]),
    ).toBe('Hôm nay có 2 người đi muộn: An 1h20p (nửa buổi) · Bình 15p');
  });

  function setup(records: { lateMinutes: number; name: string }[]) {
    const prisma = {
      checkinRecord: {
        findMany: jest.fn().mockResolvedValue(
          records.map((r) => ({
            lateMinutes: r.lateMinutes,
            account: { fullName: r.name },
          })),
        ),
      },
      account: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'admin-1' }, { id: 'mgr-1' }]),
      },
      notification: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'old' }),
        create: jest.fn().mockImplementation(({ data }) =>
          Promise.resolve({
            id: 'n1',
            ...data,
            leadId: null,
            senderId: null,
            readAt: null,
            createdAt: new Date(),
          }),
        ),
      },
    };
    const realtime = { emitNotificationCreated: jest.fn() };
    const service = new LateCheckinReportService(
      prisma as never,
      realtime as never,
    );
    return { prisma, service };
  }

  it('chỉ lấy lượt còn phút muộn > 0 (lượt đã duyệt hợp lệ về 0 nên không báo), gửi Admin/Quản lý, không gửi trùng trong ngày', async () => {
    const { prisma, service } = setup([{ lateMinutes: 20, name: 'An' }]);

    const r = await service.run(new Date('2026-11-30T15:30:00.000Z'));

    const where = prisma.checkinRecord.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      attendanceDate: new Date('2026-11-30T00:00:00.000Z'),
      isVoided: false,
      lateMinutes: { gt: 0 },
    });
    expect(prisma.account.findMany.mock.calls[0][0].where).toEqual({
      status: 'active',
      role: { in: ['admin', 'manager'] },
    });
    expect(r.notified).toBe(1);
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
  });

  it('không ai đi muộn → không gửi', async () => {
    const { prisma, service } = setup([]);
    const r = await service.run(new Date('2026-11-30T15:30:00.000Z'));
    expect(r.notified).toBe(0);
    expect(prisma.account.findMany).not.toHaveBeenCalled();
  });
});
