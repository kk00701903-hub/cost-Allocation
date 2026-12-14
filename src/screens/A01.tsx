'use client';
import { useMemo, useState } from 'react';
import Screen, { type Check } from '../ui/Screen';
import Grid from '../ui/Grid';
import { MonthCond, useExcel } from '../ui/common';
import { useApp } from '../lib/store';
import type { Col, Row } from '../lib/types';
import { ACC_BASE, ACC_ROWS, verdict } from '../lib/accuracy';
import { n, s, sumCol, ymDash } from '../lib/util';

/** 정확도 점검 (2026-12-14) — 메뉴별로 종합정보와 몇 % 같은지(9월 대사) + 이번 달 결과의 합계 보존 점검 */
const TABS = [{ key: 'acc', title: '메뉴별 정확도(9월 대사)' }, { key: 'self', title: '이번 달 자체 점검' }];

const ACC_COLS: Col[] = [
  { k: '메뉴', w: 140 }, { k: '항목', w: 180 },
  { k: '행 일치율(%)', w: 90, type: 'pct', dec: 2, bg: '#eef4fb' }, { k: '금액 일치율(%)', w: 100, type: 'pct', dec: 2, bg: '#eef4fb' }, { k: '판정', w: 90, align: 'c' },
  { k: '같은 행', w: 80, type: 'int' }, { k: '전체 행', w: 80, type: 'int' }, { k: '비교 단위', w: 170 },
  { k: '남은 차이 원인', w: 420 }, { k: '풀리는 방법', w: 240 },
];
const SELF_COLS: Col[] = [
  { k: '메뉴', w: 150 }, { k: '점검', w: 300 }, { k: '기준 값', w: 140, type: 'int' }, { k: '비교 값', w: 140, type: 'int' },
  { k: '차이', w: 110, type: 'int' }, { k: '허용 차이', w: 90, type: 'int' }, { k: '결과', w: 100, align: 'c' }, { k: '설명', w: 360 },
];
/** 소수 둘째 자리 반올림 — 다 맞지 않았는데 100.00 으로 보이지 않게 99.99 로 막음 (2026-12-14: 전에는 첫째 자리 버림이라 99.79→99.7 처럼 낮게 보였음) */
const pct2 = (ok: number, all: number) => { const v = Math.round((ok / all) * 10000) / 100; return ok < all && v >= 100 ? 99.99 : v; };
const T5 = ['월임용차료', '도로비', '유류대', '추가변동수당', '구간용차료'];

