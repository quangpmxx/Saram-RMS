import * as ExcelJS from 'exceljs';

/**
 * Tải bảng doanh số Sale từ Excel vào bảng lương (2026-12-07, user yêu cầu): file chốt
 * công thủ công của kế toán, mỗi dòng 1 lao động. Chỉ dùng 3 cột: SALE (tên sale, vd
 * "LS Khánh Linh"), TỔNG CÔNG, Loại hình (CT = chính thức, TV = thời vụ). Lao động
 * **trên 6 công** (như công thức file của kế toán: 6,5 công vẫn tính) mới được hoa hồng.
 * Không lưu thông tin cá nhân lao động — chỉ lưu số đếm theo từng tên sale.
 */

/** Lao động có tổng công LỚN HƠN số này mới được tính hoa hồng. */
export const SALES_IMPORT_MIN_DAYS_EXCLUSIVE = 6;

export interface SalesImportGroup {
  /** Tên sale đúng như trong file, vd "LS Khánh Linh". */
  name: string;
  /** Số lao động chính thức / thời vụ trên 6 công. */
  ct: number;
  tv: number;
  /** Số dòng lao động của sale này trong file (kể cả không đủ công). */
  rows: number;
}

export interface ParsedSalesFile {
  groups: SalesImportGroup[];
  total_rows: number;
  /** Dòng không đủ điều kiện: công ≤ 6, công ghi chữ ("ko có công", "chưa chốt"…), loại hình lạ. */
  not_counted: number;
  /** Dòng có loại hình không phải CT/TV (vẫn cần kế toán biết để sửa file). */
  unknown_type: number;
}

/** Chữ của ô (chỉ chữ / số; ô ngày, lỗi… coi như trống). */
function asText(v: unknown): string {
  return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
}

/** Chữ thường, bỏ dấu, gộp khoảng trắng — để so tên cột. */
export function normalizeText(v: unknown): string {
  return asText(v)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Giá trị hiển thị của ô. Ô công thức không có kết quả lưu sẵn = 0 (exceljs bỏ kết quả 0). */
function cellValue(cell: ExcelJS.Cell): unknown {
  const v = cell.value;
  if (v && typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('formula' in v || 'sharedFormula' in v)
      return (v as { result?: unknown }).result ?? 0;
    if ('text' in v) return (v as { text: unknown }).text;
    if (v instanceof Date) return v;
  }
  return v;
}

function toDays(v: unknown): number | null {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const n = Number(v.trim().replace(',', '.'));
    return v.trim() !== '' && Number.isFinite(n) ? n : null;
  }
  return null;
}

const HEADERS = {
  sale: 'sale',
  days: 'tong cong',
  type: 'loai hinh',
} as const;

export async function parseSalesFile(
  buffer: Buffer | ArrayBuffer,
): Promise<ParsedSalesFile> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as ArrayBuffer);
  } catch {
    throw new Error('Không đọc được file — cần file Excel .xlsx');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('File không có trang tính nào');

  // Tìm dòng tiêu đề trong 15 dòng đầu; mỗi cột lấy ô đầu tiên (bên trái) khớp tên.
  let headerRow = 0;
  const col: Partial<Record<keyof typeof HEADERS, number>> = {};
  for (let r = 1; r <= Math.min(15, ws.rowCount) && !headerRow; r++) {
    const found: typeof col = {};
    ws.getRow(r).eachCell((cell, c) => {
      const t = normalizeText(cellValue(cell));
      for (const [key, name] of Object.entries(HEADERS) as [
        keyof typeof HEADERS,
        string,
      ][]) {
        if (t === name && !found[key]) found[key] = c;
      }
    });
    if (found.sale && found.days && found.type) {
      headerRow = r;
      Object.assign(col, found);
    }
  }
  if (!headerRow)
    throw new Error(
      'Không thấy đủ 3 cột "SALE", "TỔNG CÔNG", "Loại hình" ở dòng tiêu đề',
    );

  const groups = new Map<string, SalesImportGroup>();
  let total = 0;
  let notCounted = 0;
  let unknownType = 0;
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const name = asText(cellValue(row.getCell(col.sale!)))
      .replace(/\s+/g, ' ')
      .trim();
    if (!name) continue;
    total++;
    const key = normalizeText(name);
    const g = groups.get(key) ?? { name, ct: 0, tv: 0, rows: 0 };
    g.rows++;
    const days = toDays(cellValue(row.getCell(col.days!)));
    const type = normalizeText(cellValue(row.getCell(col.type!)));
    if (type !== 'ct' && type !== 'tv') unknownType++;
    if (
      days !== null &&
      days > SALES_IMPORT_MIN_DAYS_EXCLUSIVE &&
      (type === 'ct' || type === 'tv')
    ) {
      g[type]++;
    } else {
      notCounted++;
    }
    groups.set(key, g);
  }
  if (!total) throw new Error('File không có dòng lao động nào có tên Sale');
  return {
    groups: [...groups.values()].sort((a, b) =>
      a.name.localeCompare(b.name, 'vi'),
    ),
    total_rows: total,
    not_counted: notCounted,
    unknown_type: unknownType,
  };
}

/**
 * Đoán nhân viên cho tên sale trong file: bỏ tiền tố "LS", rồi tìm người có họ tên
 * trùng hẳn hoặc kết thúc bằng tên đó. Chỉ nhận khi đúng 1 người khớp; còn lại để
 * kế toán chọn ở ô thả xuống.
 */
export function guessAccount(
  name: string,
  accounts: { id: string; fullName: string }[],
): string | null {
  // Giữ dấu khi so tên người: "Ánh" khác "Anh".
  const lower = (s: string) =>
    s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const key = lower(name).replace(/^ls\.?\s+/, '');
  if (!key) return null;
  const hits = accounts.filter((a) => {
    const full = lower(a.fullName);
    return full === key || full.endsWith(' ' + key);
  });
  return hits.length === 1 ? hits[0].id : null;
}
