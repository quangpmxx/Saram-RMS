import * as ExcelJS from 'exceljs';
import {
  BANK_SHEET_NAME,
  bankCodeOf,
  buildBankTransferXlsx,
  toBankName,
} from './bank-transfer';

describe('buildBankTransferXlsx', () => {
  it('đúng khuôn "Lệnh chi sale": STT, họ tên, số TK (giữ số 0), tên không dấu, mã NH, số tiền, nội dung', async () => {
    const buf = await buildBankTransferXlsx(
      [
        {
          full_name: 'Nguyễn Văn Đức',
          account_number: '0491000000001',
          holder: null,
          bank: 'Vietinbank',
          amount: 7123456.6,
        },
        {
          full_name: 'Lê Thị B',
          account_number: '123',
          holder: 'LÊ THỊ BÉ',
          bank: '79310001',
          amount: 5000000,
        },
      ],
      10,
      2026,
    );
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(BANK_SHEET_NAME)!;
    expect(ws).toBeDefined();
    expect(ws.getCell('C1').value).toBe('so tai khoan');
    expect(ws.getRow(2).values).toEqual([
      undefined,
      1,
      'Nguyễn Văn Đức',
      '0491000000001',
      undefined,
      undefined,
      undefined,
      'NGUYEN VAN DUC',
      undefined,
      '01203001',
      7123457,
      'VND',
      'THANH TOAN LUONG THANG 10 NAM 2026',
    ]);
    expect(ws.getCell('G3').value).toBe('LE THI BE');
    expect(ws.getCell('I3').value).toBe('79310001');
    expect(ws.rowCount).toBe(3);
  });

  it('tên không dấu / mã ngân hàng', () => {
    expect(toBankName('  Đỗ  thị Ánh ')).toBe('DO THI ANH');
    expect(bankCodeOf(null)).toBe('01203001');
    expect(bankCodeOf('VCB')).toBe('01203001');
  });
});
