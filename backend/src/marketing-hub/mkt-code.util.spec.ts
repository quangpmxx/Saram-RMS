import {
  extractMktCodes,
  normalizeMktCode,
  personForCampaign,
} from './mkt-code.util';

describe('mkt-code.util', () => {
  it('tách mã trong ngoặc vuông, không phân biệt hoa thường, đặt đâu cũng được', () => {
    expect(extractMktCodes('[huong] Goertek T12')).toEqual(['HUONG']);
    expect(extractMktCodes('Goertek [ TUAN ] - test [X]')).toEqual(['TUAN']);
    expect(extractMktCodes('Goertek T12 (HUONG)')).toEqual([]);
  });

  it('lấy người có mã đầu tiên khớp; mã lạ bỏ qua', () => {
    const byCode = new Map([['HUONG', 'h']]);
    expect(personForCampaign('[ABC] [HUONG] camp', byCode)).toBe('h');
    expect(personForCampaign('[ABC] camp', byCode)).toBeNull();
  });

  it('chuẩn hoá mã nhập tay', () => {
    expect(normalizeMktCode(' [hu ong] ')).toBe('HUONG');
    expect(normalizeMktCode('   ')).toBeNull();
  });
});
