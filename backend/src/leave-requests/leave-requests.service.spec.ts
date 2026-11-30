import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { Test } from '@nestjs/testing';
import { LeaveRequestsService } from './leave-requests.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { RealtimeService } from '../realtime/realtime.service';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';

describe('LeaveRequestsService', () => {
  let service: LeaveRequestsService;
  let prisma: {
    account: { findUnique: jest.Mock; findMany: jest.Mock; update: jest.Mock };
    attendanceRecord: {
      findMany: jest.Mock;
      upsert: jest.Mock;
      deleteMany: jest.Mock;
    };
    $transaction: jest.Mock;
    $queryRaw: jest.Mock;
    leaveRequest: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    notification: {
      createMany: jest.Mock;
      findMany: jest.Mock;
      deleteMany: jest.Mock;
    };
  };
  let auditLog: { log: jest.Mock };

  const sale: AuthenticatedUser = {
    id: 'sale-1',
    role: 'sale',
    sessionId: 's1',
  };
  const mkt: AuthenticatedUser = { id: 'mkt-1', role: 'mkt', sessionId: 's2' };
  const leader: AuthenticatedUser = {
    id: 'leader-1',
    role: 'leader',
    sessionId: 's3',
  };
  const otherLeader: AuthenticatedUser = {
    id: 'leader-2',
    role: 'leader',
    sessionId: 's4',
  };
  const admin: AuthenticatedUser = {
    id: 'admin-1',
    role: 'admin',
    sessionId: 's5',
  };
  const manager: AuthenticatedUser = {
    id: 'manager-1',
    role: 'manager',
    sessionId: 's6',
  };

  const baseAccount = {
    id: 'sale-1',
    fullName: 'Sale A',
    role: 'sale',
    avatarUrl: null,
    position: null,
    teamId: 'team-1',
    status: 'active',
    team: { id: 'team-1', name: 'Nhóm 1', leaderId: 'leader-1' },
  };

  const baseRequest = {
    id: 'req-1',
    accountId: 'sale-1',
    recipientText: 'Ban Giám đốc / Quản lý',
    startDate: new Date('2026-08-01T00:00:00.000Z'),
    endDate: new Date('2026-08-03T00:00:00.000Z'),
    daysCount: 3,
    reason: 'Việc gia đình',
    handoverTo: 'Sale B',
    status: 'pending_leader',
    leaderDecisionById: null,
    leaderDecisionAt: null,
    leaderDecision: null,
    leaderNote: null,
    adminDecisionById: null,
    adminDecisionAt: null,
    adminDecision: null,
    adminNote: null,
    createdAt: new Date('2026-07-16T00:00:00.000Z'),
    updatedAt: new Date('2026-07-16T00:00:00.000Z'),
    account: {
      id: 'sale-1',
      fullName: 'Sale A',
      role: 'sale',
      avatarUrl: null,
      position: null,
      team: { name: 'Nhóm 1' },
    },
    leaderDecisionBy: null,
    adminDecisionBy: null,
  };

  beforeEach(async () => {
    prisma = {
      account: {
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({}),
      },
      attendanceRecord: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({}),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest.fn(),
      $queryRaw: jest.fn().mockResolvedValue([]),
      leaveRequest: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
        delete: jest.fn().mockResolvedValue({}),
      },
      notification: {
        createMany: jest.fn().mockResolvedValue({ count: 0 }),
        findMany: jest.fn().mockResolvedValue([]),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    auditLog = { log: jest.fn().mockResolvedValue(undefined) };
    const realtimeService = { emitNotificationCreated: jest.fn() };

    const moduleRef = await Test.createTestingModule({
      providers: [
        LeaveRequestsService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditLogService, useValue: auditLog },
        { provide: RealtimeService, useValue: realtimeService },
      ],
    }).compile();

    service = moduleRef.get(LeaveRequestsService);
    // Transaction giả: chạy thẳng callback với chính bản giả lập prisma.
    prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) =>
      fn(prisma),
    );
  });

  describe('remove', () => {
    it('xoá đơn đã duyệt → huỷ ô chấm công theo đơn và trả lại ngày phép NP', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        status: 'approved',
      });
      prisma.attendanceRecord.findMany.mockResolvedValue([
        { status: 'paid_leave' },
        { status: 'paid_leave' },
        { status: 'unpaid_leave' },
      ]);
      prisma.account.findUnique.mockResolvedValue({ remainingLeaveDays: 1 });

      await service.remove('req-1', admin);

      const where = {
        accountId: 'sale-1',
        date: { gte: baseRequest.startDate, lte: baseRequest.endDate },
        note: 'Theo đơn nghỉ phép đã duyệt',
      };
      expect(prisma.attendanceRecord.deleteMany).toHaveBeenCalledWith({
        where,
      });
      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'sale-1' },
        data: { remainingLeaveDays: 3 },
      });
      expect(prisma.leaveRequest.delete).toHaveBeenCalledWith({
        where: { id: 'req-1' },
      });
    });

    it('xoá đơn chưa duyệt → không đụng bảng chấm công', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue(baseRequest);

      await service.remove('req-1', admin);

      expect(prisma.attendanceRecord.deleteMany).not.toHaveBeenCalled();
      expect(prisma.account.update).not.toHaveBeenCalled();
      expect(prisma.leaveRequest.delete).toHaveBeenCalled();
    });
  });

  describe('create', () => {
    const dto = {
      start_date: '2026-08-01',
      end_date: '2026-08-03',
      reason: 'Việc gia đình',
      handover_to: 'Sale B',
    };

    it('Admin/Quản lý không tạo được đơn (không phải "nhân viên")', async () => {
      await expect(service.create(dto, admin)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(service.create(dto, manager)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('Leader tạo đơn cho chính mình -> status=pending_leader (chính họ là Leader phụ trách), báo CHÍNH HỌ', async () => {
      const leaderAccount = {
        id: 'leader-1',
        fullName: 'Leader A',
        role: 'leader',
        avatarUrl: null,
        position: null,
        teamId: 'team-1',
        status: 'active',
        team: { id: 'team-1', name: 'Nhóm 1', leaderId: 'leader-1' },
      };
      prisma.account.findUnique.mockResolvedValue(leaderAccount);
      prisma.leaveRequest.create.mockResolvedValue({
        ...baseRequest,
        accountId: 'leader-1',
        account: {
          ...baseRequest.account,
          id: 'leader-1',
          fullName: 'Leader A',
          role: 'leader',
        },
      });

      const result = await service.create(dto, leader);

      expect(result.status).toBe('pending_leader');
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            accountId: 'leader-1',
            type: 'leave_request_pending_leader',
          }),
        ],
      });
    });

    it('từ chối nếu ngày kết thúc trước ngày bắt đầu', async () => {
      await expect(
        service.create(
          { ...dto, start_date: '2026-08-05', end_date: '2026-08-01' },
          sale,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('nhóm chưa ghi Leader nhưng có tài khoản vai trò Leader -> vẫn chờ Leader duyệt, báo các Leader đó (2026-11-09)', async () => {
      prisma.account.findUnique.mockResolvedValue({
        ...baseAccount,
        team: { id: 'team-1', name: 'Nhóm 1', leaderId: null },
      });
      prisma.account.findMany.mockResolvedValue([{ id: 'leader-9' }]);
      prisma.leaveRequest.create.mockResolvedValue(baseRequest);

      await service.create(
        {
          start_date: '2026-08-01',
          end_date: '2026-08-03',
          reason: 'Việc gia đình',
          handover_to: 'Sale B',
        },
        sale,
      );

      expect(prisma.account.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            teamId: 'team-1',
            role: 'leader',
            status: 'active',
          }),
        }),
      );
      expect(prisma.leaveRequest.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'pending_leader' }),
        }),
      );
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            accountId: 'leader-9',
            type: 'leave_request_pending_leader',
          }),
        ],
      });
    });

    it('nhóm có Leader -> status=pending_leader, tính đúng số ngày, báo Leader, ghi audit log', async () => {
      prisma.account.findUnique.mockResolvedValue(baseAccount);
      prisma.leaveRequest.create.mockResolvedValue(baseRequest);

      const result = await service.create(dto, sale);

      expect(result.status).toBe('pending_leader');
      expect(result.days_count).toBe(3);
      expect(prisma.leaveRequest.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'pending_leader',
            daysCount: 3,
          }),
        }),
      );
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            accountId: 'leader-1',
            leaveRequestId: 'req-1',
            type: 'leave_request_pending_leader',
          }),
        ],
      });
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'create',
          entityType: 'leave_request',
        }),
      );
    });

    it('nhân viên không thuộc nhóm nào -> status=pending_admin, báo TẤT CẢ Admin', async () => {
      prisma.account.findUnique.mockResolvedValue({
        ...baseAccount,
        teamId: null,
        team: null,
      });
      prisma.leaveRequest.create.mockResolvedValue({
        ...baseRequest,
        status: 'pending_admin',
      });
      prisma.account.findMany.mockResolvedValue([
        { id: 'admin-1' },
        { id: 'admin-2' },
      ]);

      const result = await service.create(dto, mkt);

      expect(result.status).toBe('pending_admin');
      expect(prisma.account.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { role: { in: ['admin', 'manager'] }, status: 'active' },
        }),
      );
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            accountId: 'admin-1',
            type: 'leave_request_pending_admin',
          }),
          expect.objectContaining({
            accountId: 'admin-2',
            type: 'leave_request_pending_admin',
          }),
        ],
      });
    });

    it('nhóm chưa có Leader -> status=pending_admin', async () => {
      prisma.account.findUnique.mockResolvedValue({
        ...baseAccount,
        team: { id: 'team-1', name: 'Nhóm 1', leaderId: null },
      });
      prisma.leaveRequest.create.mockResolvedValue({
        ...baseRequest,
        status: 'pending_admin',
      });

      const result = await service.create(dto, sale);

      expect(result.status).toBe('pending_admin');
    });
  });

  describe('list', () => {
    it('Sale/MKT chỉ thấy đơn của chính mình', async () => {
      prisma.leaveRequest.findMany.mockResolvedValue([]);
      await service.list({}, sale);
      expect(prisma.leaveRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { accountId: 'sale-1' } }),
      );
    });

    it('Leader thấy đơn của thành viên nhóm mình', async () => {
      prisma.account.findUnique.mockResolvedValue({
        id: 'leader-1',
        teamId: 'team-1',
      });
      prisma.leaveRequest.findMany.mockResolvedValue([]);
      await service.list({}, leader);
      expect(prisma.leaveRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { account: { teamId: 'team-1' } } }),
      );
    });

    it('Admin/Quản lý thấy toàn bộ (không lọc theo tài khoản/nhóm)', async () => {
      prisma.leaveRequest.findMany.mockResolvedValue([]);
      await service.list({}, admin);
      expect(prisma.leaveRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: {} }),
      );

      await service.list({}, manager);
      expect(prisma.leaveRequest.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ where: {} }),
      );
    });

    it('lọc theo ngày gửi (date_from/date_to) và trạng thái', async () => {
      prisma.leaveRequest.findMany.mockResolvedValue([]);
      await service.list(
        {
          status_filter: 'approved',
          date_from: '2026-08-01',
          date_to: '2026-08-31',
        },
        admin,
      );
      expect(prisma.leaveRequest.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: 'approved',
            createdAt: {
              gte: new Date('2026-08-01'),
              lte: new Date('2026-08-31'),
            },
          },
        }),
      );
    });
  });

  describe('getById', () => {
    it('không tìm thấy -> NotFoundException', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue(null);
      await expect(service.getById('ghost', sale)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('Sale khác không xem được đơn không phải của mình', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue(baseRequest);
      await expect(
        service.getById('req-1', {
          id: 'sale-2',
          role: 'sale',
          sessionId: 's',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('Leader nhóm khác không xem được', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue(baseRequest);
      prisma.account.findUnique
        .mockResolvedValueOnce({ id: 'leader-2', teamId: 'team-2' }) // leader hiện tại
        .mockResolvedValueOnce({ id: 'sale-1', teamId: 'team-1' }); // chủ đơn

      await expect(
        service.getById('req-1', otherLeader),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('Leader cùng nhóm xem được', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue(baseRequest);
      prisma.account.findUnique
        .mockResolvedValueOnce({ id: 'leader-1', teamId: 'team-1' })
        .mockResolvedValueOnce({ id: 'sale-1', teamId: 'team-1' });

      await expect(service.getById('req-1', leader)).resolves.toBeDefined();
    });

    it('Admin xem được mọi đơn', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue(baseRequest);
      await expect(service.getById('req-1', admin)).resolves.toBeDefined();
    });
  });

  describe('leaderDecide', () => {
    it('không phải Leader -> ForbiddenException', async () => {
      await expect(
        service.leaderDecide('req-1', { decision: 'approved' }, admin),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('không tìm thấy đơn -> NotFoundException', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue(null);
      await expect(
        service.leaderDecide('ghost', { decision: 'approved' }, leader),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('đơn không ở trạng thái pending_leader -> BadRequestException', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      await expect(
        service.leaderDecide('req-1', { decision: 'approved' }, leader),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('Leader không phụ trách nhóm này -> ForbiddenException', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        account: baseAccount,
      });
      await expect(
        service.leaderDecide('req-1', { decision: 'approved' }, otherLeader),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('duyệt -> chuyển pending_admin, báo TẤT CẢ Admin, ghi audit log', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'pending_admin',
      });
      prisma.account.findMany.mockResolvedValue([{ id: 'admin-1' }]);

      const result = await service.leaderDecide(
        'req-1',
        { decision: 'approved' },
        leader,
      );

      expect(result.status).toBe('pending_admin');
      expect(prisma.leaveRequest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'pending_admin',
            leaderDecision: 'approved',
          }),
        }),
      );
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            accountId: 'admin-1',
            type: 'leave_request_pending_admin',
          }),
        ],
      });
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'update',
          fieldChanged: 'leader_decision',
        }),
      );
    });

    it('từ chối -> chuyển rejected, báo người làm đơn, ghi audit log actionType=reject', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'rejected',
      });

      const result = await service.leaderDecide(
        'req-1',
        { decision: 'rejected', note: 'Đợt này bận việc' },
        leader,
      );

      expect(result.status).toBe('rejected');
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            accountId: 'sale-1',
            type: 'leave_request_decided',
          }),
        ],
      });
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({ actionType: 'reject' }),
      );
    });

    it('yêu cầu trực tiếp người dùng (2026-07-16): Leader tự duyệt đơn của CHÍNH MÌNH thành công (họ là Leader phụ trách chính đơn đó)', async () => {
      const ownRequest = {
        ...baseRequest,
        accountId: 'leader-1',
        account: {
          id: 'leader-1',
          fullName: 'Leader A',
          role: 'leader',
          avatarUrl: null,
          position: null,
          team: { id: 'team-1', name: 'Nhóm 1', leaderId: 'leader-1' },
        },
      };
      prisma.leaveRequest.findUnique.mockResolvedValue(ownRequest);
      prisma.leaveRequest.update.mockResolvedValue({
        ...ownRequest,
        status: 'pending_admin',
      });
      prisma.account.findMany.mockResolvedValue([{ id: 'admin-1' }]);

      const result = await service.leaderDecide(
        'req-1',
        { decision: 'approved' },
        leader,
      );

      expect(result.status).toBe('pending_admin');
      expect(prisma.leaveRequest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            leaderDecisionById: 'leader-1',
            leaderDecision: 'approved',
          }),
        }),
      );
    });
  });

  describe('adminDecide', () => {
    it('không phải Admin/Quản lý -> ForbiddenException', async () => {
      await expect(
        service.adminDecide('req-1', { decision: 'approved' }, leader),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('không tìm thấy đơn -> NotFoundException', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue(null);
      await expect(
        service.adminDecide('ghost', { decision: 'approved' }, admin),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('đơn đã duyệt xong -> BadRequestException (đơn chờ Leader thì Admin/Quản lý duyệt tắt được)', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        status: 'approved',
        account: baseAccount,
      });
      await expect(
        service.adminDecide('req-1', { decision: 'approved' }, admin),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('duyệt -> chuyển approved, báo người làm đơn', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'approved',
      });

      const result = await service.adminDecide(
        'req-1',
        { decision: 'approved' },
        admin,
      );

      expect(result.status).toBe('approved');
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            accountId: 'sale-1',
            type: 'leave_request_decided',
            content: 'Đơn xin nghỉ phép của bạn đã được duyệt',
          }),
        ],
      });
    });

    it('từ chối -> chuyển rejected, ghi audit log actionType=reject', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'rejected',
      });

      const result = await service.adminDecide(
        'req-1',
        { decision: 'rejected', note: 'Thiếu nhân sự' },
        admin,
      );

      expect(result.status).toBe('rejected');
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({ actionType: 'reject' }),
      );
    });
  });

  describe('duyệt đồng thời (rà soát 2026-10-30, M1)', () => {
    const p2025 = () =>
      new Prisma.PrismaClientKnownRequestError('not found', {
        code: 'P2025',
        clientVersion: 'test',
      });

    it('adminDecide: UPDATE kèm điều kiện trạng thái; người đến sau nhận 409, không ghi audit/thông báo', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockRejectedValue(p2025());

      await expect(
        service.adminDecide('req-1', { decision: 'rejected' }, admin),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(prisma.leaveRequest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: 'req-1',
            status: { in: ['pending_admin', 'pending_leader'] },
          },
        }),
      );
      expect(auditLog.log).not.toHaveBeenCalled();
    });

    it('leaderDecide: người đến sau nhận 409, không ghi audit', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockRejectedValue(p2025());

      await expect(
        service.leaderDecide('req-1', { decision: 'approved' }, leader),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(prisma.leaveRequest.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'req-1', status: { in: ['pending_leader'] } },
        }),
      );
      expect(auditLog.log).not.toHaveBeenCalled();
    });

    it('duyệt -> tự chấm công: ghi đè ô có sẵn, NP đến hết phép, còn lại N (2026-11-09)', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'approved',
      });
      // Còn 1 ngày phép; đơn 01→03/08 (3 ngày); ngày 01 đang ✓.
      prisma.account.findUnique.mockResolvedValue({
        remainingLeaveDays: 1,
        attendanceTracked: true,
      });
      prisma.attendanceRecord.findMany.mockResolvedValue([
        { date: new Date('2026-08-01T00:00:00.000Z'), status: 'present' },
      ]);

      await service.adminDecide('req-1', { decision: 'approved' }, admin);

      const statuses = prisma.attendanceRecord.upsert.mock.calls.map(
        (call: [{ create: { date: Date; status: string } }]) => [
          call[0].create.date.toISOString().slice(0, 10),
          call[0].create.status,
        ],
      );
      expect(statuses).toEqual([
        ['2026-08-01', 'paid_leave'],
        ['2026-08-02', 'unpaid_leave'],
        ['2026-08-03', 'unpaid_leave'],
      ]);
      expect(prisma.attendanceRecord.upsert.mock.calls[0][0].update).toEqual(
        expect.objectContaining({ status: 'paid_leave' }),
      );
      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'sale-1' },
        data: { remainingLeaveDays: 0 },
      });
    });

    it('duyệt -> ô đã là NP sẵn thì giữ, không trừ phép lần nữa', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'approved',
      });
      prisma.account.findUnique.mockResolvedValue({
        remainingLeaveDays: 5,
        attendanceTracked: true,
      });
      prisma.attendanceRecord.findMany.mockResolvedValue([
        { date: new Date('2026-08-02T00:00:00.000Z'), status: 'paid_leave' },
      ]);

      await service.adminDecide('req-1', { decision: 'approved' }, admin);

      expect(prisma.attendanceRecord.upsert).toHaveBeenCalledTimes(2);
      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'sale-1' },
        data: { remainingLeaveDays: 3 },
      });
    });

    it('duyệt đơn nghỉ thường (không tick Dùng phép) -> chấm N, ô NP cũ hoàn phép (2026-11-30)', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: false,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'approved',
      });
      prisma.account.findUnique.mockResolvedValue({
        remainingLeaveDays: 5,
        attendanceTracked: true,
      });
      prisma.attendanceRecord.findMany.mockResolvedValue([
        { date: new Date('2026-08-02T00:00:00.000Z'), status: 'paid_leave' },
      ]);

      await service.adminDecide('req-1', { decision: 'approved' }, admin);

      const statuses = prisma.attendanceRecord.upsert.mock.calls.map(
        (call: [{ create: { status: string } }]) => call[0].create.status,
      );
      expect(statuses).toEqual([
        'unpaid_leave',
        'unpaid_leave',
        'unpaid_leave',
      ]);
      expect(prisma.account.update).toHaveBeenCalledWith({
        where: { id: 'sale-1' },
        data: { remainingLeaveDays: 6 },
      });
    });

    it('duyệt -> nhân viên đã tắt "Chấm công" thì không chấm', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'approved',
      });
      prisma.account.findUnique.mockResolvedValue({
        remainingLeaveDays: 5,
        attendanceTracked: false,
      });

      await service.adminDecide('req-1', { decision: 'approved' }, admin);

      expect(prisma.attendanceRecord.upsert).not.toHaveBeenCalled();
      expect(prisma.account.update).not.toHaveBeenCalled();
    });

    it('từ chối -> không đụng bảng chấm công', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockResolvedValue({
        ...baseRequest,
        status: 'rejected',
      });

      await service.adminDecide('req-1', { decision: 'rejected' }, admin);

      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.attendanceRecord.upsert).not.toHaveBeenCalled();
    });

    it('lỗi khác P2025 được ném lại nguyên vẹn', async () => {
      prisma.leaveRequest.findUnique.mockResolvedValue({
        ...baseRequest,
        useLeave: true,
        status: 'pending_admin',
        account: baseAccount,
      });
      prisma.leaveRequest.update.mockRejectedValue(new Error('db down'));

      await expect(
        service.adminDecide('req-1', { decision: 'approved' }, admin),
      ).rejects.toThrow('db down');
    });
  });
});
