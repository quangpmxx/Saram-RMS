import { PayrollService } from './payroll.service';

/**
 * Kiểm phép tính compute() theo mẫu phiếu lương Saram, Prisma giả.
 * Tháng 11/2026: 30 ngày, 5 Chủ nhật → công chuẩn 25.
 */
const day = (d: number) => new Date(Date.UTC(2026, 10, d));

describe('PayrollService.compute', () => {
  function build(
    opts: {
      setting?: object;
      oldSlips?: object[];
      salesImport?: object;
      extraAccounts?: object[];
      status?: string;
      hireDate?: Date;
      statuses?: string[];
    } = {},
  ) {
    const created: any[] = [];
    const updated: any[] = [];
    const components = [
      {
        code: 'PC_CHUYEN_CAN',
        name: 'Phụ cấp chuyên cần',
        nature: 'allowance',
        formula: '0',
        showOnPayslip: true,
      },
      {
        code: 'LUONG_THU_VIEC',
        name: 'Lương thử việc 85%',
        nature: 'income',
        formula: 'LUONG_CO_BAN * 0.85 / CONG_CHUAN * CONG_THU_VIEC',
        showOnPayslip: true,
      },
      {
        code: 'LUONG_CHINH_THUC',
        name: 'Lương chính thức 100%',
        nature: 'income',
        formula: 'LUONG_CO_BAN / CONG_CHUAN * CONG_CHINH_THUC',
        showOnPayslip: true,
      },
      {
        code: 'LUONG_NGHI_LE',
        name: 'Lương nghỉ lễ 100%',
        nature: 'income',
        formula: 'LUONG_CO_BAN / CONG_CHUAN * NGAY_LE',
        showOnPayslip: true,
      },
      {
        code: 'LUONG_NGAY_LE',
        name: 'Lương ngày lễ 200%',
        nature: 'income',
        formula: null,
        showOnPayslip: true,
      },
      {
        code: 'DOANH_SO',
        name: 'Doanh số',
        nature: 'income',
        formula:
          'IF(MUC_HOA_HONG > 0, SO_LAO_DONG * MUC_HOA_HONG, HOA_HONG_DAU + HOA_HONG_GIO)',
        showOnPayslip: true,
      },
      {
        code: 'PC_DIEN_THOAI',
        name: 'Phụ cấp điện thoại',
        nature: 'allowance',
        formula: '0',
        showOnPayslip: true,
      },
      {
        code: 'UNG_LUONG',
        name: 'Ứng lương',
        nature: 'deduction',
        formula: null,
        showOnPayslip: true,
      },
    ];
    // 20 ngày ✓, 2 ngày ½, 1 NP, 1 lễ, 1 nghỉ không phép — rải từ ngày 2.
    const statuses = opts.statuses ?? [
      ...Array(20).fill('present'),
      'half',
      'half',
      'paid_leave',
      'holiday',
      'unpaid_leave',
    ];
    const attendance = statuses.map((status, i) => ({
      accountId: 'a1',
      date: day(i + 2),
      status,
    }));
    const prisma: any = {
      payroll: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'p1',
          year: 2026,
          month: 11,
          status: opts.status ?? 'draft',
        }),
      },
      payrollComponent: {
        count: jest.fn().mockResolvedValue(6),
        findMany: jest.fn().mockResolvedValue(components),
      },
      payrollTemplate: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 't1',
            name: 'Phiếu lương Saram',
            roles: [],
            isDefault: true,
            items: components.map((c) => ({ code: c.code })),
          },
        ]),
      },
      account: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'a1',
            role: 'sale',
            attendanceTracked: true,
            hireDate: opts.hireDate ?? null,
            payrollSetting: {
              baseSalary: 7500000,
              commissionRate: 0,
              templateId: null,
              overrides: {},
              officialDate: null,
              ...opts.setting,
            },
          },
        ]),
      },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue(attendance) },
      salesEntryRecord: {
        findMany: jest.fn().mockResolvedValue([
          // Media / Tuyển dụng: theo giờ × mức của vị trí; Sale: theo đầu lao động.
          { kind: 'media', saleUserId: 'a1', companyId: 'c1', totalHours: 100 },
          {
            kind: 'recruitment',
            saleUserId: 'a1',
            companyId: 'c2',
            totalHours: 50,
          },
          { kind: 'sale', saleUserId: 'a1', companyId: 'c1', totalHours: null },
          { kind: 'sale', saleUserId: 'a1', companyId: null, totalHours: null },
        ]),
      },
      payrollCommissionRate: {
        findMany: jest.fn().mockResolvedValue([
          {
            companyId: 'c1',
            ratePerHead: 60000,
            ratePerHourMedia: 1000,
            ratePerHourRecruitment: 3000,
            ratePerHourShuttle: 0,
          },
          {
            companyId: 'c2',
            ratePerHead: 80000,
            ratePerHourMedia: 0,
            ratePerHourRecruitment: 2000,
            ratePerHourShuttle: 0,
          },
        ]),
      },
      payrollSlip: {
        deleteMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue(opts.oldSlips ?? []),
        findFirst: jest.fn(({ where }: any) =>
          Promise.resolve(
            ((opts.oldSlips ?? []) as any[]).find(
              (s) => s.accountId === where.accountId,
            ) ?? null,
          ),
        ),
        create: jest.fn((a) => created.push(a.data)),
        update: jest.fn((a) => updated.push(a.data)),
      },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    return {
      service: new PayrollService(prisma, {} as never),
      created,
      updated,
    };
  }

  const values = (slip: any) =>
    Object.fromEntries(slip.lines.map((l: any) => [l.code, l.value]));

  it('chưa có ngày chính thức: toàn bộ công tính lương chính thức; NP + lễ vẫn hưởng lương; hoa hồng theo giờ', async () => {
    const { service, created } = build();
    await service.compute('p1');
    const slip = created[0];
    expect(slip.inputs).toMatchObject({
      CONG_CHUAN: 25,
      CONG_THUC_TE: 21,
      CONG_HUONG_LUONG: 23,
      CONG_THU_VIEC: 0,
      CONG_CHINH_THUC: 22,
      SO_LAO_DONG: 4,
      TONG_GIO_DS: 150,
      HOA_HONG_DAU: 60000,
      HOA_HONG_GIO: 200000,
    });
    // 7.500.000 / 25 × 23 = 6.900.000
    expect(values(slip)).toEqual({
      LUONG_THU_VIEC: 0,
      LUONG_CHINH_THUC: 6600000,
      LUONG_NGHI_LE: 300000, // nghỉ lễ L: 7.500.000 / 25 × 1, tách khỏi công chính thức
      LUONG_NGAY_LE: 0,
      DOANH_SO: 260000, // 60.000 (Sale theo đầu) + 200.000 (theo giờ)
      PC_CHUYEN_CAN: 0, // có 1 ngày nghỉ không phép (N) → mất chuyên cần
      PC_DIEN_THOAI: 0,
      UNG_LUONG: 0,
    });
    expect(slip.netPay).toBe(7160000);
  });

  it('chính thức từ ngày 12: công trước đó hưởng 85%; phụ cấp riêng từng người; khoản nhập tay; mức hoa hồng riêng → theo đầu người', async () => {
    const { service, updated } = build({
      setting: {
        officialDate: day(12),
        commissionRate: 50000,
        overrides: { PC_DIEN_THOAI: '1500000' },
      },
      oldSlips: [
        {
          id: 's1',
          accountId: 'a1',
          manualValues: { LUONG_NGAY_LE: 600000, UNG_LUONG: 2000000 },
          confirmStatus: 'confirmed',
          netPay: 1,
        },
      ],
    });
    await service.compute('p1');
    const slip = updated[0];
    // Ngày 2–11 = 10 ngày ✓ (thử việc); còn lại 10 ✓ + 2 × ½ + NP + lễ = 13 công chính thức.
    expect(slip.inputs).toMatchObject({
      CONG_THU_VIEC: 10,
      CONG_CHINH_THUC: 12,
    });
    expect(values(slip)).toEqual({
      LUONG_THU_VIEC: 2550000, // 7.500.000 × 0,85 / 25 × 10
      LUONG_CHINH_THUC: 3600000, // 7.500.000 / 25 × 12 (không gồm ngày lễ)
      LUONG_NGHI_LE: 300000,
      LUONG_NGAY_LE: 600000,
      DOANH_SO: 200000, // 4 người × 50.000
      PC_CHUYEN_CAN: 0, // có N → mất chuyên cần (kể cả mức riêng)
      PC_DIEN_THOAI: 1500000,
      UNG_LUONG: 2000000,
    });
    expect(slip.lines.find((l: any) => l.code === 'UNG_LUONG').manual).toBe(
      true,
    );
    expect(slip.netPay).toBe(
      2550000 + 3600000 + 300000 + 600000 + 200000 + 1500000 - 2000000,
    );
    // Số đổi sau khi nhân viên đã đồng ý → phải xác nhận lại.
    expect(slip.confirmStatus).toBe('pending');
  });

  it('Sale: phụ cấp chuyên cần mặc định 300.000; đặt riêng thì theo mức riêng', async () => {
    const ok = [...Array(22).fill('present'), 'paid_leave', 'holiday'];
    const { service, created } = build({ statuses: ok });
    await service.compute('p1');
    expect(values(created[0]).PC_CHUYEN_CAN).toBe(300000);
    const own = build({
      statuses: ok,
      setting: { overrides: { PC_CHUYEN_CAN: '150000' } },
    });
    await own.service.compute('p1');
    expect(values(own.created[0]).PC_CHUYEN_CAN).toBe(150000);
  });

  it('chuyên cần: N là mất; NP + ½ (0,5) quá 2 ngày là mất; L, B không tính', async () => {
    const run = async (extra: string[]) => {
      const { service, created } = build({
        statuses: [...Array(18).fill('present'), ...extra],
      });
      await service.compute('p1');
      return values(created[0]).PC_CHUYEN_CAN;
    };
    // 2 NP + lễ + nghỉ bù → vẫn đủ.
    expect(
      await run([
        'paid_leave',
        'paid_leave',
        'holiday',
        'holiday',
        'compensatory_leave',
      ]),
    ).toBe(300000);
    // 1 NP + 2 nửa buổi = 2 ngày → vẫn đủ.
    expect(await run(['paid_leave', 'half', 'half'])).toBe(300000);
    // 2 NP + 1 nửa buổi = 2,5 ngày → mất.
    expect(await run(['paid_leave', 'paid_leave', 'half'])).toBe(0);
    // 3 NP → mất.
    expect(await run(['paid_leave', 'paid_leave', 'paid_leave'])).toBe(0);
    // 1 NP + 1 N → mất.
    expect(await run(['paid_leave', 'unpaid_leave'])).toBe(0);
  });

  it('chưa đặt ngày chính thức: = ngày bắt đầu làm + 30 ngày (công trước đó hưởng thử việc)', async () => {
    // Bắt đầu 20/10 → chính thức 19/11: ngày 2–18 = 17 công thử việc; còn lại 3 ✓ + 2 × ½ + NP = 5 (lễ tính riêng).
    const { service, created } = build({
      hireDate: new Date(Date.UTC(2026, 9, 20)),
    });
    await service.compute('p1');
    expect(created[0].inputs).toMatchObject({
      CONG_THU_VIEC: 17,
      CONG_CHINH_THUC: 5,
    });
    // Đặt riêng thì theo ngày đặt riêng.
    const own = build({
      hireDate: new Date(Date.UTC(2026, 9, 20)),
      setting: { officialDate: day(1) },
    });
    await own.service.compute('p1');
    expect(own.created[0].inputs).toMatchObject({ CONG_THU_VIEC: 0 });
  });

  it('nghỉ lễ L: luôn 100% lương cơ bản, kể cả khi cả tháng còn thử việc', async () => {
    const { service, created } = build({
      setting: { officialDate: new Date(Date.UTC(2027, 0, 1)) },
    });
    await service.compute('p1');
    expect(created[0].inputs).toMatchObject({ NGAY_LE: 1, CONG_CHINH_THUC: 0 });
    expect(values(created[0]).LUONG_NGHI_LE).toBe(300000); // 7.500.000 / 25 × 1
  });

  it('bảng lương đã gửi: chỉ làm lại được phiếu đã thu hồi, tính riêng người đó', async () => {
    const old = {
      id: 's1',
      accountId: 'a1',
      manualValues: {},
      confirmStatus: 'recalled',
      netPay: 1,
    };
    const { service, updated } = build({ status: 'sent', oldSlips: [old] });
    await service.compute('p1', 'a1');
    expect(updated).toHaveLength(1);
    expect(updated[0].confirmStatus).toBeUndefined(); // vẫn "đã thu hồi" tới khi gửi lại

    const notRecalled = build({
      status: 'sent',
      oldSlips: [{ ...old, confirmStatus: 'confirmed' }],
    });
    await expect(notRecalled.service.compute('p1', 'a1')).rejects.toThrow(
      'thu hồi',
    );
    await expect(
      build({ status: 'sent' }).service.compute('p1'),
    ).rejects.toThrow('mở chốt');
  });
});

