const GRAPH = 'https://graph.facebook.com/v21.0';

export class FacebookApiError extends Error {
  constructor(
    message: string,
    /** Mã lỗi Graph API; 190 = token hết hạn/không hợp lệ. */
    readonly code?: number,
  ) {
    super(message);
  }
  get isTokenInvalid(): boolean {
    return this.code === 190;
  }
}

export interface FbAdAccount {
  externalId: string;
  name: string;
  currency: string;
}
export interface FbDailySpend {
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
}

/** Gọi Graph API; token gửi qua header, KHÔNG đưa vào URL/log. Theo phân trang tối đa 20 trang. */
async function getAll<T>(url: string, token: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined = url;
  for (let i = 0; next && i < 20; i++) {
    const res: Response = await fetch(next, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await res.json().catch(() => ({}))) as {
      data?: T[];
      paging?: { next?: string };
      error?: { message?: string; code?: number };
    };
    if (!res.ok || body.error) {
      throw new FacebookApiError(
        body.error?.message ?? `Facebook trả lỗi HTTP ${res.status}`,
        body.error?.code,
      );
    }
    out.push(...(body.data ?? []));
    next = body.paging?.next;
  }
  return out;
}

/** Gọi 1 lần (không theo phân trang). */
async function getOne<T>(url: string, token: string): Promise<T> {
  const res: Response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json().catch(() => ({}))) as T & {
    error?: { message?: string; code?: number };
  };
  if (!res.ok || body.error) {
    throw new FacebookApiError(
      body.error?.message ?? `Facebook trả lỗi HTTP ${res.status}`,
      body.error?.code,
    );
  }
  return body;
}

/** Trạng thái tài khoản (account_status) + có chiến dịch nào đang chạy không. */
export async function fetchAccountHealth(
  token: string,
  externalId: string,
): Promise<{
  accountStatus: number;
  hasActiveCampaign: boolean;
  /** Giới hạn chi tiêu tài khoản; null = không đặt. VNĐ có offset 1 nên số trả về là đồng. */
  spendCap: number | null;
  amountSpent: number | null;
}> {
  const account = await getOne<{
    account_status?: number;
    spend_cap?: string;
    amount_spent?: string;
  }>(
    `${GRAPH}/act_${externalId}?fields=account_status,spend_cap,amount_spent`,
    token,
  );
  const cap = Number(account.spend_cap ?? 0);
  const spent = Number(account.amount_spent);
  const status = encodeURIComponent(JSON.stringify(['ACTIVE']));
  const campaigns = await getOne<{ data?: unknown[] }>(
    `${GRAPH}/act_${externalId}/campaigns?fields=id&effective_status=${status}&limit=1`,
    token,
  );
  return {
    accountStatus: Number(account.account_status ?? 0),
    hasActiveCampaign: (campaigns.data?.length ?? 0) > 0,
    spendCap: cap > 0 ? cap : null,
    amountSpent: Number.isFinite(spent) ? spent : null,
  };
}

/** Các tài khoản quảng cáo mà token này truy cập được. */
export async function listAdAccounts(token: string): Promise<FbAdAccount[]> {
  const rows = await getAll<{
    account_id: string;
    name?: string;
    currency: string;
  }>(`${GRAPH}/me/adaccounts?fields=account_id,name,currency&limit=100`, token);
  return rows.map((r) => ({
    externalId: r.account_id,
    name: r.name || `Tài khoản ${r.account_id}`,
    currency: r.currency,
  }));
}

/** Chi tiêu theo ngày (since/until dạng YYYY-MM-DD, gồm cả 2 đầu). */
export async function fetchDailySpend(
  token: string,
  externalId: string,
  since: string,
  until: string,
): Promise<FbDailySpend[]> {
  const range = encodeURIComponent(JSON.stringify({ since, until }));
  const rows = await getAll<{
    date_start: string;
    spend?: string;
    impressions?: string;
    clicks?: string;
  }>(
    `${GRAPH}/act_${externalId}/insights?fields=spend,impressions,clicks&time_increment=1&time_range=${range}&limit=100`,
    token,
  );
  return rows.map((r) => ({
    date: r.date_start,
    spend: Number(r.spend ?? 0),
    impressions: Number(r.impressions ?? 0),
    clicks: Number(r.clicks ?? 0),
  }));
}

export interface FbAdInfo {
  /** Mã TKQC (không có tiền tố act_). */
  accountId: string | null;
  campaignId: string | null;
  campaignName: string | null;
  adsetId: string | null;
  adsetName: string | null;
}

