import { describe, expect, it } from 'vitest';
import fs from 'fs';
import { readTrips } from './excel';
import { judgeAll, defaultJudgeSettings } from './judge';
import { adjustRows, uploadFileRows } from '../calc/trunk';

/** SCE 「화주별 운행실적관리」에서 내려받은 원본 모양(2026-11 예시 3행, 탭 구분) */
const SAMPLE = `월	배송일	부서	실행부서	사업자번호	화주ID	화주	관리화주ID	관리화주명	회전	차량ID	차량번호	번호	차종구분	차량구분	운송사ID	운송사	품목	매출일	상차지명	상차지주소	하차지명	하차지주소	경유지	거리	운행구분	사업영역	화주타입	매출액	운송료	직접등록	도로비	유류대	외부주유	요소수	외부요소수	구간료	추가변동수당	상차지권역	하차지권역	권역구분	운송일내 멀티화주	회전내 멀티화주	관리번호	월임료(자동생성)	인센티브(계산)	운행구분(자동계산)	운행구분 계산일시	유류대(운행구분계산시)	미지급마감	원가마감이력	
2026-11	2026-11-02	유통물류사업1팀	김해운영1팀	2148196569	3869	(주)한솥	3869	(주)한솥	1	P200181333	위드텍 임시1	임시1	2.5톤(M)	구간차량	203123	유한회사 위드텍	냉장	2026-11-02	제때 이천센터	경기 이천시 마장면 이장로 157번길 58	제때 부산센터	경상남도 김해시 한림면 명동리 1112-1 / 제때 부산센터	제때 부산센터	0		유통물류사업	화주사	0	0	false	0	0	0	0	0	420000	0	수도권	영남권	권역간	false	false	261031-01545242	0	0		1901-01-01	0	false		5645812
2026-11	2026-11-03	유통물류사업1팀	김해운영1팀	2148196569	3869	(주)한솥	3869	(주)한솥	1	P200181333	위드텍 임시1	임시1	2.5톤(M)	구간차량	203123	유한회사 위드텍	냉장	2026-11-03	제때 이천센터	경기 이천시 마장면 이장로 157번길 58	제때 부산센터	경상남도 김해시 한림면 명동리 1112-1 / 제때 부산센터	제때 부산센터	0		유통물류사업	화주사	0	0	false	0	0	0	0	0	480000	0	수도권	영남권	권역간	false	false	261102-01546807	0	0		1901-01-01	0	false		5646051
2026-11	2026-11-04	유통물류사업1팀	김해운영1팀	2148196569	3869	(주)한솥	3869	(주)한솥	1	P200181333	위드텍 임시1	임시1	2.5톤(M)	구간차량	203123	유한회사 위드텍	냉장	2026-11-04	제때 이천센터	경기 이천시 마장면 이장로 157번길 58	제때 부산센터	경상남도 김해시 한림면 명동리 1112-1 / 제때 부산센터		0		유통물류사업	화주사	0	0	false	0	0	0	0	0	190000	0	수도권	영남권	권역간	false	false	261103-01549553	0	0		1901-01-01	0	false		5646391
`;

describe('SCE 화주별 운행실적관리 원본 → 권역판정 → 간선비업로드', () => {
  it('사업영역이 공동물류 원가배분 대상이 아닌 행은 뺀다', async () => {
    const lines = SAMPLE.trimEnd().split('\n');
    const body = [...lines, lines[1].replace('\t유통물류사업\t', '\t수배송\t')].join('\n');
    const { trips, dropped } = await readTrips(new File([body], 'sce.txt'), () => {});
    expect(trips.length).toBe(3);
    expect(dropped).toEqual({ 수배송: 1 });
  });
  for (const [nm, body] of [['sce.txt', SAMPLE], ['sce.csv', SAMPLE.replace(/\t/g, ',')]] as const) it(nm, async () => {
    const { trips, month } = await readTrips(new File([body], nm), () => {});
    expect(month).toBe('202611');
    expect(trips.length).toBe(3);
    const t = trips[0];
    expect([t.date, t.dept, t.shipperId, t.shipper, t.src, t.dst, t.carType, t.section, t.srcZone, t.dstZone, t.zone])
      .toEqual(['2026-11-02', '김해운영1팀', '3869', '(주)한솥', '제때 이천센터', '제때 부산센터', '구간차량', 420000, '수도권', '영남권', '권역간']);
    const st = defaultJudgeSettings(JSON.parse(fs.readFileSync('public/data/centers.json', 'utf8')));
    expect(judgeAll(trips, st, {}).map((r) => r.v)).toEqual(['확인필요', '확인필요', '확인필요']);
    // 권역내로 정하면 김해운영1팀(6520) 권역간 −1,090,000 / 권역내 +1,090,000 한 쌍
    st.masterOverrides['(주)한솥|제때 이천센터|제때 부산센터'] = '권역내';
    const up = adjustRows(trips, judgeAll(trips, st, {}), st.alloc, '202611', 'x');
    expect(up.map((r) => [r.실적월, r.부서코드, r.이고구분, r.구간용차료, r.합계]))
      .toEqual([['2026-11', 6520, '권역간', -1090000, -1090000], ['2026-11', 6520, '권역내', 1090000, 1090000]]);
    // 종합정보 업로드 양식(간선비_업로드_샘플.xlsx): 실적년월·부서·비용구분·이고구분·월임용차료·도로비·유류대·추가변동수당·구간용차료
    expect(uploadFileRows(up)[1]).toEqual({ 실적년월: 202611, 부서: 6520, 비용구분: '간선비', 이고구분: '권역내', 월임용차료: 0, 도로비: 0, 유류대: 0, 추가변동수당: 0, 구간용차료: 1090000 });
  });
});