describe('PayrollService.compute — file doanh số Sale + Leader / Quản lý', () => {
  it('DS Sale lấy từ file (thay dòng Sale ở Nhập doanh số); SO_LD_TEAM theo nhóm, SO_LD_TOAN_BO cả văn phòng', async () => {
    const created: any[] = [];
    const member = (id: string, role: string, teamId: string | null) => ({
      id,
      role,
      attendanceTracked: true,
      teamId,
      payrollSetting: null,
    });
    const prisma: any = {
      payroll: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'p1',
          year: 2026,
          month: 11,
          office: 'hanoi',
          status: 'draft',
          salesImport: {
            rate_ct: 100000,
            rate_tv: 70000,
            groups: [
              { name: 'LS A', account_id: 'a1', ct: 3, tv: 1, rows: 6 },
              { name: 'LS B', account_id: 'a2', ct: 2, tv: 0, rows: 2 },
              { name: 'LS C', account_id: 'a5', ct: 1, tv: 0, rows: 1 }, // nhóm khác
              { name: 'LS ?', account_id: null, ct: 9, tv: 0, rows: 9 }, // chưa chọn
              { name: 'LS Ngoài', account_id: 'zz', ct: 4, tv: 0, rows: 4 }, // ngoài VP
            ],
          },
        }),
      },
      payrollComponent: {
        count: jest.fn().mockResolvedValue(1),
        findMany: jest.fn().mockResolvedValue([
          {
            code: 'DOANH_SO',
            name: 'Doanh số',
            nature: 'income',
            formula: 'HOA_HONG_DAU',
            showOnPayslip: true,
          },
        ]),
      },
      payrollTemplate: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 't1',
            name: 'Mẫu',
            roles: [],
            isDefault: true,
            items: [{ code: 'DOANH_SO' }],
          },
        ]),
      },
      account: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            member('a1', 'sale', 'team1'),
            member('a2', 'sale', 'team1'),
            member('a3', 'leader', 'team1'),
            member('a4', 'manager', null),
            member('a5', 'sale', 'team2'),
          ]),
      },
      attendanceRecord: { findMany: jest.fn().mockResolvedValue([]) },
      salesEntryRecord: {
        findMany: jest.fn().mockResolvedValue([
          // Dòng Sale ở trang Nhập doanh số bị bỏ qua khi đã có file.
          { kind: 'sale', saleUserId: 'a1', companyId: null, totalHours: null },
        ]),
      },
      payrollCommissionRate: { findMany: jest.fn().mockResolvedValue([]) },
      payrollSlip: {
        deleteMany: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn((a) => created.push(a.data)),
        update: jest.fn(),
      },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    await new PayrollService(prisma, {} as never).compute('p1');
    // Tính lại cả bảng: bỏ phiếu của người VP khác.
    expect(prisma.payrollSlip.deleteMany).toHaveBeenCalledWith({
      where: { payrollId: 'p1', account: { office: { not: 'hanoi' } } },
    });
    const inputs = (id: string) =>
      created.find((s) => s.accountId === id).inputs;
    expect(inputs('a1')).toMatchObject({
      SO_LAO_DONG: 4,
      SO_LD_CT: 3,
      SO_LD_TV: 1,
      HOA_HONG_DAU: 370000, // 3 × 100.000 + 1 × 70.000
      SO_LD_TEAM: 6, // a1 4 + a2 2
      SO_LD_TOAN_BO: 7, // + a5 1; bỏ tên chưa chọn và người ngoài VP
    });
    expect(inputs('a3')).toMatchObject({ SO_LD_TEAM: 6, HOA_HONG_DAU: 0 });
    expect(inputs('a4')).toMatchObject({ SO_LD_TEAM: 0, SO_LD_TOAN_BO: 7 });
    // Lương cơ bản mặc định: Sale chưa đặt riêng = 7.000.000; vị trí khác = 0.
    expect(inputs('a1').LUONG_CO_BAN).toBe(7000000);
    expect(inputs('a4').LUONG_CO_BAN).toBe(0);
    expect(inputs('a5')).toMatchObject({ SO_LD_TEAM: 1 });
  });
});

