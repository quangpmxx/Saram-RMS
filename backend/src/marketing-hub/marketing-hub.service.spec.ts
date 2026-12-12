import type { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { MarketingHubService, balanceOf } from './marketing-hub.service';
import { decryptToken, encryptToken } from './token-crypto';
import * as fb from './facebook-ads.client';

const KEY = 'k'.repeat(40);
const mkt = { id: 'u1', role: 'mkt', sessionId: 's' } as never;
const other = { id: 'u2', role: 'mkt', sessionId: 's' } as never;
const admin = { id: 'a1', role: 'admin', sessionId: 's' } as never;

function build(prisma: Record<string, unknown>) {
  const config = {
    get: (k: string) => (k === 'MARKETING_TOKEN_KEY' ? KEY : undefined),
  };
  const audit = { log: jest.fn() };
  return new MarketingHubService(
    prisma as never,
    config as never,
    audit as never,
    { emitNotificationCreated: jest.fn() } as never,
  );
}

describe('balanceOf', () => {
  it('không đặt giới hạn → null; có giới hạn → còn lại, không âm', () => {
    expect(balanceOf(null, 100)).toBeNull();
    expect(balanceOf(0, 100)).toBeNull();
    expect(balanceOf(5_000_000, 4_300_000)).toBe(700_000);
    expect(balanceOf(1_000_000, 1_200_000)).toBe(0);
  });
});

describe('token-crypto', () => {
  it('mã hoá rồi giải mã ra đúng token, bản mã không chứa token', () => {
    const enc = encryptToken('EAAB-secret-token-123456', KEY);
    expect(enc).not.toContain('secret');
    expect(decryptToken(enc, KEY)).toBe('EAAB-secret-token-123456');
  });
  it('sai khoá thì không giải mã được', () => {
    expect(() =>
      decryptToken(encryptToken('x'.repeat(30), KEY), 'z'.repeat(40)),
    ).toThrow();
  });
});

describe('MarketingHubService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('connect: bỏ qua tài khoản không phải VNĐ và tài khoản của người khác', async () => {
    jest.spyOn(fb, 'listAdAccounts').mockResolvedValue([
      { externalId: '1', name: 'USD acc', currency: 'USD' },
      { externalId: '2', name: 'Của người khác', currency: 'VND' },
      { externalId: '3', name: 'Mới', currency: 'VND' },
    ]);
    const prisma = {
      adAccount: {
        findUnique: jest.fn(({ where }) =>
          Promise.resolve(
            where.platform_externalId.externalId === '2'
              ? { id: 'x', ownerId: 'u2' }
              : where.id
                ? null
                : null,
          ),
        ),
        create: jest.fn().mockResolvedValue({ id: 'new' }),
      },
    };
    const svc = build(prisma);
    jest.spyOn(svc, 'syncById').mockResolvedValue();
    const res = await svc.connect('t'.repeat(30), mkt);
    expect(res.connected).toBe(1);
    expect(res.skipped.map((s) => s.name)).toEqual([
      'USD acc',
      'Của người khác',
    ]);
    // token lưu mã hoá, không lưu nguyên văn
    expect(
      prisma.adAccount.create.mock.calls[0][0].data.encryptedToken,
    ).not.toContain('ttttt');
  });

  it('MKT không được đồng bộ/gỡ tài khoản của người khác; Admin được', async () => {
    const prisma = {
      adAccount: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'x', ownerId: 'u1', encryptedToken: 'e' }),
        update: jest.fn(),
      },
    };
    const svc = build(prisma);
    await expect(svc.syncNow('x', other)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(svc.disconnect('x', other)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(svc.disconnect('x', admin)).resolves.toEqual({ ok: true });
  });

  it('chỉ Admin đổi người phụ trách', async () => {
    await expect(build({}).changeOwner('x', 'u2', mkt)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('syncNow báo xung đột khi đang đồng bộ', async () => {
    const prisma = {
      adAccount: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: 'x', ownerId: 'u1', encryptedToken: 'e' }),
      },
    };
    const svc = build(prisma);
    (svc as unknown as { syncing: Set<string> }).syncing.add('x');
    await expect(svc.syncNow('x', mkt)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('syncById: lỗi token (190) → status error, ghi last_error, không ném lỗi', async () => {
    const enc = encryptToken('t'.repeat(30), KEY);
    const update = jest.fn();
    const prisma = {
      adAccount: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'x',
          externalId: '9',
          encryptedToken: enc,
          lastSyncAt: null,
          status: 'connected',
        }),
        update,
      },
    };
    jest
      .spyOn(fb, 'fetchDailySpend')
      .mockRejectedValue(new fb.FacebookApiError('Token expired', 190));
    await build(prisma).syncById('x');
    expect(update.mock.calls[0][0].data).toMatchObject({
      status: 'error',
      lastError: 'Token expired',
    });
  });

  it('overview: tài khoản chưa đồng bộ → synced=false, chi tiêu 0, không tự điền số', async () => {
    const prisma = {
      adAccount: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'x',
            name: 'A',
            platform: 'facebook',
            status: 'connected',
            lastSyncAt: null,
            lastError: null,
            owner: { id: 'u1', fullName: 'N' },
          },
        ]),
      },
      adSpendDaily: { findMany: jest.fn().mockResolvedValue([]) },
      adSpendAdsetDaily: { groupBy: jest.fn().mockResolvedValue([]) },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      pancakeConversation: { findMany: jest.fn().mockResolvedValue([]) },
      lead: { count: jest.fn().mockResolvedValue(7) },
      mktCostThreshold: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const r = await build(prisma).overview({
      from: '2026-11-01',
      to: '2026-11-02',
    });
    expect(r).toMatchObject({
      total_spend: 0,
      has_synced_data: false,
      lead_total: 7,
    });
    expect(r.items[0]).toMatchObject({ synced: false, total_spend: 0 });
    expect(r).toMatchObject({ data_by_owner: {}, data_total: 0 });
    expect(JSON.stringify(r)).not.toContain('encrypted');
  });

  it('overview: số data theo nhân viên (nguồn dùng chung không đếm 2 lần), trạng thái TK theo account_status', async () => {
    const base = {
      platform: 'facebook',
      status: 'connected',
      lastSyncAt: new Date(),
      lastError: null,
      ownerId: 'u1',
      owner: { id: 'u1', fullName: 'N' },
      hasActiveCampaign: true,
    };
    const groupBy = jest.fn().mockResolvedValue([
      { mktSourceId: 's1', _count: { _all: 4 } },
      { mktSourceId: 's2', _count: { _all: 3 } },
    ]);
    const prisma = {
      adAccount: {
        findMany: jest.fn().mockResolvedValue([
          {
            ...base,
            id: 'a',
            name: 'A',
            mktSourceId: 's1',
            mktSource: { id: 's1', name: 'P1' },
            fbAccountStatus: 1,
          },
          {
            ...base,
            id: 'b',
            name: 'B',
            mktSourceId: 's1',
            mktSource: { id: 's1', name: 'P1' },
            fbAccountStatus: 3,
          },
          {
            ...base,
            id: 'c',
            name: 'C',
            mktSourceId: 's2',
            ownerId: 'u2',
            owner: { id: 'u2', fullName: 'M' },
            mktSource: { id: 's2', name: 'P2' },
            fbAccountStatus: 2,
          },
        ]),
      },
      adSpendDaily: { findMany: jest.fn().mockResolvedValue([]) },
      adSpendAdsetDaily: { groupBy: jest.fn().mockResolvedValue([]) },
      account: { findMany: jest.fn().mockResolvedValue([]) },
      pancakeConversation: { findMany: jest.fn().mockResolvedValue([]) },
      lead: { count: jest.fn().mockResolvedValue(0), groupBy },
      mktCostThreshold: {
        findFirst: jest.fn().mockResolvedValue({ greenMax: 10, redMin: 20 }),
      },
    };
    const r = await build(prisma).overview({
      from: '2026-11-01',
      to: '2026-11-02',
    });
    expect(groupBy.mock.calls[0][0].where).toMatchObject({
      deletedAt: null,
      mktSourceId: { in: ['s1', 's2'] },
    });
    expect(r.items.map((i) => i.account_health)).toEqual([
      'live',
      'unpaid',
      'die',
    ]);
    expect(r).toMatchObject({ data_by_owner: { u1: 4, u2: 3 }, data_total: 7 });
    expect(r.cost_thresholds).toEqual({ green_max: 10, red_min: 20 });
  });

  it('overview: TKQC dùng chung — camp "[MÃ]" tính cho người có mã, camp không mã + phần lệch cho người phụ trách; data từ camp có mã chuyển sang người đó', async () => {
    const day = new Date('2026-11-01T00:00:00.000Z');
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      adAccount: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'a',
            name: 'Chung',
            platform: 'facebook',
            status: 'connected',
            lastSyncAt: new Date(),
            lastError: null,
            ownerId: 'u1',
            owner: { id: 'u1', fullName: 'Tuấn' },
            mktSourceId: 's1',
            mktSource: { id: 's1', name: 'P1' },
          },
        ]),
      },
      adSpendDaily: {
        findMany: jest.fn().mockResolvedValue([
          { adAccountId: 'a', date: day, spend: 1000 },
          // Ngày chưa có số theo camp → cả ngày cho người phụ trách.
          {
            adAccountId: 'a',
            date: new Date('2026-11-02T00:00:00.000Z'),
            spend: 50,
          },
        ]),
      },
      adSpendAdsetDaily: {
        groupBy: jest.fn().mockResolvedValue([
          {
            adAccountId: 'a',
            date: day,
            campaignName: '[huong] Goertek',
            _sum: { spend: 600 },
          },
          {
            adAccountId: 'a',
            date: day,
            campaignName: 'Luxshare',
            _sum: { spend: 300 },
          },
        ]),
      },
      account: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'u2', fullName: 'Hương', mktCode: 'HUONG' },
          ]),
      },
      pancakeConversation: {
        findMany: jest.fn().mockResolvedValue([
          { leadId: 'l1', adId: 'ad1', lead: { mktSourceId: 's1' } },
          { leadId: 'l1', adId: 'ad1', lead: { mktSourceId: 's1' } },
          { leadId: 'l2', adId: 'ad2', lead: { mktSourceId: 's1' } },
        ]),
      },
      fbAd: {
        findMany: jest.fn().mockResolvedValue([
          { adId: 'ad1', campaignName: '[HUONG] Goertek' },
          { adId: 'ad2', campaignName: 'Luxshare' },
        ]),
      },
      lead: {
        count: jest.fn().mockResolvedValue(0),
        groupBy: jest
          .fn()
          .mockResolvedValue([{ mktSourceId: 's1', _count: { _all: 5 } }]),
      },
      mktCostThreshold: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const r = await build(prisma).overview({
      from: '2026-11-01',
      to: '2026-11-02',
    });
    const byPerson = Object.fromEntries(
      r.spend_splits.map((s) => [s.person.id, s.spend]),
    );
    // Tuấn: 300 (camp không mã) + 100 (lệch ngày 1) + 50 (ngày 2); Hương: 600.
    expect(byPerson).toEqual({ u1: 450, u2: 600 });
    expect(r.total_spend).toBe(1050);
    expect(r.data_by_owner).toEqual({ u1: 4, u2: 1 });
    expect(r.untagged_campaigns).toEqual([
      { ad_account_id: 'a', campaign_name: 'Luxshare', spend: 300 },
    ]);

    // Lọc theo Hương: thấy TKQC chung, tổng chi = phần của Hương.
    const h = await build(prisma).overview({
      from: '2026-11-01',
      to: '2026-11-02',
      owner_id: 'u2',
    });
    expect(h.items.map((i) => i.id)).toEqual(['a']);
    expect(h.total_spend).toBe(600);
    expect(h.data_total).toBe(1);
  });

  it('saveCostThresholds: mốc xanh phải nhỏ hơn mốc đỏ', async () => {
    await expect(build({}).saveCostThresholds(50, 50, admin)).rejects.toThrow(
      'Mốc xanh',
    );
  });
});

