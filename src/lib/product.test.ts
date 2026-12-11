import { describe, expect, it } from 'vitest';
import { readProductMaster } from './excel';
import { applyProductMaster } from '../calc/volume';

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
});