export default function A01() {
  const app = useApp();
  const [tab, setTab] = useState('acc');
  const xlA = useExcel(ACC_COLS, '정확도점검_9월대사.xlsx');
  const xlS = useExcel(SELF_COLS, `${app.month}_자체점검.xlsx`);

  const accRows: Row[] = useMemo(() => ACC_ROWS.map((r) => {
    const rowPct = r.맞음 != null && r.전체 ? (r.맞음 / r.전체) * 100 : null;
    const v = r.맞음 == null ? (r.메뉴.includes('추가배분') ? '대조 자료 없음' : '계산 없음') : verdict(rowPct, r.금액);
    return {
      메뉴: r.메뉴, 항목: r.항목, '비교 단위': r.단위, '같은 행': r.맞음 ?? '', '전체 행': r.전체 ?? '',
      '행 일치율(%)': rowPct == null ? '' : pct2(r.맞음!, r.전체!), '금액 일치율(%)': r.금액 ?? '',
      판정: v, '남은 차이 원인': r.원인, '풀리는 방법': r.해결,
    };
  }), []);

  // 이번 달 결과로 다시 셀 수 있는 것: 입력 = 배분(합계 보존), 산출재고 등식, 부서간 조정 0
  const selfRows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const add = (메뉴: string, 점검: string, a: number | null, b: number | null, tol: number, 설명: string) => {
      const none = a == null || b == null;
      const d = none ? null : Math.round((b - a) * 100) / 100;
      out.push({ 메뉴, 점검, '기준 값': a == null ? '' : Math.round(a), '비교 값': b == null ? '' : Math.round(b), 차이: d == null ? '' : Math.round(d), '허용 차이': tol, 결과: none ? '생성 전' : Math.abs(d!) <= tol ? '같음' : '차이', 설명 });
    };
    const has = (k: string) => app.has(k) && app.rows(k).length > 0;
    const sumOf = (k: string, col: string) => (has(k) ? sumCol(app.rows(k), col) : null);
    // 산출재고: 기초 + 입고 − 배송 = 산출 (이고는 센터 사이 이동이라 전체 합에서 상쇄)
    const m07 = sumOf('M07.actual', '산출재고EA');
    const open = sumOf('M05.actual', '총계'), inb = sumOf('M06.actual', '총계'), outb = sumOf('M03.actual', '총계');
    add('산출 재고 조회', '기초재고 + 입고 − 배송 출고 = 산출재고 (EA 전체 합)', open != null && outb != null ? open + (inb ?? 0) - outb : null, m07, 1, '이고는 센터 사이 이동이라 전체 합에서는 상쇄됨. 조정입력이 있으면 그만큼 차이 남');
    add('보관비 배분 조회', '보관비입력 총계 = 배분원가 합계', sumOf('M08.input', '총계'), sumOf('M08.alloc', '배분원가'), 1, '미배분 행(그 부서·온도에 물동량 없음)도 배분원가에 들어 있음');
    const a9 = sumOf('M09.alloc', '배송비계'), p9 = sumOf('M09.pnl', '금액');
    add('배송비 배분 조회', '배송비 배분 = 손익생성', a9, p9, has('M09.pnl') ? app.rows('M09.pnl').length : 1, '행마다 반올림해 행 수만큼의 원 단위 차이는 허용(종합정보와 같음)');
    const i10 = has('M10.input') ? app.rows('M10.input').reduce((t, r) => t + T5.reduce((x, k) => x + n(r[k]), 0), 0) : null;
    add('간선비 배분 조회', '간선비입력 5개 항목 합 = 화주별 합계', i10, sumOf('M10.shipper', '합계'), 1, '월임용차료·도로비·유류대·추가변동수당·구간용차료');
    add('간선비 배분 조회', '부서별 합계 = 화주별 합계', sumOf('M10.shipper', '합계'), sumOf('M10.dept', '합계'), 1, '');
    add('간선비 배분 조회', '부서간조정 합계 = 0', has('M10.deptadj') ? 0 : null, sumOf('M10.deptadj', '금액'), 1, '받은 팀과 내준 팀 금액이 같아야 함');
    const s11 = has('M11.shipper') ? app.rows('M11.shipper') : [];
    const depts = new Set(s11.map((r) => s(r.관리부서)));
    const pool = has('M11.input') && s11.length ? app.rows('M11.input').filter((r) => depts.has(s(r.관리부서))).reduce((t, r) => t + n(r.총계), 0) : null;
    add('노무비 배분 조회', '작업 있는 부서 도급료 = 화주별 배분액', pool, s11.length ? sumCol(s11, '배분액') : null, 1, '작업량이 없는 부서의 도급료는 배분하지 않음');
    add('일반관리비 배분 조회', '일반관리비입력 = 배분액 합계', sumOf('M13.input', '금액'), sumOf('M13.alloc', '배분액'), 1, '');
    return out;
  }, [app, app.version]);

  const checks: Check[] = useMemo(() => {
    const c: Check[] = [];
    const rs = accRows.filter((r) => typeof r['행 일치율(%)'] === 'number');
    const bad = rs.filter((r) => r.판정 === '차이 있음');
    c.push({ level: 'info', title: `9월 대사 ${rs.length}개 항목 — 일치 ${rs.filter((r) => r.판정 === '일치').length} · 거의 일치 ${rs.filter((r) => r.판정 === '거의 일치').length} · 차이 작음 ${rs.filter((r) => r.판정 === '차이 작음').length} · 차이 있음 ${bad.length}`, detail: '배분 메뉴의 합계(총액)는 모두 종합정보와 원 단위까지 같음' });
    if (bad.length) c.push({ level: 'warn', title: '차이 있음', detail: bad.map((r) => `${r.메뉴} ${r.항목}`).join(', ') });
    const sd = selfRows.filter((r) => r.결과 === '차이');
    const sn = selfRows.filter((r) => r.결과 === '생성 전');
    c.push(sd.length ? { level: 'warn', title: `${ymDash(app.month)} 자체 점검 차이 ${sd.length}건`, detail: sd.map((r) => `${r.메뉴}: ${r.점검}`).join(' / ') }
      : { level: 'ok', title: `${ymDash(app.month)} 자체 점검 ${selfRows.length - sn.length}건 모두 같음${sn.length ? ` (생성 전 ${sn.length}건)` : ''}` });
    return c;
  }, [accRows, selfRows, app.month]);

  const xl = tab === 'acc' ? xlA : xlS;
  return (
    <Screen id="CA-A01" title="정확도 점검" menu="A01" tabs={TABS} tab={tab} onTab={setTab}
      conds={tab === 'acc' ? <span className="hint">기준: {ACC_BASE}. 판정은 금액 일치율(없으면 행 일치율) 기준 — 일치 100% · 거의 일치 99.5% 이상 · 차이 작음 95% 이상</span>
        : <><MonthCond /><span className="hint">이 앱에 만들어 둔 이번 달 결과로 합계가 보존됐는지 다시 셉니다(종합정보와 비교하는 것은 아님).</span></>}
      onQuery={() => app.say('조회되었습니다.')}
      onExcel={xl.exportNow}
      checks={checks}
      help={<div>
        <h4>무엇을 보나</h4>
        <p><b>메뉴별 정확도</b>: 9월 실데이터를 이 앱으로 원천부터 다시 만들어 종합정보 9월 결과와 행마다 맞춰 본 결과다. 같은 행은 금액 ±1원, 작업량 ±0.05, CBM ±0.001 안이다.</p>
        <ul>
          <li>행 일치율 = 같은 행 ÷ 전체 행</li>
          <li>금액 일치율 = 1 − (행별 금액 차이 절대값 합 ÷ 종합정보 금액 합). 노무비처럼 모든 행이 몇 원씩 다르면 행 일치율은 낮아도 금액 일치율은 높다.</li>
          <li>기준관리·원천 메뉴는 계산이 없어 「계산 없음」.</li>
        </ul>
        <p><b>이번 달 자체 점검</b>: 고른 달에 만든 결과로 입력 = 배분, 산출재고 등식, 부서간 조정 0 을 다시 센다. 종합정보와 비교하는 것은 아니고, 계산이 돈을 잃거나 만들지 않았는지 본다.</p>
        <h4>남은 차이</h4>
        <p>대부분 9월 원천 자료(배송 물동량 행 부족, 보관비 단위CBM)에서 온다. 「풀리는 방법」의 번호는 개발자 2차 요청서 순번이다.</p>
      </div>}
    >
      <Grid cols={tab === 'acc' ? ACC_COLS : SELF_COLS} rows={tab === 'acc' ? accRows : selfRows} onView={xl.onView} />
    </Screen>
  );
}
