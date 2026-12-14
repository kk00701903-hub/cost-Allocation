import { describe, expect, it } from 'vitest';
import { readProductMaster } from './excel';
import { applyProductMaster, tempFromCode } from '../calc/volume';

const CSV = `OWNERID,OWNERNAME,ITEMID,ITEMNAME,ITEMTEMPFLAG,ITEMTEMPFLAG_NAME,SALE_UNITQTY,SALE_ITEMCBM,SALE_PACKUNIT,STOCKTYPE,STOCKTYPE_NAME,STATUS,STATUS_NAME,UPDATED
1762,(주)미트벨리,A1,냉동 제품,3,냉동,1,0.02,EA,1,보관,1,정상품,2024/01/10 오후 1:15:15
1762,(주)미트벨리,A2,소스, 매운맛, 2kg,1,상온,5,0.03,PK,2,CrossDock,1,정상품,2024/01/10 오후 1:15:15
1762,(주)미트벨리,A3,빈 온도,0,null,1,0.04,EA,1,보관,1,정상품,2024/01/10 오후 1:15:15
`;

describe('제품 마스터', () => {
  it('제품명에 쉼표가 있어도 읽음', async () => {
    const { rows, skipped } = await readProductMaster(new File([CSV], '제품마스터.csv'));
    expect(skipped).toBe(0);
    expect(rows.map((r) => [r.ITEMID, r.ITEMNAME, r.ITEMTEMPFLAG_NAME, r.SALE_ITEMCBM])).toEqual([
      ['A1', '냉동 제품', '냉동', '0.02'], ['A2', '소스, 매운맛, 2kg', '상온', '0.03'], ['A3', '빈 온도', 'null', '0.04']]);
  });
  it('온도는 마스터, 단위CBM은 원천 우선', async () => {
    const { rows } = await readProductMaster(new File([CSV], '제품마스터.csv'));
    const prod = new Map([['1762|A1', { cbm: 0.5, temp: '' }], ['1762|A3', { cbm: 0, temp: '냉장' }]]);
    applyProductMaster(prod, rows);
    expect(prod.get('1762|A1')).toEqual({ cbm: 0.5, temp: '냉동' });
    expect(prod.get('1762|A2')).toEqual({ cbm: 0.03, temp: '상온' });
    expect(prod.get('1762|A3')).toEqual({ cbm: 0.04, temp: '냉장' });
  });
  it('자기 화주 행이 없으면 공통 제품(9006 등) 행, 다른 화주 행은 안 씀, 어디에도 없으면 missing', () => {
    const master = [
      { OWNERID: '9006', ITEMID: ' CC310001', ITEMTEMPFLAG_NAME: '냉동', SALE_ITEMCBM: '0.01' },
      { OWNERID: '9006', ITEMID: 'CC110002', ITEMTEMPFLAG_NAME: '상온', SALE_ITEMCBM: '0.02' },
      { OWNERID: '9006', ITEMID: 'X9', ITEMTEMPFLAG_NAME: '냉장', SALE_ITEMCBM: '0.03' },
      { OWNERID: '3000', ITEMID: 'X9', ITEMTEMPFLAG_NAME: '상온', SALE_ITEMCBM: '0.04' },
      { OWNERID: '3000', ITEMID: 'Y1', ITEMTEMPFLAG_NAME: '냉동', SALE_ITEMCBM: '0.05' },
    ];
    const prod = new Map<string, { cbm: number; temp: string; missing?: boolean }>([
      ['3500|CC310001', { cbm: 0.5, temp: '' }], ['3500|CC110002', { cbm: 0, temp: '' }],
      ['3000|X9', { cbm: 0, temp: '' }], ['3600|X9', { cbm: 0, temp: '' }], ['3000|ZZ1', { cbm: 0.1, temp: '' }], ['3500|ZZ1', { cbm: 0.1, temp: '' }], ['3600|Y1', { cbm: 0.1, temp: '' }],
    ]);
    applyProductMaster(prod, master);
    expect(prod.get('3500|CC310001')).toEqual({ cbm: 0.5, temp: '냉동' });
    expect(prod.get('3500|CC110002')).toEqual({ cbm: 0.02, temp: '상온' });
    expect(prod.get('3000|X9')).toEqual({ cbm: 0.04, temp: '상온' }); // 자기 화주 행 우선
    expect(prod.get('3600|X9')).toEqual({ cbm: 0.03, temp: '냉장' }); // 제품이 가장 많은 화주(9006) 행
    expect(prod.get('3000|ZZ1')?.missing).toBe(true); // 마스터에 있는 화주인데 자기·공통 어디에도 없음 → 뺌
    expect(prod.get('3500|ZZ1')?.missing).toBeUndefined(); // 마스터에 행이 하나도 없는 화주는 덜 받은 것으로 보고 빼지 않음
    expect(prod.get('3600|Y1')?.missing).toBeUndefined(); // 3600 도 마스터에 없는 화주 (다른 화주 3000 의 Y1 은 쓰지 않음)
    expect(prod.get('3600|Y1')?.temp).toBe('');
  });
  it('마스터가 없을 때 제품코드 규칙으로 온도 추정', () => {
    expect([tempFromCode('CC112879'), tempFromCode('CC313756'), tempFromCode('CC410188'), tempFromCode('TT310104'), tempFromCode('QQ110037'), tempFromCode('305112'), tempFromCode('CC5123')])
      .toEqual(['상온', '냉동', '냉장', '냉동', '상온', '', '']);
  });
});
