import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CheckinService } from './checkin.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';

const CHROME_WINDOWS_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const MAC_SAFARI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

describe('CheckinService (Phase 1+2+3+4)', () => {
  let service: CheckinService;
  let prisma: {
    account: { findUnique: jest.Mock; findMany: jest.Mock };
    checkinRecord: {
      findUnique: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
    };
    companyLocationConfig: {
      findFirst: jest.Mock;
      update: jest.Mock;
      create: jest.Mock;
    };
    attendanceRecord: { createMany: jest.Mock; deleteMany: jest.Mock };
    dutyRoster: { findUnique: jest.Mock };
    accountDevice: { upsert: jest.Mock; findMany: jest.Mock };
  };
  let auditLog: { log: jest.Mock };

  // 10:00 giờ VN (03:00 UTC) ngày 15/07/2026 — cùng ngày ở cả UTC lẫn Asia/Ho_Chi_Minh.
  const NOW = new Date('2026-07-15T03:00:00.000Z');
  const TODAY_UTC_MIDNIGHT = new Date('2026-07-15T00:00:00.000Z');

  const sale: AuthenticatedUser = {
    id: 'sale-1',
    role: 'sale',
    sessionId: 's1',
  };
  const leader: AuthenticatedUser = {
    id: 'leader-1',
    role: 'leader',
    sessionId: 's2',
  };
  const admin: AuthenticatedUser = {
    id: 'admin-1',
    role: 'admin',
    sessionId: 's3',
  };
  const manager: AuthenticatedUser = {
    id: 'manager-1',
    role: 'manager',
    sessionId: 's4',
  };

  const COMPANY_LOCATION = {
    id: 'company-1',
    address: '123 Đường ABC, Quận 1, TP.HCM',
    latitude: 10.0,
    longitude: 106.0,
    allowedRadius: 100,
    updatedById: 'admin-1',
    updatedAt: NOW,
    updatedBy: { fullName: 'Admin Root' },
  };

  beforeEach(async () => {
    jest.useFakeTimers().setSystemTime(NOW);

    prisma = {
      account: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'leader-1', teamId: 'team-1' }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      checkinRecord: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
      },
      companyLocationConfig: {
        findFirst: jest.fn().mockResolvedValue(COMPANY_LOCATION),
        update: jest.fn(),
        create: jest.fn(),
      },
      attendanceRecord: {
        createMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      dutyRoster: { findUnique: jest.fn().mockResolvedValue(null) },
      accountDevice: {
        upsert: jest.fn().mockResolvedValue({}),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    auditLog = { log: jest.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      providers: [
        CheckinService,
        { provide: PrismaService, useValue: prisma },
        { provide: AuditLogService, useValue: auditLog },
      ],
    }).compile();

    service = moduleRef.get(CheckinService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function createDto(
    overrides: Partial<{
      latitude: number;
      longitude: number;
      accuracy: number;
    }> = {},
  ) {
    return {
      latitude: 10.0,
      longitude: 106.0,
      accuracy: 15,
      ...overrides,
    };
  }

  it('1) Trong bán kính, accuracy tốt, CÓ User-Agent -> "valid", lưu đúng IP + thiết bị/trình duyệt parse từ header', async () => {
    prisma.checkinRecord.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'rec-1', ...data, createdAt: NOW }),
    );

    const result = await service.checkin(
      createDto({ latitude: 10.0001, longitude: 106.0001 }),
      sale,
      '203.0.113.5',
      ANDROID_UA,
    );

    expect(result.status).toBe('valid');
    expect(result.ip_address).toBe('203.0.113.5');
    expect(result.operating_system).toBe('Android');
    expect(result.browser).toBe('Chrome 126.0.0.0');
    expect(result.user_agent).toBe(ANDROID_UA);
  });

  it('lưu mã thiết bị trình duyệt gửi lên (bắt trùng thiết bị thay cho trùng IP, 2026-11-30)', async () => {
    prisma.checkinRecord.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'rec-1', ...data, createdAt: NOW }),
    );

    const result = await service.checkin(
      {
        ...createDto({ latitude: 10.0001, longitude: 106.0001 }),
        device_id: 'dev-abc12345',
      },
      sale,
      '203.0.113.5',
      ANDROID_UA,
    );

    expect(result.device_id).toBe('dev-abc12345');
  });

  describe('Chấm công phần mềm (2026-11-30)', () => {
    const echoCreate = () =>
      prisma.checkinRecord.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'rec-a', ...data, createdAt: NOW }),
      );
    const checkinNow = (dto = createDto()) =>
      service.checkin(dto, sale, '1.1.1.1', ANDROID_UA);

    it('hợp lệ + đúng giờ -> tự tick 1 công vào bảng thủ công (không ghi đè ô có sẵn)', async () => {
      echoCreate();
      prisma.account.findUnique.mockResolvedValue({ attendanceTracked: true });
      prisma.companyLocationConfig.findFirst.mockResolvedValue({
        ...COMPANY_LOCATION,
        workStartTime: '10:00',
      });

      const result = await checkinNow();

      expect(result.late_minutes).toBe(0);
      expect(prisma.attendanceRecord.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            accountId: 'sale-1',
            date: TODAY_UTC_MIDNIGHT,
            status: 'present',
          }),
        ],
        skipDuplicates: true,
      });
    });

    it('muộn dưới 1 tiếng -> ghi số phút muộn, KHÔNG tick công (phạt tiền)', async () => {
      echoCreate();
      prisma.account.findUnique.mockResolvedValue({ attendanceTracked: true });
      // Check in 10:00 giờ VN, giờ đi làm 09:30 -> muộn 30 phút.
      prisma.companyLocationConfig.findFirst.mockResolvedValue({
        ...COMPANY_LOCATION,
        workStartTime: '09:30',
      });

      const result = await checkinNow();

      expect(result.late_minutes).toBe(30);
      expect(prisma.attendanceRecord.createMany).not.toHaveBeenCalled();
    });

    it('muộn từ 1 tiếng (trong bán kính) -> tự chấm ½ công (nghỉ nửa buổi)', async () => {
      echoCreate();
      prisma.account.findUnique.mockResolvedValue({ attendanceTracked: true });
      // Check in 10:00 giờ VN, giờ đi làm 08:00 -> muộn 120 phút.
      prisma.companyLocationConfig.findFirst.mockResolvedValue({
        ...COMPANY_LOCATION,
        workStartTime: '08:00',
        dutyStartTime: '10:00',
      });

      const result = await checkinNow();

      expect(result.late_minutes).toBe(120);
      expect(prisma.attendanceRecord.createMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            status: 'half',
            note: 'Đi muộn từ 1 tiếng — nghỉ nửa buổi',
          }),
        ],
        skipDuplicates: true,
      });
    });

    // NOW = Thứ 4 15/07/2026 → tuần bắt đầu Thứ 2 13/07, ô "3_morning".
    const WEEK_MONDAY = new Date('2026-07-13T00:00:00.000Z');

    it('người trực ca Sáng hôm nay (Lịch trực) dùng giờ trực -> đúng giờ, tick công', async () => {
      echoCreate();
      prisma.account.findUnique.mockResolvedValue({ attendanceTracked: true });
      prisma.companyLocationConfig.findFirst.mockResolvedValue({
        ...COMPANY_LOCATION,
        workStartTime: '08:00',
        dutyStartTime: '10:00',
      });
      prisma.dutyRoster.findUnique.mockResolvedValue({
        cells: { '3_morning': ['a:sale-1'] },
      });

      const result = await checkinNow();

      expect(prisma.dutyRoster.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { weekStart: WEEK_MONDAY } }),
      );
      expect(result.late_minutes).toBe(0);
      expect(prisma.attendanceRecord.createMany).toHaveBeenCalled();
    });

    it('ô trực chọn cả nhóm -> thành viên nhóm đó dùng giờ trực', async () => {
      echoCreate();
      prisma.account.findUnique.mockResolvedValue({
        attendanceTracked: true,
        teamId: 'team-2',
      });
      prisma.companyLocationConfig.findFirst.mockResolvedValue({
        ...COMPANY_LOCATION,
        workStartTime: '08:00',
        dutyStartTime: '10:00',
      });
      prisma.dutyRoster.findUnique.mockResolvedValue({
        cells: { '3_morning': ['t:team-2'] },
      });

      const result = await checkinNow();

      expect(result.late_minutes).toBe(0);
    });

    it('trực ca khác (Trưa/Tối) không dùng giờ trực sáng', async () => {
      echoCreate();
      prisma.account.findUnique.mockResolvedValue({ attendanceTracked: true });
      prisma.companyLocationConfig.findFirst.mockResolvedValue({
        ...COMPANY_LOCATION,
        workStartTime: '08:00',
        dutyStartTime: '10:00',
      });
      prisma.dutyRoster.findUnique.mockResolvedValue({
        cells: { '3_noon': ['a:sale-1'] },
      });

      const result = await checkinNow();

      expect(result.late_minutes).toBe(120);
    });

    it('ngoài vị trí -> KHÔNG tick công', async () => {
      echoCreate();
      prisma.account.findUnique.mockResolvedValue({ attendanceTracked: true });

      await checkinNow(createDto({ latitude: 10.005, longitude: 106.005 }));

      expect(prisma.attendanceRecord.createMany).not.toHaveBeenCalled();
    });

    it('người đã tắt "Chấm công" -> không tick', async () => {
      echoCreate();
      prisma.account.findUnique.mockResolvedValue({ attendanceTracked: false });

      await checkinNow();

      expect(prisma.attendanceRecord.createMany).not.toHaveBeenCalled();
    });
  });

  it('2) Ngoài bán kính, accuracy tốt -> "outside_company", VẪN check-in thành công', async () => {
    prisma.checkinRecord.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'rec-2', ...data, createdAt: NOW }),
    );

    const result = await service.checkin(
      createDto({ latitude: 10.005, longitude: 106.005 }),
      sale,
      '203.0.113.5',
      ANDROID_UA,
    );

    expect(result.status).toBe('outside_company');
    expect(result.distance_from_company_meters).toBeGreaterThan(500);
  });

  it('3) Accuracy > 100m -> "needs_verification" dù trong bán kính', async () => {
    prisma.checkinRecord.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'rec-3', ...data, createdAt: NOW }),
    );

    const result = await service.checkin(
      createDto({ latitude: 10.0001, longitude: 106.0001, accuracy: 150 }),
      sale,
      '203.0.113.5',
      ANDROID_UA,
    );

    expect(result.status).toBe('needs_verification');
  });

  it('4) THIẾU User-Agent -> chặn (không xác định được là điện thoại, 2026-12-04)', async () => {
    await expect(
      service.checkin(createDto(), sale, '203.0.113.5', undefined),
    ).rejects.toThrow('Chỉ chấm công được bằng điện thoại hoặc máy tính bảng');
    expect(prisma.checkinRecord.create).not.toHaveBeenCalled();
  });

  describe('Chỉ chấm công bằng điện thoại + danh sách thiết bị (2026-12-04)', () => {
    const echoCreate = () =>
      prisma.checkinRecord.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'rec-d', ...data, createdAt: NOW }),
      );

    it('máy tính Windows -> chặn, ghi log từ chối', async () => {
      await expect(
        service.checkin(createDto(), sale, '1.1.1.1', CHROME_WINDOWS_UA),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.checkinRecord.create).not.toHaveBeenCalled();
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({ actionType: 'reject' }),
      );
    });

    it('máy Mac không cảm ứng -> chặn; có cảm ứng (iPad) -> cho chấm, ghi máy là iPad', async () => {
      await expect(
        service.checkin(createDto(), sale, '1.1.1.1', MAC_SAFARI_UA),
      ).rejects.toThrow(ForbiddenException);

      echoCreate();
      await service.checkin(
        { ...createDto(), device_id: 'dev-ipad1234', is_touch: true },
        sale,
        '1.1.1.1',
        MAC_SAFARI_UA,
      );
      expect(prisma.accountDevice.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            accountId_deviceId: {
              accountId: 'sale-1',
              deviceId: 'dev-ipad1234',
            },
          },
          create: expect.objectContaining({
            device: 'iPad',
            operatingSystem: 'iPadOS',
          }),
        }),
      );
    });

    it('check in bằng điện thoại -> ghi mã máy vào danh sách', async () => {
      echoCreate();
      await service.checkin(
        { ...createDto(), device_id: 'dev-phone123' },
        sale,
        '1.1.1.1',
        ANDROID_UA,
      );
      expect(prisma.accountDevice.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            accountId: 'sale-1',
            deviceId: 'dev-phone123',
            device: 'Điện thoại Android',
          }),
        }),
      );
    });

    it('ghi thiết bị lỗi -> vẫn chấm công được', async () => {
      echoCreate();
      prisma.accountDevice.upsert.mockRejectedValue(new Error('db down'));
      const result = await service.checkin(
        { ...createDto(), device_id: 'dev-phone123' },
        sale,
        '1.1.1.1',
        ANDROID_UA,
      );
      expect(result.id).toBe('rec-d');
    });

    it('reportDevice: máy tính bỏ qua, điện thoại ghi nhận', async () => {
      await expect(
        service.reportDevice(
          { device_id: 'dev-pc123456' },
          sale,
          '1.1.1.1',
          CHROME_WINDOWS_UA,
        ),
      ).resolves.toEqual({ recorded: false });
      expect(prisma.accountDevice.upsert).not.toHaveBeenCalled();

      await expect(
        service.reportDevice(
          { device_id: 'dev-phone123' },
          sale,
          '1.1.1.1',
          ANDROID_UA,
        ),
      ).resolves.toEqual({ recorded: true });
      expect(prisma.accountDevice.upsert).toHaveBeenCalledTimes(1);
    });

    it('listDevices: chỉ người có quyền checkin.manage; báo máy dùng chung nhiều tài khoản', async () => {
      await expect(service.listDevices(sale)).rejects.toThrow(
        ForbiddenException,
      );

      const row = (accountId: string, fullName: string, deviceId: string) => ({
        id: `${accountId}-${deviceId}`,
        accountId,
        deviceId,
        device: 'iPhone',
        operatingSystem: 'iOS',
        browser: 'Safari 17.0',
        firstSeenAt: NOW,
        lastSeenAt: NOW,
        account: { fullName },
      });
      prisma.accountDevice.findMany.mockResolvedValue([
        row('a', 'Nguyễn A', 'dev-1'),
        row('a', 'Nguyễn A', 'dev-2'),
        row('b', 'Trần B', 'dev-2'),
      ]);
      const list = await service.listDevices(admin);
      expect(list.map((d) => d.shared_with)).toEqual([
        [],
        ['Trần B'],
        ['Nguyễn A'],
      ]);
    });
  });

  it('5) Chưa cấu hình vị trí công ty -> chặn Check in', async () => {
    prisma.companyLocationConfig.findFirst.mockResolvedValue(null);

    await expect(
      service.checkin(createDto(), sale, '1.2.3.4', ANDROID_UA),
    ).rejects.toThrow('Quản trị viên chưa thiết lập vị trí văn phòng của bạn');
  });

  it('5b) Check in so với vị trí của ĐÚNG văn phòng mà tài khoản thuộc về', async () => {
    prisma.account.findUnique.mockResolvedValue({ office: 'bac_ninh' });
    prisma.companyLocationConfig.findFirst.mockResolvedValue(null);

    await expect(
      service.checkin(createDto(), sale, '1.2.3.4', ANDROID_UA),
    ).rejects.toThrow('Quản trị viên chưa thiết lập vị trí văn phòng của bạn');
    expect(prisma.companyLocationConfig.findFirst).toHaveBeenCalledWith({
      where: { office: 'bac_ninh' },
    });
  });

  it('5c) Tài khoản cũ (chưa có văn phòng) dùng vị trí VP Hà Nội', async () => {
    prisma.account.findUnique.mockResolvedValue(null);
    prisma.companyLocationConfig.findFirst.mockResolvedValue(null);

    await expect(
      service.checkin(createDto(), sale, '1.2.3.4', ANDROID_UA),
    ).rejects.toThrow();
    expect(prisma.companyLocationConfig.findFirst).toHaveBeenCalledWith({
      where: { office: 'hanoi' },
    });
  });

  it('6) Admin không được Check in', async () => {
    await expect(
      service.checkin(createDto(), admin, '1.2.3.4', ANDROID_UA),
    ).rejects.toThrow(ForbiddenException);
  });

  it('6b) Quản lý không được Check in', async () => {
    await expect(
      service.checkin(
        createDto(),
        { id: 'mgr-1', role: 'manager', sessionId: 's' },
        '1.2.3.4',
        ANDROID_UA,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('6c) Mọi vị trí khác Admin/Quản lý đều qua được bước kiểm tra vị trí (vd NV Media, Kế toán)', async () => {
    // Chặn ở bước SAU (chưa cài vị trí văn phòng) — chứng tỏ không còn bị chặn vì vị trí.
    prisma.companyLocationConfig.findFirst.mockResolvedValue(null);
    for (const role of [
      'media_staff',
      'accounting',
      'shuttle_staff',
    ] as const) {
      await expect(
        service.checkin(
          createDto(),
          { id: `${role}-1`, role, sessionId: 's' },
          '1.2.3.4',
          ANDROID_UA,
        ),
      ).rejects.toThrow(
        'Quản trị viên chưa thiết lập vị trí văn phòng của bạn',
      );
    }
  });

  it('7) Check-in lần 2 trong ngày bị từ chối, ghi audit log "reject" (Mục 9)', async () => {
    prisma.checkinRecord.findFirst.mockResolvedValue({
      id: 'rec-existing',
      accountId: 'sale-1',
      attendanceDate: TODAY_UTC_MIDNIGHT,
      isVoided: false,
    });

    await expect(
      service.checkin(createDto(), sale, '1.2.3.4', ANDROID_UA),
    ).rejects.toThrow('Bạn đã Check in hôm nay rồi');
    expect(prisma.checkinRecord.create).not.toHaveBeenCalled();
    expect(auditLog.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actionType: 'reject',
        entityType: 'checkin_record',
      }),
    );
  });

  it('7b) Check-in thành công ghi audit log "create" (Mục 9)', async () => {
    prisma.checkinRecord.create.mockImplementation(({ data }) =>
      Promise.resolve({ id: 'rec-7b', ...data, createdAt: NOW }),
    );

    await service.checkin(
      createDto({ latitude: 10.0001, longitude: 106.0001 }),
      sale,
      '1.2.3.4',
      ANDROID_UA,
    );

    expect(auditLog.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actionType: 'create',
        entityType: 'checkin_record',
        entityId: 'rec-7b',
      }),
    );
  });

  describe('getStatus()', () => {
    it('8) Trả về IP/thiết bị/trình duyệt PREVIEW suy từ request hiện tại (không lưu gì)', async () => {
      const status = await service.getStatus(
        sale,
        '198.51.100.9',
        CHROME_WINDOWS_UA,
      );

      expect(status.ip_address).toBe('198.51.100.9');
      expect(status.operating_system).toBe('Windows');
      expect(status.browser).toBe('Chrome 126.0.0.0');
      expect(prisma.checkinRecord.create).not.toHaveBeenCalled();
    });
  });

  describe('listRecords() — Mục 11', () => {
    const teamMember = (
      id: string,
      overrides: Partial<Record<string, unknown>> = {},
    ) => ({
      id,
      fullName: `Nhân viên ${id}`,
      avatarUrl: null,
      role: 'sale',
      position: null,
      teamId: 'team-1',
      status: 'active',
      team: { id: 'team-1', name: 'Nhóm Sale 1' },
      ...overrides,
    });

    const fullCheckinRecord = (
      accountId: string,
      overrides: Partial<Record<string, unknown>> = {},
    ) => ({
      id: `rec-${accountId}`,
      accountId,
      attendanceDate: TODAY_UTC_MIDNIGHT,
      checkedInAt: NOW,
      latitude: 10.0001,
      longitude: 106.0001,
      accuracy: 15,
      resolvedAddress: 'Địa chỉ test',
      companyLatitude: 10.0,
      companyLongitude: 106.0,
      allowedRadius: 100,
      distanceFromCompany: 15,
      status: 'valid',
      ipAddress: '203.0.113.5',
      userAgent: CHROME_WINDOWS_UA,
      device: 'Máy tính',
      operatingSystem: 'Windows',
      browser: 'Chrome 126.0.0.0',
      createdAt: NOW,
      ...overrides,
    });

    it('9) Admin xem được toàn bộ, ĐẦY ĐỦ chi tiết GPS/IP/thiết bị của người khác (Mục 10)', async () => {
      prisma.account.findMany.mockResolvedValue([
        teamMember('sale-1'),
        teamMember('sale-2'),
      ]);
      prisma.checkinRecord.findMany.mockResolvedValue([
        fullCheckinRecord('sale-1'),
      ]);

      const result = await service.listRecords({ date: '2026-07-15' }, admin);

      expect(result.employees).toHaveLength(2);
      const row = result.employees.find((e) => e.account_id === 'sale-1');
      expect(row?.checkin?.latitude).toBe(10.0001);
      expect(row?.checkin?.ip_address).toBe('203.0.113.5');
    });

    it('10-13) [2026-07-24, yêu cầu trực tiếp người dùng: "Trang chấm công GPS chỉ có quản lý và admin xem được, còn lại không ai có quyền"] Leader/Sale/MKT bị từ chối xem trang quản lý Check in (siết lại từ Mục 10 gốc — trước đây Leader/Nhân viên được xem phạm vi giới hạn)', async () => {
      await expect(
        service.listRecords({ date: '2026-07-15' }, leader),
      ).rejects.toThrow(ForbiddenException);
      await expect(
        service.listRecords({ date: '2026-07-15' }, sale),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.account.findMany).not.toHaveBeenCalled();
    });

    it('Quản lý (manager) vẫn xem được đầy đủ chi tiết như Admin', async () => {
      prisma.account.findMany.mockResolvedValue([teamMember('sale-1')]);
      prisma.checkinRecord.findMany.mockResolvedValue([
        fullCheckinRecord('sale-1'),
      ]);

      const result = await service.listRecords({ date: '2026-07-15' }, manager);

      const row = result.employees[0];
      expect(row.checkin?.latitude).toBe(10.0001);
      expect(row.checkin?.ip_address).toBe('203.0.113.5');
    });

    it('14) Lọc trạng thái "not_checked_in" -> chỉ trả nhân viên CHƯA có bản ghi ngày đó', async () => {
      prisma.account.findMany.mockResolvedValue([
        teamMember('sale-1'),
        teamMember('sale-2'),
      ]);
      prisma.checkinRecord.findMany.mockResolvedValue([
        fullCheckinRecord('sale-1'),
      ]);

      const result = await service.listRecords(
        { date: '2026-07-15', status_filter: 'not_checked_in' },
        admin,
      );

      expect(result.employees).toHaveLength(1);
      expect(result.employees[0].account_id).toBe('sale-2');
    });

    it('15) Lọc trạng thái "outside_company" -> chỉ trả bản ghi đúng trạng thái đó', async () => {
      prisma.account.findMany.mockResolvedValue([
        teamMember('sale-1'),
        teamMember('sale-2'),
      ]);
      prisma.checkinRecord.findMany.mockResolvedValue([
        fullCheckinRecord('sale-1', { status: 'outside_company' }),
        fullCheckinRecord('sale-2', { status: 'valid' }),
      ]);

      const result = await service.listRecords(
        { date: '2026-07-15', status_filter: 'outside_company' },
        admin,
      );

      expect(result.employees).toHaveLength(1);
      expect(result.employees[0].account_id).toBe('sale-1');
    });

    it('16) Không phân trang — trả toàn bộ nhân viên trong phạm vi 1 lần (yêu cầu trực tiếp người dùng: quy mô chỉ vài chục nhân viên/ngày)', async () => {
      prisma.account.findMany.mockResolvedValue([
        teamMember('sale-1'),
        teamMember('sale-2'),
        teamMember('sale-3'),
      ]);

      const result = await service.listRecords({ date: '2026-07-15' }, admin);
      expect(result.employees).toHaveLength(3);
      expect(result).not.toHaveProperty('total');
      expect(result).not.toHaveProperty('page');
    });
  });

  describe('company location config (Mục 7)', () => {
    it('16) Chỉ Admin/Quản lý xem/sửa được cấu hình vị trí công ty', async () => {
      await expect(service.getCompanyLocation(sale)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.getCompanyLocation(manager)).resolves.toBeDefined();
      await expect(service.getCompanyLocation(admin)).resolves.toBeDefined();

      const dto = {
        address: 'Địa chỉ mới',
        latitude: 10.1,
        longitude: 106.1,
        allowed_radius_meters: 150,
      };
      await expect(service.updateCompanyLocation(dto, leader)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('updateCompanyLocation() — ghi audit log (Mục 9)', () => {
    it('18) Đổi cấu hình vị trí công ty được ghi audit log "update"', async () => {
      prisma.companyLocationConfig.update.mockResolvedValue({
        ...COMPANY_LOCATION,
        address: 'Địa chỉ sửa',
      });

      await service.updateCompanyLocation(
        {
          address: 'Địa chỉ sửa',
          latitude: 10.2,
          longitude: 106.2,
          allowed_radius_meters: 200,
        },
        admin,
      );

      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'update',
          entityType: 'company_location_config',
        }),
      );
    });
  });

  describe('reset() — Mục 8 (Admin Reset)', () => {
    const activeRecord = {
      id: 'rec-active',
      accountId: 'sale-1',
      attendanceDate: TODAY_UTC_MIDNIGHT,
      isVoided: false,
    };

    it('19) Admin Reset kèm lý do -> đánh dấu is_voided=true, KHÔNG xóa cứng, ghi audit log đầy đủ (kịch bản 7, Mục 13)', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue(activeRecord);

      const result = await service.reset(
        'rec-active',
        'Nhân viên báo mất GPS, cần chấm lại',
        admin,
      );

      expect(result).toEqual({ success: true });
      expect(prisma.checkinRecord.update).toHaveBeenCalledWith({
        where: { id: 'rec-active' },
        data: expect.objectContaining({
          isVoided: true,
          voidedById: 'admin-1',
          voidReason: 'Nhân viên báo mất GPS, cần chấm lại',
        }),
      });
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'admin-1',
          actionType: 'update',
          entityType: 'checkin_record',
          entityId: 'rec-active',
        }),
      );
      // KHÔNG có lệnh xóa nào được gọi — bản ghi cũ vẫn còn lại làm lịch sử.
      expect(prisma.checkinRecord.create).not.toHaveBeenCalled();
    });

    it('Reset -> bỏ ô ✓ phần mềm đã tự tick (chỉ ô tự động, giữ ô sửa tay) (2026-11-30)', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue(activeRecord);
      prisma.attendanceRecord.deleteMany.mockResolvedValue({ count: 1 });

      await service.reset('rec-active', 'Chấm nhầm', admin);

      expect(prisma.attendanceRecord.deleteMany).toHaveBeenCalledWith({
        where: {
          accountId: activeRecord.accountId,
          date: activeRecord.attendanceDate,
          OR: [
            { status: 'present', note: 'Tự chấm theo Check in GPS' },
            { status: 'half', note: 'Đi muộn từ 1 tiếng — nghỉ nửa buổi' },
          ],
        },
      });
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          actionType: 'delete',
          entityType: 'attendance_record',
        }),
      );
    });

    it('20) Leader/Nhân viên KHÔNG được tự Reset (Mục 8: "Không cho Leader hoặc nhân viên tự Reset")', async () => {
      await expect(
        service.reset('rec-active', 'lý do', leader),
      ).rejects.toThrow(ForbiddenException);
      await expect(service.reset('rec-active', 'lý do', sale)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.checkinRecord.update).not.toHaveBeenCalled();
    });

    it('21) Reset bản ghi không tồn tại hoặc đã bị voided trước đó -> NotFoundException', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue(null);
      await expect(
        service.reset('rec-khong-ton-tai', 'lý do', admin),
      ).rejects.toThrow(NotFoundException);

      prisma.checkinRecord.findUnique.mockResolvedValue({
        ...activeRecord,
        isVoided: true,
      });
      await expect(service.reset('rec-active', 'lý do', admin)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('22) Sau khi Reset, nhân viên Check in lại được trong ngày (checkin() không còn thấy bản ghi active cũ)', async () => {
      // Mô phỏng: sau Reset, findFirst({isVoided:false}) không tìm thấy gì nữa.
      prisma.checkinRecord.findFirst.mockResolvedValue(null);
      prisma.checkinRecord.create.mockImplementation(({ data }) =>
        Promise.resolve({ id: 'rec-new-after-reset', ...data, createdAt: NOW }),
      );

      const result = await service.checkin(
        createDto({ latitude: 10.0001, longitude: 106.0001 }),
        sale,
        '1.2.3.4',
        ANDROID_UA,
      );

      expect(result.id).toBe('rec-new-after-reset');
    });
  });

  describe('approveAsValid() — yêu cầu trực tiếp người dùng (2026-07-16)', () => {
    const flaggedRecord = {
      id: 'rec-flagged',
      accountId: 'sale-1',
      attendanceDate: TODAY_UTC_MIDNIGHT,
      checkedInAt: NOW,
      latitude: 10.005,
      longitude: 106.005,
      accuracy: 150,
      resolvedAddress: 'Địa chỉ test',
      companyLatitude: 10.0,
      companyLongitude: 106.0,
      allowedRadius: 100,
      distanceFromCompany: 800,
      status: 'needs_verification' as const,
      ipAddress: '203.0.113.5',
      userAgent: CHROME_WINDOWS_UA,
      device: 'Máy tính',
      operatingSystem: 'Windows',
      browser: 'Chrome 126.0.0.0',
      createdAt: NOW,
      isVoided: false,
    };

    it('23) Admin chuyển bản ghi "Cần xác minh"/"Ngoài công ty" sang "Hợp lệ", ghi audit log', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue(flaggedRecord);
      prisma.checkinRecord.update.mockResolvedValue({
        ...flaggedRecord,
        status: 'valid',
      });

      const result = await service.approveAsValid('rec-flagged', admin);

      expect(result.status).toBe('valid');
      expect(prisma.checkinRecord.update).toHaveBeenCalledWith({
        where: { id: 'rec-flagged' },
        data: { status: 'valid' },
      });
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'admin-1',
          actionType: 'update',
          entityType: 'checkin_record',
          entityId: 'rec-flagged',
          fieldChanged: 'status',
          oldValue: 'needs_verification',
        }),
      );
    });

    it('24) Leader/Nhân viên KHÔNG được tự xác nhận trạng thái', async () => {
      await expect(
        service.approveAsValid('rec-flagged', leader),
      ).rejects.toThrow(ForbiddenException);
      await expect(service.approveAsValid('rec-flagged', sale)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.checkinRecord.update).not.toHaveBeenCalled();
    });

    it('25) Bản ghi không tồn tại hoặc đã bị Reset (voided) -> NotFoundException', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue(null);
      await expect(
        service.approveAsValid('rec-khong-ton-tai', admin),
      ).rejects.toThrow(NotFoundException);

      prisma.checkinRecord.findUnique.mockResolvedValue({
        ...flaggedRecord,
        isVoided: true,
      });
      await expect(
        service.approveAsValid('rec-flagged', admin),
      ).rejects.toThrow(NotFoundException);
    });

    it('26) Bản ghi đã "Hợp lệ" -> idempotent, không gọi update/audit log thừa', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue({
        ...flaggedRecord,
        status: 'valid',
      });

      const result = await service.approveAsValid('rec-flagged', admin);

      expect(result.status).toBe('valid');
      expect(prisma.checkinRecord.update).not.toHaveBeenCalled();
      expect(auditLog.log).not.toHaveBeenCalled();
    });

    it('Duyệt hợp lệ người đi muộn -> thành đúng giờ (0 phút) và tick công như bình thường (2026-11-30)', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue({
        ...flaggedRecord,
        status: 'valid',
        lateMinutes: 25,
      });
      prisma.checkinRecord.update.mockImplementation(({ data }) =>
        Promise.resolve({ ...flaggedRecord, ...data }),
      );
      prisma.account.findUnique.mockResolvedValue({ attendanceTracked: true });

      const result = await service.approveAsValid('rec-flagged', admin);

      expect(prisma.checkinRecord.update).toHaveBeenCalledWith({
        where: { id: 'rec-flagged' },
        data: { status: 'valid', lateMinutes: 0 },
      });
      expect(result.late_minutes).toBe(0);
      expect(prisma.attendanceRecord.createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: [expect.objectContaining({ status: 'present' })],
          skipDuplicates: true,
        }),
      );
    });
  });

  describe('updateNote() — yêu cầu trực tiếp người dùng (2026-07-16, cột "Ghi chú")', () => {
    const record = {
      id: 'rec-1',
      accountId: 'sale-1',
      attendanceDate: TODAY_UTC_MIDNIGHT,
      checkedInAt: NOW,
      latitude: 10.0,
      longitude: 106.0,
      accuracy: 20,
      resolvedAddress: 'Địa chỉ test',
      companyLatitude: 10.0,
      companyLongitude: 106.0,
      allowedRadius: 100,
      distanceFromCompany: 10,
      status: 'valid' as const,
      ipAddress: '203.0.113.5',
      userAgent: CHROME_WINDOWS_UA,
      device: 'Máy tính',
      operatingSystem: 'Windows',
      browser: 'Chrome 126.0.0.0',
      note: null,
      createdAt: NOW,
      isVoided: false,
    };

    it('Admin sửa ghi chú thành công, ghi audit log đầy đủ', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue(record);
      prisma.checkinRecord.update.mockResolvedValue({
        ...record,
        note: 'Nhân viên xin xác nhận có mặt thật dù GPS lệch',
      });

      const result = await service.updateNote(
        'rec-1',
        'Nhân viên xin xác nhận có mặt thật dù GPS lệch',
        admin,
      );

      expect(result.note).toBe(
        'Nhân viên xin xác nhận có mặt thật dù GPS lệch',
      );
      expect(prisma.checkinRecord.update).toHaveBeenCalledWith({
        where: { id: 'rec-1' },
        data: {
          note: 'Nhân viên xin xác nhận có mặt thật dù GPS lệch',
        },
      });
      expect(auditLog.log).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'admin-1',
          actionType: 'update',
          entityType: 'checkin_record',
          entityId: 'rec-1',
          fieldChanged: 'note',
          oldValue: '',
          newValue: 'Nhân viên xin xác nhận có mặt thật dù GPS lệch',
        }),
      );
    });

    it('Gửi chuỗi rỗng (hoặc toàn khoảng trắng) -> lưu null (xóa ghi chú)', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue({
        ...record,
        note: 'Ghi chú cũ',
      });
      prisma.checkinRecord.update.mockResolvedValue({ ...record, note: null });

      await service.updateNote('rec-1', '   ', admin);

      expect(prisma.checkinRecord.update).toHaveBeenCalledWith({
        where: { id: 'rec-1' },
        data: { note: null },
      });
    });

    it('Leader/Nhân viên KHÔNG được sửa ghi chú', async () => {
      await expect(service.updateNote('rec-1', 'x', leader)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(service.updateNote('rec-1', 'x', sale)).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.checkinRecord.update).not.toHaveBeenCalled();
    });

    it('Bản ghi không tồn tại -> NotFoundException', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue(null);
      await expect(
        service.updateNote('rec-khong-ton-tai', 'x', admin),
      ).rejects.toThrow(NotFoundException);
    });

    it('Bản ghi đã bị Reset (voided) VẪN sửa được ghi chú (không chặn theo isVoided, khác reset()/approveAsValid())', async () => {
      prisma.checkinRecord.findUnique.mockResolvedValue({
        ...record,
        isVoided: true,
      });
      prisma.checkinRecord.update.mockResolvedValue({
        ...record,
        isVoided: true,
        note: 'x',
      });

      const result = await service.updateNote('rec-1', 'x', admin);

      expect(result.note).toBe('x');
    });
  });
});