export interface FbAdsetStatus {
  /** Trạng thái đặt (ACTIVE / PAUSED…) — công tắc bật/tắt. */
  status: string | null;
  /** Trạng thái thực tế (vd CAMPAIGN_PAUSED khi chiến dịch đang tắt). */
  effectiveStatus: string | null;
}

/**
 * Trạng thái nhiều ad set cùng TKQC — hỏi từng mã (5 mã song song). Kiểu gộp `?ids=` Facebook đã
 * bỏ (báo "deprecated in v26+", 2026-11-21). Mã lỗi riêng lẻ (ad set đã xoá...) thì bỏ qua; mọi mã
 * đều lỗi hoặc token hỏng thì báo lỗi.
 */
export async function fetchAdsetStatuses(
  token: string,
  adsetIds: string[],
): Promise<Map<string, FbAdsetStatus>> {
  const out = new Map<string, FbAdsetStatus>();
  const err: { last: Error | null } = { last: null };
  for (let i = 0; i < adsetIds.length; i += 5) {
    await Promise.all(
      adsetIds.slice(i, i + 5).map(async (id) => {
        try {
          const v = await getOne<{
            status?: string;
            effective_status?: string;
          }>(
            `${GRAPH}/${encodeURIComponent(id)}?fields=status,effective_status`,
            token,
          );
          out.set(id, {
            status: v.status ?? null,
            effectiveStatus: v.effective_status ?? null,
          });
        } catch (e) {
          err.last = e instanceof Error ? e : new Error(String(e));
        }
      }),
    );
    if (err.last instanceof FacebookApiError && err.last.isTokenInvalid)
      throw err.last;
  }
  if (out.size === 0 && err.last) throw err.last;
  return out;
}

/** Bật (ACTIVE) / tắt (PAUSED) 1 ad set — token cần quyền ads_management. */
export async function setAdsetStatus(
  token: string,
  adsetId: string,
  status: 'ACTIVE' | 'PAUSED',
): Promise<void> {
  const res = await fetch(`${GRAPH}/${encodeURIComponent(adsetId)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ status }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    error?: { message?: string; code?: number };
  };
  if (!res.ok || body.error || body.success === false) {
    throw new FacebookApiError(
      body.error?.message ?? `Facebook trả lỗi HTTP ${res.status}`,
      body.error?.code,
    );
  }
}

/** Tra 1 quảng cáo theo mã (mã Pancake ghi ở hội thoại) ra TKQC + camp + nhóm quảng cáo. */
export async function fetchAdInfo(
  token: string,
  adId: string,
): Promise<FbAdInfo> {
  const ad = await getOne<{
    account_id?: string;
    campaign?: { id?: string; name?: string };
    adset?: { id?: string; name?: string };
  }>(
    `${GRAPH}/${encodeURIComponent(adId)}?fields=account_id,campaign{id,name},adset{id,name}`,
    token,
  );
  return {
    accountId: ad.account_id ?? null,
    campaignId: ad.campaign?.id ?? null,
    campaignName: ad.campaign?.name ?? null,
    adsetId: ad.adset?.id ?? null,
    adsetName: ad.adset?.name ?? null,
  };
}

export interface FbAdsetDailySpend {
  date: string;
  campaignId: string;
  campaignName: string;
  adsetId: string;
  adsetName: string;
  spend: number;
}

/** Chi tiêu theo ad set theo ngày (since/until YYYY-MM-DD) — giá số ad set + chia chi phí theo mã MKT trong tên camp. */
export async function fetchAdsetDailySpend(
  token: string,
  externalId: string,
  since: string,
  until: string,
): Promise<FbAdsetDailySpend[]> {
  const range = encodeURIComponent(JSON.stringify({ since, until }));
  const rows = await getAll<{
    date_start: string;
    campaign_id?: string;
    campaign_name?: string;
    adset_id?: string;
    adset_name?: string;
    spend?: string;
  }>(
    `${GRAPH}/act_${externalId}/insights?level=adset&fields=campaign_id,campaign_name,adset_id,adset_name,spend&time_increment=1&time_range=${range}&limit=500`,
    token,
  );
  return rows
    .filter((r) => r.adset_id)
    .map((r) => ({
      date: r.date_start,
      campaignId: r.campaign_id ?? '',
      campaignName: (r.campaign_name ?? '').slice(0, 255),
      adsetId: r.adset_id!,
      adsetName: (r.adset_name ?? '').slice(0, 255),
      spend: Number(r.spend ?? 0),
    }));
}
