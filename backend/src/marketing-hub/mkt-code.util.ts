/**
 * Mã MKT trong tên chiến dịch (2026-11-30, yêu cầu người dùng): "[HUONG] Goertek T12" → chi phí camp
 * tính cho nhân viên có mã HUONG, kể cả trong TKQC người khác phụ trách. Ngoặc vuông, đặt đâu trong
 * tên cũng được, không phân biệt hoa thường. Không có mã hợp lệ → tính cho người phụ trách TKQC.
 */
export const MKT_CODE_RE = /^[A-Z0-9]{2,10}$/;

/** Chuẩn hoá mã người dùng nhập: bỏ khoảng trắng + ngoặc, viết hoa. Rỗng → null. */
export function normalizeMktCode(
  raw: string | null | undefined,
): string | null {
  const code = (raw ?? '').replace(/[\s[\]]/g, '').toUpperCase();
  return code || null;
}

/** Các mã "[XX]" trong tên chiến dịch, theo thứ tự xuất hiện (đã viết hoa). */
export function extractMktCodes(campaignName: string): string[] {
  return [...campaignName.matchAll(/\[\s*([A-Za-z0-9]{2,10})\s*\]/g)].map((m) =>
    m[1].toUpperCase(),
  );
}

/** Người có mã đầu tiên khớp trong tên chiến dịch; không khớp mã nào → null. */
export function personForCampaign<T>(
  campaignName: string,
  byCode: Map<string, T>,
): T | null {
  for (const code of extractMktCodes(campaignName)) {
    const person = byCode.get(code);
    if (person) return person;
  }
  return null;
}
