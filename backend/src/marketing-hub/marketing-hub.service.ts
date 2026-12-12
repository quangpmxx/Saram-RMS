import { can } from '../common/permissions/capability-catalog';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { RealtimeService } from '../realtime/realtime.service';
import { toNotificationResponse } from '../notification/dto/notification-response.dto';
import { AuthenticatedUser } from '../common/interfaces/jwt-payload.interface';
import { vnDayRange } from '../care-warehouse/care-time.util';
import { decryptToken, encryptToken } from './token-crypto';
import {
  FacebookApiError,
  FbAdAccount,
  fetchAccountHealth,
  fetchAdInfo,
  fetchAdsetStatuses,
  setAdsetStatus,
  fetchDailySpend,
  fetchAdsetDailySpend,
  FbAdsetDailySpend,
  listAdAccounts,
} from './facebook-ads.client';
import {
  MKT_CODE_RE,
  normalizeMktCode,
  personForCampaign,
} from './mkt-code.util';
import {
  MarketingPeriodQueryDto,
  OverviewQueryDto,
} from './dto/marketing-hub.dto';
import { countShuttlePersons } from '../shuttle/shuttle-person.util';

const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_SYNC_DAYS = 30;
const RESYNC_DAYS = 3; // Meta có thể điều chỉnh số liệu những ngày gần nhất
const vnToday = () =>
  new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const vnDaysAgo = (n: number) =>
  new Date(Date.now() + 7 * 3600_000 - n * DAY_MS).toISOString().slice(0, 10);

/** Mốc cảnh báo số dư giới hạn chi tiêu (VNĐ), từ cao xuống thấp. */
export const BALANCE_ALERT_LEVELS = [1_000_000, 800_000, 500_000, 200_000];

/** Số dư còn lại của giới hạn chi tiêu; null = tài khoản không đặt giới hạn. */
export function balanceOf(
  cap: number | null | { toString(): string },
  spent: number | null | { toString(): string },
): number | null {
  const c = cap === null ? 0 : Number(cap);
  if (!(c > 0)) return null;
  return Math.max(0, c - (spent === null ? 0 : Number(spent)));
}

/** account_status Facebook → Live ADS / Chưa thanh toán / Die ADS. */
export function accountHealth(
  code: number | null,
): 'live' | 'unpaid' | 'die' | null {
  if (code === null) return null;
  if (code === 1 || code === 201) return 'live'; // ACTIVE, ANY_ACTIVE
  if ([3, 8, 9].includes(code)) return 'unpaid'; // UNSETTLED, PENDING_SETTLEMENT, IN_GRACE_PERIOD
  return 'die'; // DISABLED, PENDING_RISK_REVIEW, CLOSED…
}

