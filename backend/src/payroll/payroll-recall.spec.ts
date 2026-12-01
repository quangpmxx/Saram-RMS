import { ConflictException } from '@nestjs/common';
import { PayrollService } from './payroll.service';
import type { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';

describe('Thu hồi / gửi lại phiếu lương từng người (2026-12-01)', () => {
  const user = { id: 'acc-1', role: 'accounting' } as AuthenticatedUser;
  function setup(payrollStatus: string) {
    const prisma = {
      payrollSlip: {
        findUnique: jest.fn().mockResolvedValue({
          id: 's1',
          accountId: 'nv-1',
          confirmStatus: 'pending',
          payroll: { status: payrollStatus, month: 11, year: 2026 },
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      notification: {
        create: jest.fn().mockResolvedValue({ id: 'n1' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    const realtime = { emitNotificationCreated: jest.fn() };
    return {
      prisma,
      service: new PayrollService(prisma as never, realtime as never),
    };
  }

  it('thu hồi: phiếu chuyển sang "recalled" (nhân viên không thấy)', async () => {
    const { prisma, service } = setup('sent');
    await service.recallSlip('s1');
    expect(prisma.payrollSlip.update).toHaveBeenCalledWith({
      where: { id: 's1' },
      data: { confirmStatus: 'recalled', respondedAt: null },
    });
  });

  it('chỉ thu hồi được khi bảng lương đang "Đã gửi"', async () => {
    const { service } = setup('draft');
    await expect(service.recallSlip('s1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('gửi lại: về "chưa xác nhận" + báo chuông người đó', async () => {
    const { prisma, service } = setup('sent');
    await service.resendSlip('s1', user);
    expect(prisma.payrollSlip.update.mock.calls[0][0].data.confirmStatus).toBe(
      'pending',
    );
    expect(prisma.notification.create.mock.calls[0][0].data.accountId).toBe(
      'nv-1',
    );
  });
});