describe('PayrollService — chặn xoá gây lỗi bảng lương', () => {
  it('không xoá được mẫu mặc định', async () => {
    const prisma: any = {
      payrollTemplate: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 't1', name: 'Mặc định', isDefault: true }),
      },
      $transaction: jest.fn(),
    };
    await expect(
      new PayrollService(prisma, {} as never).deleteTemplate('t1'),
    ).rejects.toThrow('mẫu mặc định');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('không xoá được thành phần còn được công thức khác / công thức riêng dùng', async () => {
    const build = (formula: string | null, override: string | null) => {
      const prisma: any = {
        payrollComponent: {
          findUnique: jest
            .fn()
            .mockResolvedValue({ id: 'c1', code: 'PC_A', name: 'Phụ cấp A' }),
          findMany: jest.fn().mockResolvedValue([{ name: 'Tổng PC', formula }]),
          delete: jest.fn(),
        },
        payrollTemplate: {
          findMany: jest.fn().mockResolvedValue([{ name: 'M', items: [] }]),
        },
        payrollAccountSetting: {
          findMany: jest.fn().mockResolvedValue(
            override
              ? [
                  {
                    overrides: { X: override },
                    account: { fullName: 'Nguyễn Văn B' },
                  },
                ]
              : [],
          ),
        },
      };
      return { prisma, service: new PayrollService(prisma, {} as never) };
    };
    await expect(
      build('PC_A + 1', null).service.deleteComponent('c1'),
    ).rejects.toThrow('Tổng PC');
    await expect(
      build(null, 'PC_A * 2').service.deleteComponent('c1'),
    ).rejects.toThrow('Nguyễn Văn B');
    const ok = build('PC_AB + 1', null); // mã khác (PC_AB) không tính là đang dùng
    await ok.service.deleteComponent('c1');
    expect(ok.prisma.payrollComponent.delete).toHaveBeenCalled();
  });
});

describe('PayrollService.bulkBaseSalary', () => {
  it('đặt cùng lương cơ bản cho nhiều người, chỉ đổi lương cơ bản (giữ cài đặt khác)', async () => {
    const upsert = jest.fn((a) => a);
    const prisma: any = {
      payrollAccountSetting: { upsert },
      $transaction: jest.fn().mockResolvedValue([]),
    };
    const res = await new PayrollService(prisma, {} as never).bulkBaseSalary({
      account_ids: ['a1', 'a2', 'a1'],
      base_salary: 7000000,
    });
    expect(res).toEqual({ updated: 2 });
    expect(upsert).toHaveBeenCalledTimes(2);
    expect(upsert.mock.calls[0][0].update).toEqual({ baseSalary: 7000000 });
  });
});
