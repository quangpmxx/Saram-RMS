import { evaluateFormula } from './formula';
import { PAYROLL_VARIABLES } from './payroll.service';
import { DEFAULT_COMPONENTS } from './payroll-presets';

/** Bộ thành phần mặc định (mẫu phiếu lương Saram): công thức chạy được, mã không trùng. */
describe('Thành phần lương mặc định', () => {
  const scope: Record<string, number> = {};
  for (const v of PAYROLL_VARIABLES) scope[v.code] = 1;

  it('công thức hợp lệ, mã không trùng', () => {
    for (const c of DEFAULT_COMPONENTS) {
      if (c.formula)
        expect(() => evaluateFormula(c.formula!, scope)).not.toThrow();
    }
    expect(new Set(DEFAULT_COMPONENTS.map((c) => c.code)).size).toBe(
      DEFAULT_COMPONENTS.length,
    );
  });

  it('khớp phiếu lương mẫu: tiền ăn theo mọi công đi làm (cả Chủ nhật, user 2026-12-07), doanh số theo đầu người khi có mức riêng', () => {
    const f = (code: string) =>
      DEFAULT_COMPONENTS.find((c) => c.code === code)!.formula!;
    expect(
      evaluateFormula(f('TIEN_AN'), { CONG_THUC_TE: 31, CONG_CHUAN: 27 }),
    ).toBe(930000);
    expect(
      evaluateFormula(f('DOANH_SO'), {
        MUC_HOA_HONG: 50000,
        SO_LAO_DONG: 4,
        HOA_HONG_DAU: 1,
        HOA_HONG_GIO: 999,
      }),
    ).toBe(200000);
    expect(
      evaluateFormula(f('DOANH_SO'), {
        MUC_HOA_HONG: 0,
        SO_LAO_DONG: 4,
        HOA_HONG_DAU: 240000,
        HOA_HONG_GIO: 860000,
      }),
    ).toBe(1100000);
  });
});

describe('Bảo hiểm mặc định', () => {
  it('khoản Bảo hiểm mặc định 525.000 cho mọi người', () => {
    expect(DEFAULT_COMPONENTS.find((c) => c.code === 'BAO_HIEM')?.formula).toBe(
      '525000',
    );
  });
});

describe('Tiền ăn', () => {
  it('30.000 × công đi làm thật, kể cả vượt công chuẩn do làm Chủ nhật', () => {
    const f = DEFAULT_COMPONENTS.find((c) => c.code === 'TIEN_AN')!.formula!;
    // Công chuẩn 25 (không gồm Chủ nhật), đi làm 27 công (có 2 Chủ nhật) → 27 × 30.000.
    expect(evaluateFormula(f, { CONG_THUC_TE: 27, CONG_CHUAN: 25 })).toBe(
      810000,
    );
  });
});
