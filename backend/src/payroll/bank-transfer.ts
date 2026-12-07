import * as ExcelJS from 'exceljs';

/**
 * File "Lệnh chi lương.xlsx" để đi lệnh ngân hàng (2026-12-07, user gửi mẫu): giữ ĐÚNG khuôn
 * file kế toán đang dùng — tên sheet "Lệnh chi sale", 12 cột A–L, dữ liệu từ dòng 2 — vì
 * file chuẩn của ngân hàng có công thức nối sang file này theo tên sheet / vị trí ô.
 * Khác mẫu: cột "so tien" là số (mẫu cũ VLOOKUP sang file lương Excel của kế toán).
 */
export const BANK_SHEET_NAME = 'Lệnh chi sale';
export const BANK_FILE_NAME = 'Lệnh chi lương.xlsx';
/** Mã ngân hàng mặc định của mọi dòng trong mẫu kế toán gửi (cột "ten ngan hang"). */
export const DEFAULT_BANK_CODE = '01203001';

export interface BankTransferRow {
  full_name: string;
  account_number: string;
  /** Chủ tài khoản đã lưu (có thể có dấu); trống = lấy họ tên. */
  holder: string | null;
  /** Ô "Ngân hàng" của người đó: là dãy số thì dùng làm mã ngân hàng, không thì mã mặc định. */
  bank: string | null;
  amount: number;
}

const HEADERS = [
  'stt\n(No)',
  'so ref \n(ref no)',
  'so tai khoan',
  'so cmnd\n(ID number)',
  'ngay cap\n(issued date)',
  'noi cap\n(issued place)',
  'ten nguoi huong\n(beneficiary name)',
  'Đia chi nguoi thu huong\n(Beneficiary address)',
  'ten ngan hang\n(bank name)',
  'so tien\n(amount)',
  'loai tien\n(currency)',
  'noi dung\n(content)',
];
const WIDTHS = [
  5.29, 21.71, 21.14, 12.86, 12.57, 14.29, 30, 24.71, 20.71, 12.57, 15.71,
  44.86,
];

/** Chữ in hoa không dấu cho tên người hưởng (ngân hàng không nhận dấu). */
export function toBankName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function bankCodeOf(bank: string | null): string {
  const b = (bank ?? '').trim();
  return /^\d{6,12}$/.test(b) ? b : DEFAULT_BANK_CODE;
}

export async function buildBankTransferXlsx(
  rows: BankTransferRow[],
  month: number,
  year: number,
): Promise<Buffer> {
  const font = (extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({
    name: 'Times New Roman',
    family: 1,
    size: 11,
    ...extra,
  });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(BANK_SHEET_NAME);
  ws.columns = WIDTHS.map((width) => ({ width }));
  const head = ws.getRow(1);
  head.values = HEADERS;
  head.height = 30;
  head.eachCell((c) => {
    c.font = font({ bold: true });
    c.alignment = { horizontal: 'center', wrapText: true };
  });
  const content = `THANH TOAN LUONG THANG ${month} NAM ${year}`;
  rows.forEach((r, i) => {
    const row = ws.getRow(i + 2);
    row.values = [
      i + 1,
      r.full_name,
      r.account_number,
      null,
      null,
      null,
      toBankName(r.holder || r.full_name),
      null,
      bankCodeOf(r.bank),
      Math.round(r.amount),
      'VND',
      content,
    ];
    const mid = { vertical: 'middle' } as const;
    row.getCell(1).alignment = { horizontal: 'center', ...mid };
    row.getCell(2).alignment = { horizontal: 'left', ...mid };
    row.getCell(3).alignment = { horizontal: 'center', ...mid };
    row.getCell(3).numFmt = '@'; // giữ số 0 đầu số tài khoản
    row.getCell(7).alignment = { horizontal: 'left', wrapText: true, ...mid };
    row.getCell(9).alignment = { horizontal: 'center', ...mid };
    row.getCell(9).numFmt = '@';
    row.getCell(10).numFmt = '_(* #,##0_);_(* (#,##0);_(* "-"??_);_(@_)';
    row.getCell(10).alignment = mid;
    row.getCell(11).alignment = mid;
    row.getCell(12).numFmt = '@';
    row.getCell(12).alignment = mid;
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.font = font(col === 7 ? { size: 12 } : col === 9 ? { size: 10 } : {});
    });
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