describe('MarketingHubService.today', () => {
  /** n người khác nhau + 1 dòng nhập lại của người đầu (không được đếm thêm). */ const people =
    (n: number) => [
      ...Array.from({ length: n }, (_, i) => ({
        phoneNumber: `09${i}`,
        fullName: `P${i}`,
      })),
      ...(n ? [{ phoneNumber: '090', fullName: 'p0' }] : []),
    ];
  it('CP/phỏng vấn = chi tiêu hôm qua ÷ số đưa đón hôm nay; chi phí/data theo hôm nay', async () => {
    const aggregate = jest
      .fn()
      .mockResolvedValueOnce({ _sum: { spend: 600000 } })
      .mockResolvedValueOnce({ _sum: { spend: 900000 } });
    const prisma = {
      adSpendDaily: { aggregate },
      adAccount: {
        findMany: jest.fn().mockResolvedValue([{ mktSourceId: 's1' }]),
      },
      lead: { count: jest.fn().mockResolvedValue(20) },
      shuttleRecord: { findMany: jest.fn().mockResolvedValue(people(3)) },
    };
    const r = await build(prisma).today({ count_by: 'person' });
    expect(r).toMatchObject({
      spend: 600000,
      data_count: 20,
      cost_per_data: 30000,
      yesterday_spend: 900000,
      interview_count: 3,
      cost_per_interview: 300000,
    });
  });

  it('theo khoảng thời gian chung của Dashboard (2026-11-06): chi tiêu [from,to], CP/PV lệch 1 ngày', async () => {
    const aggregate = jest
      .fn()
      .mockResolvedValueOnce({ _sum: { spend: 3000000 } })
      .mockResolvedValueOnce({ _sum: { spend: 2400000 } });
    const shuttleCount = jest.fn().mockResolvedValue(people(8));
    const prisma = {
      adSpendDaily: { aggregate },
      adAccount: {
        findMany: jest.fn().mockResolvedValue([{ mktSourceId: 's1' }]),
      },
      lead: { count: jest.fn().mockResolvedValue(100) },
      shuttleRecord: { findMany: shuttleCount },
    };
    const r = await build(prisma).today({
      from: '2026-11-01',
      to: '2026-11-06',
      count_by: 'person',
    });

    // Chi tiêu trong kỳ: 01→06; chi tiêu dùng cho CP/PV: 31/10→05.
    expect(aggregate.mock.calls[0][0].where.date).toEqual({
      gte: new Date('2026-11-01'),
      lte: new Date('2026-11-06'),
    });
    expect(aggregate.mock.calls[1][0].where.date).toEqual({
      gte: new Date('2026-10-31'),
      lte: new Date('2026-11-05'),
    });
    expect(shuttleCount.mock.calls[0][0].where.date).toEqual({
      gte: new Date('2026-11-01'),
      lte: new Date('2026-11-06'),
    });
    expect(r).toMatchObject({
      spend: 3000000,
      data_count: 100,
      cost_per_data: 30000,
      interview_count: 8,
      cost_per_interview: 300000,
    });
  });

  it('Data thu được đếm MỌI số up trong kỳ, không lọc Nguồn MKT (2026-11-08)', async () => {
    const leadCount = jest.fn().mockResolvedValue(5);
    const prisma = {
      adSpendDaily: {
        aggregate: jest.fn().mockResolvedValue({ _sum: { spend: 0 } }),
      },
      lead: { count: leadCount },
      shuttleRecord: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const r = await build(prisma).today({
      from: '2026-11-01',
      to: '2026-11-06',
    });
    expect(leadCount.mock.calls[0][0].where).not.toHaveProperty('mktSourceId');
    expect(r).toMatchObject({ data_count: 5 });
  });
});

describe('MarketingHubService.campaignData', () => {
  const viewer = { id: 'm1', role: 'manager' } as AuthenticatedUser;
  const row = (owner: string, camp: string | null, total: number) => ({
    owner_id: owner,
    owner_name: owner.toUpperCase(),
    no_ad: false,
    adset_id: camp,
    adset_name: camp ? `Camp ${camp}` : null,
    total,
    red: 1,
    yellow: 2,
    green: 3,
    closed: 0,
  });

  it('trả dòng theo nhân viên + camp, lọc theo nhân viên', async () => {
    const queryRaw = jest
      .fn()
      .mockResolvedValue([
        row('u1', 'c1', 5),
        row('u1', null, 2),
        row('u2', 'c2', 4),
      ]);
    const adsetGroupBy = jest
      .fn()
      .mockResolvedValue([{ adsetId: 'c1', _sum: { spend: 500000 } }]);
    const service = build({
      $queryRaw: queryRaw,
      adSpendAdsetDaily: { groupBy: adsetGroupBy },
      adSpendDaily: { groupBy: jest.fn().mockResolvedValue([]) },
      mktCostThreshold: { findFirst: jest.fn().mockResolvedValue(null) },
    });
    const all = await service.campaignData(
      { from: '2026-11-01', to: '2026-11-02' },
      viewer,
    );
    expect(all.items).toHaveLength(3);
    expect(all.items[0]).toEqual({
      account: null,
      owner: { id: 'u1', full_name: 'U1' },
      no_ad: false,
      adset_id: 'c1',
      adset_name: 'Camp c1',
      total: 5,
      red: 1,
      yellow: 2,
      green: 3,
      closed: 0,
    });
    // Giá số: chi tiêu ad set trong kỳ (chỉ hỏi các ad set có trong bảng).
    expect(adsetGroupBy.mock.calls[0][0].where.adsetId).toEqual({
      in: ['c1', 'c2'],
    });
    expect(all.adset_spend).toEqual({ c1: 500000 });
    expect(all.account_spend).toEqual({});
    const one = await service.campaignData(
      { from: '2026-11-01', to: '2026-11-02', owner_id: 'u2' },
      viewer,
    );
    expect(one.items.map((i) => i.adset_id)).toEqual(['c2']);
  });

  it('ngày bắt đầu sau ngày kết thúc → lỗi', async () => {
    await expect(
      build({}).campaignData({ from: '2026-11-05', to: '2026-11-01' }, viewer),
    ).rejects.toThrow('Ngày bắt đầu');
  });
});

describe('MarketingHubService.resolveUnknownAds', () => {
  afterEach(() => jest.restoreAllMocks());

  it('tra từng mã quảng cáo, thử token tiếp theo khi token trước không đọc được', async () => {
    const t1 = encryptToken('token-1', KEY);
    const t2 = encryptToken('token-2', KEY);
    const upsert = jest.fn().mockResolvedValue({});
    const prisma = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ ad_id: 'ad-1' }, { ad_id: 'ad-2' }]),
      adAccount: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'acc-1', externalId: '111', encryptedToken: t1 },
          { id: 'acc-2', externalId: '222', encryptedToken: t2 },
        ]),
      },
      fbAd: { upsert },
    };
    jest.spyOn(fb, 'fetchAdInfo').mockImplementation((token, adId) => {
      if (adId === 'ad-1' && token === 'token-2')
        return Promise.resolve({
          accountId: '222',
          campaignId: 'c1',
          campaignName: 'Camp A',
          adsetId: 's1',
          adsetName: 'Nhóm A',
        });
      return Promise.reject(new fb.FacebookApiError('Không có quyền', 10));
    });
    const resolved = await build(prisma).resolveUnknownAds();
    expect(resolved).toBe(1);
    expect(upsert).toHaveBeenCalledWith({
      where: { adId: 'ad-1' },
      create: {
        adId: 'ad-1',
        adAccountId: 'acc-2',
        campaignId: 'c1',
        campaignName: 'Camp A',
        adsetId: 's1',
        adsetName: 'Nhóm A',
        lastError: null,
      },
      update: {
        adAccountId: 'acc-2',
        campaignId: 'c1',
        campaignName: 'Camp A',
        adsetId: 's1',
        adsetName: 'Nhóm A',
        lastError: null,
      },
    });
    expect(upsert).toHaveBeenCalledWith({
      where: { adId: 'ad-2' },
      create: { adId: 'ad-2', lastError: 'Không có quyền' },
      update: { lastError: 'Không có quyền' },
    });
  });

  it('không có mã nào cần tra → không gọi Facebook', async () => {
    const spy = jest.spyOn(fb, 'fetchAdInfo');
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([]) };
    expect(await build(prisma).resolveUnknownAds()).toBe(0);
    expect(spy).not.toHaveBeenCalled();
  });

  it('nút Làm mới: tra lại ngay cả mã từng lỗi (bỏ chờ 1 ngày)', async () => {
    const queryRaw = jest.fn().mockResolvedValue([]);
    const svc = build({ $queryRaw: queryRaw });
    await svc.resolveUnknownAds();
    expect(queryRaw.mock.calls[0]).toContain(false);
    expect(await svc.refreshAdsets()).toEqual({ resolved: 0 });
    expect(queryRaw.mock.calls[1]).toContain(true);
  });
});