@Injectable()
export class MarketingHubService implements OnApplicationBootstrap {
  private readonly logger = new Logger(MarketingHubService.name);
  private resolvingAds = false;
  /** Khoá trong bộ nhớ: không đồng bộ 2 lần cùng lúc 1 tài khoản (backend chạy 1 bản). */
  private readonly syncing = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditLogService,
    private readonly realtime: RealtimeService,
  ) {}

  /** Khởi động xong 30 giây thì tra camp cho mã quảng cáo chưa biết (không chặn khởi động). */
  onApplicationBootstrap(): void {
    setTimeout(() => void this.resolveUnknownAds(), 30_000).unref();
  }

  private tokenKey(): string {
    const key = this.config.get<string>('MARKETING_TOKEN_KEY');
    if (!key || key.length < 32) {
      throw new ServiceUnavailableException(
        'Chưa cấu hình MARKETING_TOKEN_KEY (≥ 32 ký tự) trên máy chủ',
      );
    }
    return key;
  }

  private assertCanManage(
    account: { ownerId: string },
    user: AuthenticatedUser,
  ) {
    if (!can(user, 'mkt.assign_owner') && account.ownerId !== user.id) {
      throw new ForbiddenException(
        'Bạn chỉ được thao tác tài khoản quảng cáo của mình',
      );
    }
  }

  /** Liên kết bằng token: lấy các tài khoản VNĐ token truy cập được, mỗi tài khoản đúng 1 người phụ trách. */
  async connect(accessToken: string, user: AuthenticatedUser) {
    const key = this.tokenKey();
    let found: FbAdAccount[];
    try {
      found = await listAdAccounts(accessToken.trim());
    } catch (e) {
      throw new BadRequestException(
        e instanceof FacebookApiError
          ? `Facebook từ chối token: ${e.message}`
          : 'Không kết nối được tới Facebook',
      );
    }
    const encrypted = encryptToken(accessToken.trim(), key);
    const connected: string[] = [];
    const skipped: { name: string; reason: string }[] = [];

    for (const fb of found) {
      if (fb.currency !== 'VND') {
        skipped.push({
          name: fb.name,
          reason: `Tiền tệ ${fb.currency}, hệ thống chỉ hỗ trợ VNĐ`,
        });
        continue;
      }
      const where = {
        platform_externalId: {
          platform: 'facebook' as const,
          externalId: fb.externalId,
        },
      };
      const existing = await this.prisma.adAccount.findUnique({ where });
      if (
        existing &&
        existing.ownerId !== user.id &&
        !can(user, 'mkt.assign_owner')
      ) {
        skipped.push({
          name: fb.name,
          reason: 'Đã có nhân viên khác phụ trách',
        });
        continue;
      }
      try {
        const row = existing
          ? await this.prisma.adAccount.update({
              where: { id: existing.id },
              data: {
                // Giữ tên đã đổi trong phần mềm (2026-12-08), không lấy lại tên Facebook.
                encryptedToken: encrypted,
                status: 'connected',
                lastError: null,
              },
            })
          : await this.prisma.adAccount.create({
              data: {
                platform: 'facebook',
                externalId: fb.externalId,
                name: fb.name,
                currency: fb.currency,
                ownerId: user.id,
                encryptedToken: encrypted,
              },
            });
        connected.push(row.id);
        await this.audit.log({
          accountId: user.id,
          actionType: existing ? 'update' : 'create',
          entityType: 'ad_account',
          entityId: row.id,
          fieldChanged: 'connect',
          oldValue: undefined,
          newValue: fb.name,
        });
      } catch (e) {
        // Hai người cùng liên kết 1 tài khoản cùng lúc → unique (platform, externalId) chặn bản ghi trùng.
        if ((e as { code?: string }).code === 'P2002') {
          skipped.push({
            name: fb.name,
            reason: 'Đã có nhân viên khác phụ trách',
          });
        } else throw e;
      }
    }
    for (const id of connected) await this.syncById(id);
    return { connected: connected.length, skipped };
  }

  async syncNow(id: string, user: AuthenticatedUser) {
    const account = await this.prisma.adAccount.findUnique({ where: { id } });
    if (!account)
      throw new NotFoundException('Không tìm thấy tài khoản quảng cáo');
    this.assertCanManage(account, user);
    if (!account.encryptedToken)
      throw new BadRequestException('Tài khoản đã gỡ liên kết');
    if (this.syncing.has(id))
      throw new ConflictException('Đang đồng bộ, vui lòng chờ');
    await this.syncById(id);
    void this.resolveUnknownAds();
    return { ok: true };
  }

  /** Đồng bộ 1 tài khoản; lỗi được ghi vào last_error, không ném ra ngoài. */
  async syncById(id: string): Promise<void> {
    if (this.syncing.has(id)) return;
    this.syncing.add(id);
    try {
      const account = await this.prisma.adAccount.findUnique({ where: { id } });
      if (!account?.encryptedToken) return;
      try {
        const token = decryptToken(account.encryptedToken, this.tokenKey());
        const since = vnDaysAgo(
          account.lastSyncAt ? RESYNC_DAYS : FIRST_SYNC_DAYS,
        );
        const rows = await fetchDailySpend(
          token,
          account.externalId,
          since,
          vnToday(),
        );
        // Chi tiêu theo ad set (giá số ad set + chia TKQC dùng chung theo mã MKT, 2026-11-30). Chưa có lần nào →
        // lấy 30 ngày. Lỗi riêng phần này không làm hỏng đồng bộ (thiếu thì tính cho người phụ trách).
        const hasCampaignRows = await this.prisma.adSpendAdsetDaily.findFirst({
          where: { adAccountId: id },
          select: { id: true },
        });
        const campaignSince = vnDaysAgo(
          hasCampaignRows ? RESYNC_DAYS : FIRST_SYNC_DAYS,
        );
        let campaignRows: FbAdsetDailySpend[] | null = null;
        try {
          campaignRows = await fetchAdsetDailySpend(
            token,
            account.externalId,
            campaignSince,
            vnToday(),
          );
        } catch (e) {
          this.logger.warn(
            `Không lấy được chi tiêu theo ad set của TKQC ${id}: ${String(e)}`,
          );
        }
        const health = await fetchAccountHealth(token, account.externalId);
        const remaining = balanceOf(health.spendCap, health.amountSpent);
        // Mốc thấp nhất mà số dư đang nằm dưới; tụt xuống mốc mới thấp hơn mốc đã báo thì báo lại.
        const newLevel =
          remaining === null
            ? null
            : ([...BALANCE_ALERT_LEVELS].reverse().find((l) => remaining < l) ??
              null);
        const campaignOps = campaignRows
          ? [
              this.prisma.adSpendAdsetDaily.deleteMany({
                where: {
                  adAccountId: id,
                  date: { gte: new Date(campaignSince) },
                },
              }),
              this.prisma.adSpendAdsetDaily.createMany({
                data: campaignRows.map((c) => ({
                  adAccountId: id,
                  date: new Date(c.date),
                  campaignId: c.campaignId,
                  campaignName: c.campaignName,
                  adsetId: c.adsetId,
                  adsetName: c.adsetName,
                  spend: c.spend,
                })),
                skipDuplicates: true,
              }),
            ]
          : [];
        await this.prisma.$transaction([
          ...campaignOps,
          ...rows.map((r) =>
            this.prisma.adSpendDaily.upsert({
              where: {
                adAccountId_date: { adAccountId: id, date: new Date(r.date) },
              },
              create: {
                adAccountId: id,
                date: new Date(r.date),
                spend: r.spend,
                impressions: r.impressions,
                clicks: r.clicks,
              },
              update: {
                spend: r.spend,
                impressions: r.impressions,
                clicks: r.clicks,
                syncedAt: new Date(),
              },
            }),
          ),
        ]);
        await this.prisma.adAccount.update({
          where: { id },
          data: {
            status: 'connected',
            lastSyncAt: new Date(),
            lastError: null,
            fbAccountStatus: health.accountStatus,
            hasActiveCampaign: health.hasActiveCampaign,
            spendCap: health.spendCap,
            amountSpent: health.amountSpent,
            balanceAlertLevel: newLevel,
          },
        });
        if (newLevel !== null && remaining !== null) {
          const prev = account.balanceAlertLevel;
          if (prev === null || newLevel < prev)
            await this.notifyLowBalance(account, remaining, newLevel);
        }
      } catch (e) {
        const invalid = e instanceof FacebookApiError && e.isTokenInvalid;
        const message =
          e instanceof FacebookApiError
            ? e.message
            : 'Đồng bộ thất bại (lỗi hệ thống)';
        this.logger.warn(`Đồng bộ tài khoản quảng cáo ${id} lỗi: ${message}`);
        await this.prisma.adAccount.update({
          where: { id },
          data: {
            status: invalid ? 'error' : account.status,
            lastError: message.slice(0, 500),
          },
        });
      }
    } finally {
      this.syncing.delete(id);
    }
  }

  /** Báo chuông người phụ trách TKQC + Admin/Quản lý; lỗi gửi không làm hỏng đồng bộ. */
  private async notifyLowBalance(
    account: { id: string; name: string; ownerId: string },
    remaining: number,
    level: number,
  ): Promise<void> {
    try {
      const managers = await this.prisma.account.findMany({
        where: { role: { in: ['admin', 'manager'] }, status: 'active' },
        select: { id: true },
      });
      const ids = [...new Set([account.ownerId, ...managers.map((m) => m.id)])];
      const fmt = (n: number) => Math.round(n).toLocaleString('vi-VN');
      const content =
        `TKQC "${account.name}" còn ${fmt(remaining)}đ giới hạn chi tiêu (dưới mốc ${fmt(level)}đ)`.slice(
          0,
          500,
        );
      const now = new Date();
      for (const accountId of ids) {
        const notification = await this.prisma.notification.create({
          data: {
            accountId,
            type: 'ad_balance_low',
            channel: 'in_app',
            content,
            scheduledAt: now,
            sentAt: now,
            status: 'sent',
            meta: { link: '/marketing-hub', ad_account_id: account.id },
          },
          include: {
            sender: {
              select: { id: true, fullName: true, role: true, avatarUrl: true },
            },
          },
        });
        this.realtime.emitNotificationCreated(
          toNotificationResponse(notification),
          null,
        );
      }
    } catch (error) {
      this.logger.error('Gửi cảnh báo số dư TKQC thất bại', error as Error);
    }
  }

  /** Tự đồng bộ mỗi 30 phút. */
  @Cron('*/30 * * * *', { timeZone: 'Asia/Ho_Chi_Minh' })
  async syncAll(): Promise<void> {
    const ids = await this.prisma.adAccount.findMany({
      where: { status: 'connected', encryptedToken: { not: null } },
      select: { id: true },
    });
    for (const { id } of ids) await this.syncById(id);
    try {
      await this.discoverNew();
    } catch (e) {
      this.logger.warn(`Quét tài khoản quảng cáo mới lỗi: ${String(e)}`);
    }
    await this.resolveUnknownAds();
  }

  /**
   * Tra camp cho các mã quảng cáo Pancake chưa biết bằng cách hỏi thẳng Facebook từng mã,
   * thử lần lượt các token TKQC đã lưu (2026-11-21 — lấy danh sách theo TKQC không đủ).
   * Mỗi lượt tối đa 200 mã; mã tra không được thì thử lại sau 1 ngày. Trả về số mã ra tên camp.
   */
  async resolveUnknownAds(retryFailedNow = false): Promise<number> {
    if (this.resolvingAds) return 0;
    this.resolvingAds = true;
    let resolved = 0;
    try {
      const pending = await this.prisma.$queryRaw<{ ad_id: string }[]>`
        SELECT DISTINCT pc.ad_id
          FROM pancake_conversations pc
          LEFT JOIN fb_ads fa ON fa.ad_id = pc.ad_id
         WHERE pc.ad_id IS NOT NULL
           AND (fa.ad_id IS NULL
                -- Chưa có tên nhóm quảng cáo: mã tra thành công trước đây (chưa lấy ad set) tra lại
                -- ngay; mã tra lỗi thì đợi 1 ngày.
                OR (fa.adset_name IS NULL
                    AND (fa.last_error IS NULL OR ${retryFailedNow}::boolean
                         OR fa.updated_at < (now() AT TIME ZONE 'UTC') - interval '1 day')))
         LIMIT 200`;
      if (pending.length === 0) return 0;
      const accounts = await this.prisma.adAccount.findMany({
        where: { status: 'connected', encryptedToken: { not: null } },
        select: { id: true, externalId: true, encryptedToken: true },
      });
      const key = this.tokenKey();
      const tokens = [
        ...new Set(accounts.map((a) => decryptToken(a.encryptedToken!, key))),
      ];
      if (tokens.length === 0) return 0;
      const accountIdByExternal = new Map(
        accounts.map((a) => [a.externalId, a.id]),
      );
      const badTokens = new Set<string>();
      for (const { ad_id: adId } of pending) {
        let info: Awaited<ReturnType<typeof fetchAdInfo>> | null = null;
        let lastError = 'Không token nào đọc được quảng cáo này';
        for (const token of tokens) {
          if (badTokens.has(token)) continue;
          try {
            info = await fetchAdInfo(token, adId);
            break;
          } catch (e) {
            if (e instanceof FacebookApiError) {
              if (e.isTokenInvalid) badTokens.add(token);
              lastError = e.message;
            } else {
              lastError = 'Lỗi kết nối Facebook';
            }
          }
        }
        const data = info
          ? {
              adAccountId:
                (info.accountId && accountIdByExternal.get(info.accountId)) ??
                null,
              campaignId: info.campaignId?.slice(0, 64) ?? null,
              campaignName: info.campaignName?.slice(0, 255) ?? null,
              adsetId: info.adsetId?.slice(0, 64) ?? null,
              adsetName: info.adsetName?.slice(0, 255) ?? null,
              lastError: null,
            }
          : { lastError: lastError.slice(0, 255) };
        await this.prisma.fbAd.upsert({
          where: { adId },
          create: { adId, ...data },
          update: data,
        });
        if (info?.adsetName) resolved++;
      }
      this.logger.log(
        `Tra camp quảng cáo: ${resolved}/${pending.length} mã ra tên nhóm quảng cáo`,
      );
    } catch (e) {
      this.logger.warn(
        `Tra camp quảng cáo lỗi: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      this.resolvingAds = false;
    }
    return resolved;
  }

  /** Nút Làm mới của bảng Data theo ad set: tra lại ngay mọi mã chưa có tên ad set (kể cả mã từng lỗi). */
  async refreshAdsets(): Promise<{ resolved: number }> {
    return { resolved: await this.resolveUnknownAds(true) };
  }

  /**
   * Quét lại các token đã lưu, thêm tài khoản VNĐ mới mà token đó truy cập được (người phụ trách = chủ token).
   * Không đụng tài khoản đã có (kể cả đã gỡ liên kết). user trống = chạy tự động, quét mọi token.
   */
  async discoverNew(user?: AuthenticatedUser) {
    const key = this.tokenKey();
    const rows = await this.prisma.adAccount.findMany({
      where: {
        encryptedToken: { not: null },
        status: { not: 'disconnected' },
        ...(user && !can(user, 'mkt.assign_owner') ? { ownerId: user.id } : {}),
      },
      select: { encryptedToken: true, ownerId: true },
      orderBy: { createdAt: 'asc' },
    });
    // Mỗi token chỉ gọi Facebook 1 lần (cùng token được mã hoá khác nhau ở mỗi dòng).
    const tokens = new Map<string, { encrypted: string; ownerId: string }>();
    for (const r of rows) {
      try {
        const plain = decryptToken(r.encryptedToken!, key);
        if (!tokens.has(plain))
          tokens.set(plain, {
            encrypted: r.encryptedToken!,
            ownerId: r.ownerId,
          });
      } catch {
        /* token hỏng → bỏ qua */
      }
    }
    const added: string[] = [];
    let failedTokens = 0;
    for (const [plain, { encrypted, ownerId }] of tokens) {
      let found: FbAdAccount[];
      try {
        found = await listAdAccounts(plain);
      } catch {
        failedTokens++;
        continue;
      }
      for (const fb of found) {
        if (fb.currency !== 'VND') continue;
        const exists = await this.prisma.adAccount.findUnique({
          where: {
            platform_externalId: {
              platform: 'facebook',
              externalId: fb.externalId,
            },
          },
          select: { id: true },
        });
        if (exists) continue;
        try {
          const row = await this.prisma.adAccount.create({
            data: {
              platform: 'facebook',
              externalId: fb.externalId,
              name: fb.name,
              currency: fb.currency,
              ownerId,
              encryptedToken: encrypted,
            },
          });
          await this.audit.log({
            accountId: user?.id ?? ownerId,
            actionType: 'create',
            entityType: 'ad_account',
            entityId: row.id,
            fieldChanged: 'discover',
            oldValue: undefined,
            newValue: fb.name,
          });
          added.push(fb.name);
          await this.syncById(row.id);
        } catch (e) {
          if ((e as { code?: string }).code !== 'P2002') throw e;
        }
      }
    }
    return { added, failedTokens };
  }

  /** Đổi tên TKQC (user 2026-12-08): người phụ trách hoặc người có quyền giao phụ trách. */
  async rename(id: string, name: string, user: AuthenticatedUser) {
    const account = await this.prisma.adAccount.findUnique({ where: { id } });
    if (!account)
      throw new NotFoundException('Không tìm thấy tài khoản quảng cáo');
    this.assertCanManage(account, user);
    const next = name.trim();
    if (!next) throw new BadRequestException('Nhập tên tài khoản quảng cáo');
    if (next === account.name) return { ok: true };
    await this.prisma.adAccount.update({ where: { id }, data: { name: next } });
    await this.audit.log({
      accountId: user.id,
      actionType: 'update',
      entityType: 'ad_account',
      entityId: id,
      fieldChanged: 'name',
      oldValue: account.name,
      newValue: next,
    });
    return { ok: true };
  }

  async disconnect(id: string, user: AuthenticatedUser) {
    const account = await this.prisma.adAccount.findUnique({ where: { id } });
    if (!account)
      throw new NotFoundException('Không tìm thấy tài khoản quảng cáo');
    this.assertCanManage(account, user);
    await this.prisma.adAccount.update({
      where: { id },
      data: { encryptedToken: null, status: 'disconnected' },
    });
    await this.audit.log({
      accountId: user.id,
      actionType: 'delete',
      entityType: 'ad_account',
      entityId: id,
      fieldChanged: 'disconnect',
      oldValue: account.name,
      newValue: undefined,
    });
    return { ok: true };
  }

  listMktSources() {
    return this.prisma.mktSource.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  /** Lưu cả danh sách Nguồn MKT (chỉ Admin — chặn ở controller). */
  async saveMktSources(
    items: { id?: string; name: string }[],
    user: AuthenticatedUser,
  ) {
    const cleaned = items
      .map((i) => ({ id: i.id, name: i.name.trim() }))
      .filter((i) => i.name);
    const names = cleaned.map((i) => i.name.toLowerCase());
    if (new Set(names).size !== names.length) {
      throw new BadRequestException('Có nguồn MKT bị trùng tên');
    }
    const existing = await this.prisma.mktSource.findMany();
    const existingIds = new Set(existing.map((s) => s.id));
    const keepIds = new Set(
      cleaned.filter((i) => i.id && existingIds.has(i.id)).map((i) => i.id!),
    );
    const removed = existing.filter((s) => !keepIds.has(s.id));

    await this.prisma.$transaction(async (tx) => {
      if (removed.length > 0) {
        await tx.mktSource.deleteMany({
          where: { id: { in: removed.map((s) => s.id) } },
        });
      }
      // Đổi tên qua tên tạm trước để tránh vướng unique khi hoán đổi tên.
      const renames = cleaned.filter((i) => i.id && keepIds.has(i.id));
      for (const r of renames) {
        await tx.mktSource.update({
          where: { id: r.id },
          data: { name: `__tmp_${r.id}` },
        });
      }
      for (const r of renames) {
        await tx.mktSource.update({
          where: { id: r.id },
          data: { name: r.name },
        });
      }
      const created = cleaned.filter((i) => !i.id || !keepIds.has(i.id));
      if (created.length > 0) {
        await tx.mktSource.createMany({
          data: created.map((c) => ({ name: c.name })),
        });
      }
    });

    await this.audit.log({
      accountId: user.id,
      actionType: 'update',
      entityType: 'mkt_source',
      entityId: user.id,
      fieldChanged: 'list',
      oldValue: existing.map((s) => s.name).join(', '),
      newValue: cleaned.map((c) => c.name).join(', '),
    });
    return this.listMktSources();
  }

  async changeOwner(id: string, ownerId: string, user: AuthenticatedUser) {
    if (!can(user, 'mkt.assign_owner'))
      throw new ForbiddenException(
        'Bạn không có quyền đổi nhân viên phụ trách',
      );
    const [account, owner] = await Promise.all([
      this.prisma.adAccount.findUnique({ where: { id } }),
      this.prisma.account.findUnique({ where: { id: ownerId } }),
    ]);
    if (!account)
      throw new NotFoundException('Không tìm thấy tài khoản quảng cáo');
    if (
      !owner ||
      owner.status !== 'active' ||
      !['mkt', 'admin', 'manager'].includes(owner.role)
    ) {
      throw new BadRequestException(
        'Nhân viên phụ trách phải là Admin, Quản lý hoặc MKT đang hoạt động',
      );
    }
    await this.prisma.adAccount.update({ where: { id }, data: { ownerId } });
    await this.audit.log({
      accountId: user.id,
      actionType: 'assign',
      entityType: 'ad_account',
      entityId: id,
      fieldChanged: 'owner_id',
      oldValue: account.ownerId,
      newValue: ownerId,
    });
    return { ok: true };
  }

  /** Gắn/bỏ Nguồn MKT cho TKQC (chỉ Admin — chặn ở controller). Nhiều TKQC dùng chung 1 nguồn được. */
  async setMktSource(
    id: string,
    mktSourceId: string | null,
    user: AuthenticatedUser,
  ) {
    const account = await this.prisma.adAccount.findUnique({ where: { id } });
    if (!account)
      throw new NotFoundException('Không tìm thấy tài khoản quảng cáo');
    if (
      mktSourceId &&
      !(await this.prisma.mktSource.findUnique({ where: { id: mktSourceId } }))
    ) {
      throw new BadRequestException('Nguồn MKT không tồn tại');
    }
    await this.prisma.adAccount.update({
      where: { id },
      data: { mktSourceId },
    });
    await this.audit.log({
      accountId: user.id,
      actionType: 'update',
      entityType: 'ad_account',
      entityId: id,
      fieldChanged: 'mkt_source_id',
      oldValue: account.mktSourceId ?? undefined,
      newValue: mktSourceId ?? undefined,
    });
    return { ok: true };
  }

  /**
   * Khối Marketing trên Dashboard (hôm nay, giờ VN, không theo bộ lọc Dashboard):
   * chi phí + data hôm nay (data = lead có Nguồn MKT đã gắn TKQC, như dòng Toàn công ty);
   * CP/phỏng vấn = chi tiêu HÔM QUA ÷ số người trong danh sách đưa đón HÔM NAY.
   */
  /**
   * Khối Chi phí Marketing trên Dashboard theo khoảng [from, to] (ngày VN,
   * 2026-11-06; trống cả 2 = hôm nay; trống from = từ đầu). Chi phí/phỏng vấn
   * giữ quy tắc lệch 1 ngày: chi tiêu [from-1, to-1] ÷ người đưa đón [from, to].
   */
  async today(query: MarketingPeriodQueryDto = {}) {
    const hasRange = Boolean(query.from || query.to);
    const to = query.to ?? vnToday();
    const from = hasRange ? query.from : to;
    const shift = (d: string) =>
      new Date(new Date(`${d}T00:00:00.000Z`).getTime() - DAY_MS)
        .toISOString()
        .slice(0, 10);
    const spendBetween = async (a: string | undefined, b: string) =>
      Number(
        (
          await this.prisma.adSpendDaily.aggregate({
            where: {
              date: { ...(a ? { gte: new Date(a) } : {}), lte: new Date(b) },
            },
            _sum: { spend: true },
          })
        )._sum.spend ?? 0,
      );
    const [spend, yesterdaySpend, dataCount, interviewCount] =
      await Promise.all([
        spendBetween(from, to),
        spendBetween(from ? shift(from) : undefined, shift(to)),
        // Data thu được = MỌI số up trong kỳ (yêu cầu người dùng 2026-11-08 — data cũ tải lên
        // không có Nguồn MKT vẫn phải được đếm); trước đây chỉ đếm số có Nguồn MKT đã gắn TKQC.
        this.prisma.lead.count({
          where: {
            deletedAt: null,
            uploadedAt: {
              ...(from ? { gte: vnDayRange(from).start } : {}),
              lt: vnDayRange(to).end,
            },
          },
        }),
        // Số hẹn PV = dòng đưa đón trong kỳ; lọc theo tháng thì gộp trùng SĐT + tên (2026-11-25).
        this.prisma.shuttleRecord
          .findMany({
            where: {
              date: {
                ...(from ? { gte: new Date(from) } : {}),
                lte: new Date(to),
              },
              deletedAt: null,
            },
            select: { phoneNumber: true, fullName: true },
          })
          .then((rows) =>
            query.count_by === 'person'
              ? countShuttlePersons(rows)
              : rows.length,
          ),
      ]);
    return {
      date: to,
      from: from ?? null,
      to,
      spend,
      data_count: dataCount,
      cost_per_data: dataCount > 0 ? spend / dataCount : null,
      yesterday_spend: yesterdaySpend,
      interview_count: interviewCount,
      cost_per_interview:
        interviewCount > 0 ? yesterdaySpend / interviewCount : null,
    };
  }

  async getCostThresholds() {
    const row = await this.prisma.mktCostThreshold.findFirst();
    return row ? { green_max: row.greenMax, red_min: row.redMin } : null;
  }

  /** Lưu ngưỡng giá số (chỉ Admin — chặn ở controller). */
  async saveCostThresholds(
    greenMax: number,
    redMin: number,
    user: AuthenticatedUser,
  ) {
    if (greenMax >= redMin) {
      throw new BadRequestException('Mốc xanh phải nhỏ hơn mốc đỏ');
    }
    const existing = await this.prisma.mktCostThreshold.findFirst();
    if (existing) {
      await this.prisma.mktCostThreshold.update({
        where: { id: existing.id },
        data: { greenMax, redMin },
      });
    } else {
      await this.prisma.mktCostThreshold.create({ data: { greenMax, redMin } });
    }
    await this.audit.log({
      accountId: user.id,
      actionType: 'update',
      entityType: 'mkt_cost_threshold',
      entityId: user.id,
      fieldChanged: 'thresholds',
      oldValue: existing
        ? `${existing.greenMax}/${existing.redMin}`
        : undefined,
      newValue: `${greenMax}/${redMin}`,
    });
    return this.getCostThresholds();
  }

  /** Tổng quan: bảng tài khoản (không có token) + tổng chi tiêu + số data chung toàn công ty trong kỳ. */
  async overview(q: OverviewQueryDto) {
    const to = q.to ?? vnToday();
    const from = q.from ?? vnDaysAgo(29);
    if (from > to)
      throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc');
    // Lọc "Nhân viên" (owner_id) áp SAU khi chia chi phí theo mã MKT (2026-11-30): người có thể chạy
    // camp trong TKQC người khác phụ trách → vẫn phải đọc mọi TKQC.
    const accountWhere = {
      ...(q.platform ? { platform: q.platform } : {}),
      ...(q.ad_account_id ? { id: q.ad_account_id } : {}),
    };
    const accounts = await this.prisma.adAccount.findMany({
      where: accountWhere,
      include: {
        owner: { select: { id: true, fullName: true } },
        mktSource: { select: { id: true, name: true } },
      },
      orderBy: [{ owner: { fullName: 'asc' } }, { name: 'asc' }],
    });
    const uploadedInRange = {
      gte: vnDayRange(from).start,
      lt: vnDayRange(to).end,
    };
    // Số data = số lead (chưa xoá) up trong kỳ có chọn Nguồn MKT gắn với TKQC. Data không tách theo
    // TKQC nên chỉ tính theo nhân viên (các nguồn khác nhau của các TKQC người đó) và toàn công ty.
    const sourceIds = [
      ...new Set(
        accounts.map((a) => a.mktSourceId).filter((id): id is string => !!id),
      ),
    ];
    // Các truy vấn độc lập chạy song song (trước đây chạy lần lượt).
    const countDataBySource = async (): Promise<[string | null, number][]> => {
      if (!sourceIds.length) return [];
      const rows = await this.prisma.lead.groupBy({
        by: ['mktSourceId'],
        where: {
          deletedAt: null,
          mktSourceId: { in: sourceIds },
          uploadedAt: uploadedInRange,
        },
        _count: { _all: true },
      });
      return rows.map((d) => [d.mktSourceId, d._count._all]);
    };
    const accountIds = accounts.map((a) => a.id);
    const dateRange = { gte: new Date(from), lte: new Date(to) };
    // Chưa ai có mã MKT → không cần số theo camp / data theo quảng cáo (bỏ 2 truy vấn nặng nhất).
    const coders = await this.prisma.account.findMany({
      where: { mktCode: { not: null } },
      select: { id: true, fullName: true, mktCode: true },
    });
    const useCodes = coders.length > 0;
    const [
      dataPairs,
      dailyRows,
      campaignRows,
      adLeads,
      leadTotal,
      costThresholds,
    ] = await Promise.all([
      countDataBySource(),
      this.prisma.adSpendDaily.findMany({
        where: { adAccountId: { in: accountIds }, date: dateRange },
        select: { adAccountId: true, date: true, spend: true },
      }),
      // Cộng sẵn theo (TKQC, ngày, tên camp) trong DB — không kéo từng dòng ad set về.
      (async () =>
        useCodes
          ? (
              await this.prisma.adSpendAdsetDaily.groupBy({
                by: ['adAccountId', 'date', 'campaignName'],
                where: { adAccountId: { in: accountIds }, date: dateRange },
                _sum: { spend: true },
              })
            ).map((r) => ({
              adAccountId: r.adAccountId,
              date: r.date,
              campaignName: r.campaignName,
              spend: Number(r._sum.spend ?? 0),
            }))
          : [])(),
      // Data up tự động từ quảng cáo (Pancake) — tách theo mã MKT trong tên chiến dịch.
      useCodes && sourceIds.length
        ? (async () => {
            const linked = await this.prisma.pancakeConversation.findMany({
              where: {
                adId: { not: null },
                leadId: { not: null },
                lead: {
                  deletedAt: null,
                  mktSourceId: { in: sourceIds },
                  uploadedAt: uploadedInRange,
                },
              },
              select: {
                leadId: true,
                adId: true,
                lead: { select: { mktSourceId: true } },
              },
            });
            // Data up lại trong box đã có data (khách gửi số lại — 2026-12-12): không gắn lead_id,
            // khớp theo số đã thấy trong box (chỉ box up tự động, tức đã có lead_id).
            const reUps = await this.prisma.$queryRaw<
              { lead_id: string; ad_id: string; mkt_source_id: string }[]
            >`
              SELECT DISTINCT ON (l.id) l.id AS lead_id, c.ad_id, l.mkt_source_id
                FROM leads l
                JOIN pancake_conversations c
                  ON c.ad_id IS NOT NULL AND c.lead_id IS NOT NULL AND c.lead_id <> l.id
                 AND l.phone_number = ANY(c.phone_numbers)
               WHERE l.deleted_at IS NULL
                 AND l.mkt_source_id = ANY(${sourceIds}::uuid[])
                 AND l.uploaded_at >= (${uploadedInRange.gte.toISOString()}::timestamptz AT TIME ZONE 'UTC')
                 AND l.uploaded_at < (${uploadedInRange.lt.toISOString()}::timestamptz AT TIME ZONE 'UTC')
                 AND NOT EXISTS (SELECT 1 FROM pancake_conversations x WHERE x.lead_id = l.id)
               ORDER BY l.id, c.phone_seen_at DESC NULLS LAST`;
            return [
              ...linked,
              ...reUps.map((r) => ({
                leadId: r.lead_id,
                adId: r.ad_id,
                lead: { mktSourceId: r.mkt_source_id },
              })),
            ];
          })()
        : Promise.resolve(
            [] as {
              leadId: string | null;
              adId: string | null;
              lead: { mktSourceId: string | null } | null;
            }[],
          ),
      this.prisma.lead.count({
        where: { deletedAt: null, uploadedAt: uploadedInRange },
      }),
      this.getCostThresholds(),
    ]);

    type Person = { id: string; full_name: string };
    const byCode = new Map<string, Person>(
      coders.map((c) => [c.mktCode!, { id: c.id, full_name: c.fullName }]),
    );
    const ownerOf = new Map<string, Person>(
      accounts.map((a) => [
        a.id,
        { id: a.owner.id, full_name: a.owner.fullName },
      ]),
    );

    // ── Chi phí theo người (2026-11-30): camp có "[MÃ]" → người có mã; còn lại (camp không mã, ngày
    // chưa có số theo camp, phần chênh lệch) → người phụ trách TKQC.
    const dayKey = (accId: string, d: Date) =>
      `${accId}|${d.toISOString().slice(0, 10)}`;
    const campsByDay = new Map<string, { name: string; spend: number }[]>();
    for (const c of campaignRows) {
      const k = dayKey(c.adAccountId, c.date);
      campsByDay.set(k, [
        ...(campsByDay.get(k) ?? []),
        { name: c.campaignName, spend: c.spend },
      ]);
    }
    const splits = new Map<
      string,
      { ad_account_id: string; person: Person; spend: number }
    >();
    const addSpend = (accId: string, person: Person, amount: number) => {
      const k = `${accId}|${person.id}`;
      const row = splits.get(k) ?? { ad_account_id: accId, person, spend: 0 };
      row.spend += amount;
      splits.set(k, row);
    };
    for (const a of accounts) addSpend(a.id, ownerOf.get(a.id)!, 0);
    const untaggedMap = new Map<
      string,
      { ad_account_id: string; campaign_name: string; spend: number }
    >();
    const spendById = new Map<string, number>();
    for (const r of dailyRows) {
      const owner = ownerOf.get(r.adAccountId)!;
      const total = Number(r.spend);
      spendById.set(r.adAccountId, (spendById.get(r.adAccountId) ?? 0) + total);
      const camps = campsByDay.get(dayKey(r.adAccountId, r.date));
      if (!camps?.length) {
        addSpend(r.adAccountId, owner, total);
        continue;
      }
      let rest = total;
      for (const c of camps) {
        const person = personForCampaign(c.name, byCode);
        addSpend(r.adAccountId, person ?? owner, c.spend);
        rest -= c.spend;
        if (!person && c.spend > 0) {
          const k = `${r.adAccountId}|${c.name}`;
          const u = untaggedMap.get(k) ?? {
            ad_account_id: r.adAccountId,
            campaign_name: c.name,
            spend: 0,
          };
          u.spend += c.spend;
          untaggedMap.set(k, u);
        }
      }
      if (Math.abs(rest) >= 1) addSpend(r.adAccountId, owner, rest);
    }
    // TKQC dùng chung = có chi phí tính cho người khác người phụ trách.
    const sharedIds = new Set(
      [...splits.values()]
        .filter(
          (s) =>
            s.spend !== 0 && s.person.id !== ownerOf.get(s.ad_account_id)!.id,
        )
        .map((s) => s.ad_account_id),
    );

    // ── Data theo người: theo Nguồn MKT của TKQC người phụ trách (như cũ); data từ quảng cáo có
    // camp mang "[MÃ]" → chuyển sang người có mã.
    const dataBySource = new Map(dataPairs);
    const sumSources = (ids: Set<string>) =>
      [...ids].reduce((s, id) => s + (dataBySource.get(id) ?? 0), 0);
    const sourcesByOwner = new Map<string, Set<string>>();
    const ownersBySource = new Map<string, Set<string>>();
    for (const a of accounts) {
      if (!a.mktSourceId) continue;
      const set = sourcesByOwner.get(a.ownerId) ?? new Set<string>();
      set.add(a.mktSourceId);
      sourcesByOwner.set(a.ownerId, set);
      const owners = ownersBySource.get(a.mktSourceId) ?? new Set<string>();
      owners.add(a.ownerId);
      ownersBySource.set(a.mktSourceId, owners);
    }
    const dataByOwner: Record<string, number> = Object.fromEntries(
      [...sourcesByOwner].map(([ownerId, ids]) => [ownerId, sumSources(ids)]),
    );
    if (adLeads.length && byCode.size) {
      const ads = await this.prisma.fbAd.findMany({
        where: { adId: { in: [...new Set(adLeads.map((c) => c.adId!))] } },
        select: { adId: true, campaignName: true },
      });
      const campaignOfAd = new Map(ads.map((a) => [a.adId, a.campaignName]));
      const moved = new Set<string>();
      for (const c of adLeads) {
        if (moved.has(c.leadId!)) continue;
        const name = campaignOfAd.get(c.adId!);
        const person = name ? personForCampaign(name, byCode) : null;
        if (!person) continue;
        moved.add(c.leadId!);
        for (const o of ownersBySource.get(c.lead!.mktSourceId!) ?? [])
          dataByOwner[o] = (dataByOwner[o] ?? 0) - 1;
        dataByOwner[person.id] = (dataByOwner[person.id] ?? 0) + 1;
      }
    }

    const ownerFilter = q.owner_id;
    const splitList = [...splits.values()].filter(
      (s) => !ownerFilter || s.person.id === ownerFilter,
    );
    const visibleIds = new Set(splitList.map((s) => s.ad_account_id));
    const items = accounts
      .filter(
        (a) =>
          !ownerFilter || a.ownerId === ownerFilter || visibleIds.has(a.id),
      )
      .map((a) => ({
        id: a.id,
        owner: { id: a.owner.id, full_name: a.owner.fullName },
        name: a.name,
        platform: a.platform,
        total_spend: spendById.get(a.id) ?? 0,
        status: a.status,
        // Chưa đồng bộ lần nào ⇒ chưa có số liệu thật, UI hiển thị "—".
        synced: a.lastSyncAt !== null,
        last_sync_at: a.lastSyncAt?.toISOString() ?? null,
        last_error: a.lastError,
        mkt_source: a.mktSource,
        account_health: accountHealth(a.fbAccountStatus),
        has_active_campaign: a.hasActiveCampaign,
        /** Số dư còn lại của giới hạn chi tiêu; null = không đặt giới hạn / chưa đồng bộ. */
        balance: balanceOf(a.spendCap, a.amountSpent),
      }));
    return {
      from,
      to,
      cost_thresholds: costThresholds,
      /** Số data theo nhân viên (theo Nguồn MKT + mã MKT trong tên camp) và toàn công ty. */
      data_by_owner: dataByOwner,
      data_total: ownerFilter
        ? (dataByOwner[ownerFilter] ?? 0)
        : sumSources(new Set(sourceIds)),
      total_spend: ownerFilter
        ? splitList.reduce((s, i) => s + i.spend, 0)
        : items.reduce((s, i) => s + i.total_spend, 0),
      has_synced_data: items.some((i) => i.synced),
      lead_total: leadTotal,
      items,
      /** Chi phí mỗi (TKQC, người) — bảng Hiệu quả Marketing nhóm theo người từ đây. */
      spend_splits: splitList.map((s) => ({
        ...s,
        spend: Math.round(s.spend),
      })),
      /** Camp chưa có mã hợp lệ trong TKQC dùng chung (đang tính cho người phụ trách) — để nhắc sửa tên. */
      untagged_campaigns: [...untaggedMap.values()]
        .filter((u) => sharedIds.has(u.ad_account_id))
        .filter((u) => !ownerFilter || visibleIds.has(u.ad_account_id))
        .sort((a, b) => b.spend - a.spend)
        .slice(0, 20)
        .map((u) => ({ ...u, spend: Math.round(u.spend) })),
    };
  }

  /** Mã MKT của nhân viên (Admin/Quản lý/MKT đang hoạt động) — hộp "Mã nhân viên MKT". */
  async listMktCodes() {
    const rows = await this.prisma.account.findMany({
      where: {
        OR: [
          { status: 'active', role: { in: ['admin', 'manager', 'mkt'] } },
          { mktCode: { not: null } },
        ],
      },
      select: { id: true, fullName: true, role: true, mktCode: true },
      orderBy: { fullName: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      full_name: r.fullName,
      role: r.role,
      mkt_code: r.mktCode,
    }));
  }

  /** Đặt/bỏ mã MKT (chỉ các dòng gửi lên). Mã 2–10 chữ/số, viết hoa, không trùng người khác. */
  async saveMktCodes(
    items: { account_id: string; mkt_code?: string | null }[],
    user: AuthenticatedUser,
  ) {
    const cleaned = items.map((i) => ({
      id: i.account_id,
      code: normalizeMktCode(i.mkt_code),
    }));
    const bad = cleaned.find((c) => c.code && !MKT_CODE_RE.test(c.code));
    if (bad)
      throw new BadRequestException(
        `Mã "${bad.code}" không hợp lệ — chỉ chữ không dấu và số, 2–10 ký tự`,
      );
    const codes = cleaned.map((c) => c.code).filter((c): c is string => !!c);
    if (new Set(codes).size !== codes.length)
      throw new BadRequestException('Có 2 người trùng mã MKT');
    const ids = cleaned.map((c) => c.id);
    const taken = codes.length
      ? await this.prisma.account.findFirst({
          where: { mktCode: { in: codes }, id: { notIn: ids } },
          select: { fullName: true, mktCode: true },
        })
      : null;
    if (taken)
      throw new BadRequestException(
        `Mã "${taken.mktCode}" đang là của ${taken.fullName}`,
      );
    await this.prisma.$transaction(async (tx) => {
      // Bỏ mã trước rồi mới đặt — tránh vướng unique khi 2 người đổi mã cho nhau.
      await tx.account.updateMany({
        where: { id: { in: ids } },
        data: { mktCode: null },
      });
      for (const c of cleaned.filter((x) => x.code))
        await tx.account.update({
          where: { id: c.id },
          data: { mktCode: c.code },
        });
    });
    await this.audit.log({
      accountId: user.id,
      actionType: 'update',
      entityType: 'account',
      fieldChanged: 'mkt_code',
      newValue: cleaned
        .map((c) => c.code ?? '—')
        .join(', ')
        .slice(0, 500),
    });
    return this.listMktCodes();
  }

  /**
   * Bảng "Data theo ad set" (2026-11-21): MỌI data up trong kỳ (theo ngày up); data Pancake từ quảng cáo,
   * theo nhân viên + ad set (Nhân viên = người phụ trách TKQC; chưa tra được thì người up);
   * data còn lại (không qua quảng cáo) gộp 1 dòng mỗi người up.
   */
  async campaignData(
    q: MarketingPeriodQueryDto & { owner_id?: string },
    user: AuthenticatedUser,
  ) {
    const to = q.to ?? vnToday();
    const from = q.from ?? vnDaysAgo(29);
    if (from > to)
      throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc');
    const start = vnDayRange(from).start;
    const end = vnDayRange(to).end;
    const rows = await this.prisma.$queryRaw<
      {
        account_id: string | null;
        account_name: string | null;
        owner_id: string;
        owner_name: string;
        no_ad: boolean;
        adset_id: string | null;
        adset_name: string | null;
        ad_id: string | null;
        total: number;
        red: number;
        yellow: number;
        green: number;
        closed: number;
      }[]
    >`
      SELECT aa.id AS account_id, aa.name AS account_name,
             o.id AS owner_id, o.full_name AS owner_name,
             (pc.ad_id IS NULL) AS no_ad, fa.adset_id, MAX(fa.adset_name) AS adset_name,
             -- Chưa tra được ad set → tách dòng theo mã quảng cáo (mã Pancake hiện ở hội thoại).
             CASE WHEN fa.adset_id IS NULL THEN pc.ad_id END AS ad_id,
             COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE l.note_color = 'red')::int AS red,
             COUNT(*) FILTER (WHERE l.note_color = 'yellow')::int AS yellow,
             COUNT(*) FILTER (WHERE l.note_color = 'green')::int AS green,
             COUNT(*) FILTER (WHERE l.care_stopped_at IS NOT NULL)::int AS closed
        FROM leads l
        -- Mọi data trong kỳ (2026-11-21: thêm dòng nhập tay để đủ số): data có mã quảng cáo
        -- theo ad set; còn lại (nhập tay/Excel/website/khách tự nhắn page) gộp 1 dòng/người up.
        -- Hội thoại đã gắn data; không có thì khớp theo SĐT (MKT up tay số lấy từ Pancake,
        -- số thấy lúc Up tự động đang tắt, số trùng) — 2026-11-21.
        LEFT JOIN (
          SELECT DISTINCT ON (lead_id) lead_id, ad_id FROM pancake_conversations
           WHERE lead_id IS NOT NULL AND ad_id IS NOT NULL
           ORDER BY lead_id, phone_seen_at DESC NULLS LAST
        ) pl ON pl.lead_id = l.id
        LEFT JOIN (
          -- Mọi số đã thấy trong box (khách gửi số khác → data up lại vẫn khớp camp) — 2026-12-12.
          SELECT DISTINCT ON (p.phone_number) p.phone_number, c.ad_id
            FROM pancake_conversations c
           CROSS JOIN LATERAL unnest(c.phone_numbers) AS p(phone_number)
           WHERE c.ad_id IS NOT NULL
           ORDER BY p.phone_number, c.phone_seen_at DESC NULLS LAST
        ) pp ON pl.lead_id IS NULL AND pp.phone_number = l.phone_number
        CROSS JOIN LATERAL (SELECT COALESCE(pl.ad_id, pp.ad_id) AS ad_id) pc
        LEFT JOIN fb_ads fa ON fa.ad_id = pc.ad_id
        LEFT JOIN ad_accounts aa ON aa.id = fa.ad_account_id
        JOIN accounts o ON o.id = COALESCE(aa.owner_id, l.uploaded_by)
       WHERE l.deleted_at IS NULL
         -- Cột lưu giờ UTC không múi giờ: đổi tham số về UTC, không phụ thuộc múi giờ phiên DB.
         AND l.uploaded_at >= (${start.toISOString()}::timestamptz AT TIME ZONE 'UTC')
         AND l.uploaded_at < (${end.toISOString()}::timestamptz AT TIME ZONE 'UTC')
       GROUP BY aa.id, aa.name, o.id, o.full_name, (pc.ad_id IS NULL), fa.adset_id,
                CASE WHEN fa.adset_id IS NULL THEN pc.ad_id END
       ORDER BY (pc.ad_id IS NULL), (aa.id IS NULL), aa.name, o.full_name, total DESC`;
    const items = rows
      .filter((r) => !q.owner_id || r.owner_id === q.owner_id)
      .map((r) => ({
        /** TKQC đã liên kết chứa ad set; null = không qua quảng cáo / chưa rõ TKQC. */
        account: r.account_id
          ? { id: r.account_id, name: r.account_name ?? '' }
          : null,
        owner: { id: r.owner_id, full_name: r.owner_name },
        /** true = dòng data không qua quảng cáo (nhập tay/Excel/website/tự nhắn page). */
        no_ad: r.no_ad,
        adset_id: r.adset_id,
        adset_name: r.adset_name,
        /** Mã quảng cáo — chỉ có khi chưa tra được ad set. */
        ad_id: r.ad_id,
        total: r.total,
        red: r.red,
        yellow: r.yellow,
        green: r.green,
        closed: r.closed,
      }));
    // Giá số (2026-11-30): chi tiêu ad set / TKQC trong kỳ. Ad set chưa có số theo ad set (trước lần
    // đồng bộ đầu sau khi có bảng) → không trả, UI hiện "—".
    const dateRange = { gte: new Date(from), lte: new Date(to) };
    const accIds = [
      ...new Set(
        items.map((i) => i.account?.id).filter((id): id is string => !!id),
      ),
    ];
    const adsetIds = [
      ...new Set(
        items.map((i) => i.adset_id).filter((id): id is string => !!id),
      ),
    ];
    const [{ accounts, adsetStatus }, adsetSpends, accountSpends, thresholds] =
      await Promise.all([
        this.adsetStatuses(items, user),
        (async (): Promise<[string, number][]> =>
          adsetIds.length
            ? (
                await this.prisma.adSpendAdsetDaily.groupBy({
                  by: ['adsetId'],
                  where: { adsetId: { in: adsetIds }, date: dateRange },
                  _sum: { spend: true },
                })
              ).map((s) => [s.adsetId, Number(s._sum.spend ?? 0)])
            : [])(),
        (async (): Promise<[string, number][]> =>
          accIds.length
            ? (
                await this.prisma.adSpendDaily.groupBy({
                  by: ['adAccountId'],
                  where: { adAccountId: { in: accIds }, date: dateRange },
                  _sum: { spend: true },
                })
              ).map((s) => [s.adAccountId, Number(s._sum.spend ?? 0)])
            : [])(),
        this.getCostThresholds(),
      ]);
    return {
      from,
      to,
      items,
      accounts,
      adset_status: adsetStatus,
      /** Chi tiêu trong kỳ theo ad set / theo TKQC (VNĐ) — tính Giá số = chi tiêu ÷ số data. */
      adset_spend: Object.fromEntries(adsetSpends),
      account_spend: Object.fromEntries(accountSpends),
      cost_thresholds: thresholds,
    };
  }

  /** Được bật/tắt ad set của TKQC: quyền mkt.toggle_adset + là người phụ trách (hoặc có quyền gán người phụ trách). */
  private canToggleAdset(
    account: { ownerId: string },
    user: AuthenticatedUser,
  ) {
    return (
      can(user, 'mkt.toggle_adset') &&
      (account.ownerId === user.id || can(user, 'mkt.assign_owner'))
    );
  }

  /**
   * Trạng thái bật/tắt (đọc thẳng Facebook) của các ad set trong bảng, theo từng TKQC — chỉ với TKQC
   * người xem được bật/tắt (người chỉ xem không tốn lượt gọi Facebook). Lỗi 1 TKQC không làm hỏng bảng.
   */
  private async adsetStatuses(
    items: { account: { id: string } | null; adset_id: string | null }[],
    user: AuthenticatedUser,
  ) {
    const idsByAccount = new Map<string, Set<string>>();
    for (const r of items) {
      if (!r.account || !r.adset_id) continue;
      const set = idsByAccount.get(r.account.id) ?? new Set<string>();
      set.add(r.adset_id);
      idsByAccount.set(r.account.id, set);
    }
    const accounts: Record<
      string,
      { can_toggle: boolean; status_error: string | null }
    > = {};
    const adsetStatus: Record<
      string,
      { status: string | null; effective_status: string | null }
    > = {};
    if (idsByAccount.size === 0) return { accounts, adsetStatus };
    const rows = await this.prisma.adAccount.findMany({
      where: { id: { in: [...idsByAccount.keys()] } },
      select: { id: true, ownerId: true, encryptedToken: true },
    });
    await Promise.all(
      rows.map(async (a) => {
        const canToggle = this.canToggleAdset(a, user) && !!a.encryptedToken;
        accounts[a.id] = { can_toggle: canToggle, status_error: null };
        if (!canToggle) return;
        try {
          const token = decryptToken(a.encryptedToken!, this.tokenKey());
          const map = await fetchAdsetStatuses(token, [
            ...idsByAccount.get(a.id)!,
          ]);
          for (const [id, st] of map)
            adsetStatus[id] = {
              status: st.status,
              effective_status: st.effectiveStatus,
            };
        } catch (e) {
          accounts[a.id].status_error =
            e instanceof FacebookApiError
              ? e.message.slice(0, 200)
              : 'Không kết nối được Facebook';
        }
      }),
    );
    return { accounts, adsetStatus };
  }

  /** Bật/tắt 1 ad set ngay trên Facebook (công tắc cuối bảng Data theo ad set). */
  async setAdsetActive(
    adsetId: string,
    active: boolean,
    user: AuthenticatedUser,
  ) {
    const ad = await this.prisma.fbAd.findFirst({
      where: { adsetId, adAccountId: { not: null } },
      select: { adsetName: true, adAccount: true },
    });
    const account = ad?.adAccount;
    if (!ad || !account)
      throw new NotFoundException(
        'Không tìm thấy ad set trong TKQC đã liên kết',
      );
    if (!this.canToggleAdset(account, user))
      throw new ForbiddenException(
        'Bạn không có quyền bật/tắt ad set của TKQC này',
      );
    if (!account.encryptedToken)
      throw new BadRequestException(
        'TKQC đã gỡ liên kết — liên kết lại để bật/tắt',
      );
    const token = decryptToken(account.encryptedToken, this.tokenKey());
    const status = active ? 'ACTIVE' : 'PAUSED';
    try {
      await setAdsetStatus(token, adsetId, status);
    } catch (e) {
      if (e instanceof FacebookApiError) {
        // #200/#10: token chỉ có quyền đọc (ads_read) → phải tạo lại token có ads_management.
        const noPerm =
          e.code === 200 || e.code === 10 || /permission/i.test(e.message);
        throw new BadRequestException(
          noPerm
            ? 'Token của TKQC chưa có quyền sửa quảng cáo (ads_management) — tạo lại token có quyền này rồi liên kết lại'
            : `Facebook báo lỗi: ${e.message.slice(0, 200)}`,
        );
      }
      throw new BadRequestException('Không kết nối được Facebook');
    }
    const label = ad.adsetName ?? adsetId;
    await this.audit.log({
      accountId: user.id,
      actionType: 'update',
      entityType: 'ad_account',
      entityId: account.id,
      fieldChanged: 'adset_status',
      oldValue: `${label}: ${active ? 'PAUSED' : 'ACTIVE'}`,
      newValue: `${label}: ${status}`,
    });
    return { adset_id: adsetId, status };
  }
}
