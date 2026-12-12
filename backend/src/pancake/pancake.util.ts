import type { PancakeConversation } from './pancake.client';

/**
 * Vòng chia tỉ lệ đan xen: mỗi vòng nhỏ lấy lần lượt các nhóm còn "suất".
 * Vd A=1, B=2 → [A, B, B]; A=2, B=3 → [A, B, A, B, B].
 */
export function buildSequence(
  items: { teamId: string; weight: number }[],
): string[] {
  const active = items.filter((i) => i.weight > 0);
  const max = Math.max(0, ...active.map((i) => i.weight));
  const out: string[] = [];
  for (let round = 0; round < max; round++) {
    for (const i of active) if (i.weight > round) out.push(i.teamId);
  }
  return out;
}

/** Chuẩn hoá SĐT Việt Nam về dạng 0xxxxxxxxx; không hợp lệ → null. */
export function normalizePhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('84') && d.length >= 11) d = `0${d.slice(2)}`;
  else if (!d.startsWith('0') && d.length === 9) d = `0${d}`;
  return /^0\d{9,10}$/.test(d) ? d : null;
}

/** SĐT đầu tiên hợp lệ Pancake bắt được trong hội thoại. */
export function pickPhone(c: PancakeConversation): string | null {
  return pickPhones(c)[0] ?? null;
}

/** Mọi SĐT hợp lệ (không trùng) Pancake bắt được trong hội thoại, theo thứ tự Pancake trả. */
export function pickPhones(c: PancakeConversation): string[] {
  const out: string[] = [];
  for (const p of c.recent_phone_numbers ?? []) {
    const n = normalizePhone(p.phone_number);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** Cùng số gửi lại trong một box chỉ up lại khi lần up trước đã quá 1 ngày (user chốt 2026-12-12). */
export const SAME_PHONE_REUP_MS = 24 * 60 * 60 * 1000;

/**
 * Box chat ĐÃ có số: số nào cần up lại? Số mới (chưa từng thấy trong box) → up ngay.
 * Cùng số → up lại khi hội thoại có tin mới sau lần thấy số gần nhất và đã quá 1 ngày
 * (Pancake không cho biết lúc khách gửi lại số, chỉ cho danh sách số trong hội thoại).
 */
export function pickReUpPhone(
  phones: string[],
  known: {
    phoneNumbers: string[];
    phoneNumber: string;
    phoneSeenAt: Date | null;
  },
  updatedAt: Date,
  now: Date,
): string | null {
  const seen = new Set([...known.phoneNumbers, known.phoneNumber]);
  const fresh = phones.find((p) => !seen.has(p));
  if (fresh) return fresh;
  if (phones.length === 0 || !known.phoneSeenAt) return null;
  if (updatedAt <= known.phoneSeenAt) return null;
  if (now.getTime() - known.phoneSeenAt.getTime() < SAME_PHONE_REUP_MS)
    return null;
  return phones.includes(known.phoneNumber) ? known.phoneNumber : phones[0];
}

/**
 * Bài + quảng cáo của hội thoại: bình luận → bài được bình luận; inbox qua quảng cáo → quảng cáo
 * khách bấm GẦN NHẤT (và bài của nó). Inbox tự nhiên → không có.
 */
export function pickPost(c: PancakeConversation): {
  postId: string | null;
  adId: string | null;
} {
  const ads = (c.ads ?? []).filter((a) => a?.post_id || a?.ad_id);
  const ad = ads.reduce<(typeof ads)[number] | undefined>(
    (best, a) =>
      !best || (a.inserted_at ?? '') > (best.inserted_at ?? '') ? a : best,
    undefined,
  );
  const postId = (c.post_id || ad?.post_id || '').slice(0, 128) || null;
  const adId = (ad?.ad_id || '').slice(0, 64) || null;
  return { postId, adId };
}

export function customerName(c: PancakeConversation): string {
  const name = (c.page_customer?.name || c.from?.name || '').trim();
  return (name || 'Khách Pancake').slice(0, 150);
}

/** Token page Pancake là JWT có `id` = mã page; chỉ đọc payload, không cần xác minh chữ ký. */
export function pageIdFromToken(token: string): string | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(part, 'base64url').toString('utf8'),
    ) as { id?: unknown };
    const id =
      typeof payload.id === 'string' || typeof payload.id === 'number'
        ? String(payload.id)
        : '';
    return /^\d{5,30}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}
