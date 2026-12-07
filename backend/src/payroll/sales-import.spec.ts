import * as ExcelJS from 'exceljs';
import { guessAccount, parseSalesFile } from './sales-import';

/** File mẫu giống bảng chốt công của kế toán: tiêu đề ở dòng 3, dữ liệu từ dòng 4. */
async function makeFile(
  rows: [string, ExcelJS.CellValue, string][],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Doanh số');
  ws.getRow(3).values = ['STT', 'Họ Tên', 'SALE', 'TỔNG CÔNG', 'Loại hình'];
  rows.forEach(([sale, days, type], i) => {
    ws.getRow(4 + i).values = [i + 1, `LĐ ${i + 1}`, sale, days, type];
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('parseSalesFile', () => {
  it('đếm LĐ trên 6 công theo CT/TV, bỏ công ghi chữ và công ≤ 6', async () => {
    const buf = await makeFile([
      ['LS An', 14, 'CT'],
      ['LS An', 6.5, 'CT'], // trên 6 công → vẫn tính (như công thức file)
      ['LS An', 6, 'CT'], // đúng 6 → không tính
      ['LS An', 'ko có công', 'TV'],
      ['LS An', 20, 'TV'],
      ['ls an ', { formula: 'A1', result: 9 }, 'tv'],
      ['LS Bình', { formula: 'A1' }, 'CT'], // không có kết quả = 0
      ['LS Bình', 10, 'X'], // loại hình lạ
    ]);
    const p = await parseSalesFile(buf);
    expect(p.total_rows).toBe(8);
    expect(p.unknown_type).toBe(1);
    expect(p.not_counted).toBe(4);
    expect(p.groups).toEqual([
      { name: 'LS An', ct: 2, tv: 2, rows: 6 },
      { name: 'LS Bình', ct: 0, tv: 0, rows: 2 },
    ]);
  });

  it('báo lỗi khi thiếu cột', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('x').getRow(1).values = ['SALE', 'TỔNG CÔNG'];
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    await expect(parseSalesFile(buf)).rejects.toThrow('Loại hình');
  });
});

describe('guessAccount', () => {
  const accounts = [
    'Lương Khánh Linh',
    'Hoàng Ngọc Linh',
    'Nguyễn Ngọc Anh',
    'Lê Minh Ánh',
  ].map((n) => ({ id: n, fullName: n }));

  it('bỏ "LS", nhận khi đúng 1 người có tên kết thúc như vậy', () => {
    expect(guessAccount('LS Khánh Linh', accounts)).toBe('Lương Khánh Linh');
    expect(guessAccount('LS Ngọc Anh', accounts)).toBe('Nguyễn Ngọc Anh');
  });

  it('trùng nhiều người hoặc không ai → để kế toán chọn', () => {
    expect(guessAccount('LS Linh', accounts)).toBeNull();
    expect(guessAccount('LS Ánh Lê', accounts)).toBeNull();
  });

  it('giữ dấu: "Anh" không nhận nhầm "Ánh"', () => {
    expect(guessAccount('LS Minh Anh', accounts)).toBeNull();
  });
});
