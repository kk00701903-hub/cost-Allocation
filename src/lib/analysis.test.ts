import { describe, expect, test } from 'vitest';
import type { MonthResult, ResRow } from './result';
import { explainTeam, teamItems, teamMetrics, teamShippers, teamsOf } from './analysis';

const R = (부서명: string, 세부항목: string, 화주명: string, 금액: number): ResRow => ({ 부서명, 세부항목, 화주명, 금액 });
const M = (t: MonthResult['tables']): MonthResult => ({ source: 'test', at: '', tables: t });
// 가팀: 배송비는 줄고, 다팀이 내준 부서간 조정(구간운송료)을 받아 간선비가 늘어남 / 화주 새로 생김
const m2 = M({
  dlv: [R('가팀', '월임운송료', '갑', 100), R('나팀', '월임운송료', '을', 300)],
  trk: [R('가팀', '구간운송료', '갑', 10), R('나팀', '구간운송료', '을', 50)],
  adj: [R('가팀', '구간운송료', '갑', 5), R('다팀', '구간운송료', '병', -5)],
  lab0: [R('가팀', '도급료', '', 50), R('나팀', '도급료', '', 50)],
  lab1: [R('가팀', '도급료', '갑', 55), R('나팀', '도급료', '을', 45)],
});
const m1 = M({ dlv: [R('가팀', '월임운송료', '갑', 95), R('나팀', '월임운송료', '을', 280)], trk: [R('가팀', '구간운송료', '갑', 40), R('나팀', '구간운송료', '을', 40)] });
const m0 = M({
  dlv: [R('가팀', '월임운송료', '갑', 90), R('가팀', '월임운송료', '정', 3), R('나팀', '월임운송료', '을', 250)],
  trk: [R('가팀', '구간운송료', '갑', 35), R('나팀', '구간운송료', '을', 40)],
  adj: [R('가팀', '구간운송료', '갑', 30), R('다팀', '구간운송료', '병', -30)],
  lab0: [R('가팀', '도급료', '', 40), R('나팀', '도급료', '', 60)],
  lab1: [R('가팀', '도급료', '갑', 48), R('나팀', '도급료', '을', 52)],
});
const ms = [m2, m1, m0];

describe('팀 3개월 분석', () => {
  test('팀 목록·지표', () => {
    expect(teamsOf(ms)).toEqual(['나팀', '가팀', '다팀']);
    const g = (t: string, k: string) => teamMetrics(ms).find((r) => r.팀 === t && r.지표 === k)!.v;
    expect(g('가팀', '운송비 합계')).toEqual([110, 135, 128]);
    expect(g('가팀', '운송비 비중(%)').map((x) => Math.round(x * 10) / 10)).toEqual([23.9, 29.7, 30.6]);
    expect(g('가팀', '부서간 조정')).toEqual([5, 0, 30]);
    expect(g('가팀', '노무비 조정(후−전)')).toEqual([5, 0, 8]);
  });
  test('항목·화주', () => {
    expect(teamItems(ms, '가팀').find((r) => r.구분 === '간선비')!.v).toEqual([10, 40, 35]);
    const sh = teamShippers(ms, '가팀', ['dlv']);
    expect(sh.find((r) => r.대상 === '정')!.v).toEqual([0, 0, 3]);
  });
  test('원인 설명', () => {
    const t = explainTeam(ms, '가팀', ['9월', '10월', '11월']).join('\n');
    expect(t).toContain('【10월 대비 운송비】 135 → 128 −7');
    expect(t).toContain('금액은 줄었지만 전체가 더 많이 줄어 비중은 올라감');
    expect(t).toContain('【9월 대비 운송비】 110 → 128 +18');
    expect(t).toContain('간선비에서 가장 크게 바뀐 항목: 구간운송료 10 → 35');
    expect(t).toMatch(/부서간 조정으로 받은 금액 5 → 30 \(\+25\).*가장 많이 더 내준 팀: 다팀/);
    expect(t).toContain('새로 생긴 화주 1곳: 정 3');
    expect(t).toContain('이번 달 조정을 가장 많이 받는 팀');
  });
});
