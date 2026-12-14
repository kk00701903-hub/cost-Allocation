'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Screen, { Cond, type Check } from '../ui/Screen';
import Grid from '../ui/Grid';
import { useApp } from '../lib/store';
import { dbGet, dbSet } from '../lib/db';
import type { Col, Row } from '../lib/types';
import { exportRows } from '../lib/excel';
import { KINDS, compareByDept, compareByShipper, fromApp, htmlTableToTsv, parsePaste, readKindFile, readResultBook, resultKey, type Kind, type MonthResult } from '../lib/result';
import { prevYm, stamp, ymDash } from '../lib/util';
import { explainTeam, teamItems, teamMetrics, teamShippers, teamsOf } from '../lib/analysis';

/**
 * 월별 결과 비교 (CA-C01, 2026-12-10 추가) — 기준월과 비교월의 종합정보 반영 금액(배송비·간선비·부서간조정·노무비)을 부서·세부항목·화주별로 나란히.
 * 달마다 결과를 넣는 방법: 결과 보고 엑셀 올리기 / 종합정보 표 붙여넣기 / 이 앱 계산 가져오기.
 * 팀 분석(3개월, 2026-12-11): 전전월·전월·기준월 팀별 지표와, 팀을 고르면 늘어난/줄어든 원인(항목·부서간 조정·화주)을 문장으로 — src/lib/analysis.ts
 */
const MONTHS = (() => { const a: string[] = []; for (let y = 2025; y <= 2027; y++) for (let m = 1; m <= 12; m++) a.push(`${y}${String(m).padStart(2, '0')}`); return a; })();
const TABS = [{ key: 'trend', title: '팀 분석(3개월)', added: true }, { key: 'dept', title: '부서·항목별', added: true }, { key: 'ship', title: '화주별', added: true }, { key: 'src', title: '자료 넣기', added: true }];
const P = { name: '#fffbe8', num: '#eef7ec', kind: '#f3e8f8' };

export default function C01() {
  const app = useApp();
  const a = app.month;
  const [b, setB] = useState(prevYm(app.month));
  const [ra, setRa] = useState<MonthResult | undefined>();
  const [rb, setRb] = useState<MonthResult | undefined>();
  const [tab, setTab] = useState('trend');
  const [r3, setR3] = useState<(MonthResult | undefined)[]>([undefined, undefined, undefined]);
  const [team, setTeam] = useState('');
  const [kindF, setKindF] = useState('');
  const [view, setView] = useState<Row[]>([]);
  const [pasteKind, setPasteKind] = useState<Kind>('trk');
  const [pasteMonth, setPasteMonth] = useState(a);
  const [text, setText] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const kindFile = useRef<HTMLInputElement>(null);

  const p1 = prevYm(a), p2 = prevYm(p1);
  const load = async () => {
    setRa(await dbGet<MonthResult>(resultKey(a))); setRb(await dbGet<MonthResult>(resultKey(b)));
    setR3([await dbGet<MonthResult>(resultKey(p2)), await dbGet<MonthResult>(resultKey(p1)), await dbGet<MonthResult>(resultKey(a))]);
  };
  useEffect(() => { setB(prevYm(app.month)); setPasteMonth(app.month); }, [app.month]);
  useEffect(() => { void load(); }, [a, b]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (ym: string, tables: MonthResult['tables'], source: string, merge = true, raw: MonthResult['raw'] = {}) => {
    const old = merge ? await dbGet<MonthResult>(resultKey(ym)) : undefined;
    const next: MonthResult = { source: old ? `${old.source} + ${source}` : source, at: stamp(app.user), tables: { ...(old?.tables ?? {}), ...tables }, raw: { ...(old?.raw ?? {}), ...raw } };
    await dbSet(resultKey(ym), next);
    app.say(`${ymDash(ym)} 결과 저장: ${Object.keys(tables).map((k) => KINDS.find((x) => x.k === k)?.name).join(', ')} (${source})`);
    await load();
  };

  const upload = (f: File) => app.run('결과 파일 올리기', async () => {
    const { month, tables, raw } = await readResultBook(f);
    if (!Object.keys(tables).length) { app.say('결과 보고 엑셀 양식의 시트(1. 배송비 배분 등)를 찾지 못했습니다.'); return; }
    const ym = month || a;
    if (!window.confirm(`${f.name}\n→ ${ymDash(ym)} 결과로 저장합니다 (${Object.entries(tables).map(([k, r]) => `${KINDS.find((x) => x.k === k)?.name} ${r?.length}행`).join(', ')}). 계속할까요?`)) return;
    await save(ym, tables, f.name, false, raw);
  });
  const paste = () => app.run('종합정보 표 붙여넣기', async () => {
    const { rows, raw } = parsePaste(pasteKind, text);
    if (!rows.length) { app.say('붙여넣은 글에서 행을 찾지 못했습니다(세부항목·금액 열 필요).'); return; }
    await save(pasteMonth, { [pasteKind]: rows }, `종합정보 붙여넣기(${KINDS.find((x) => x.k === pasteKind)?.name} ${rows.length}행)`, true, { [pasteKind]: raw });
    setText('');
  });
  const uploadKind = (f: File) => app.run('표 엑셀 넣기', async () => {
    const { rows, raw } = await readKindFile(pasteKind, f);
    if (!rows.length) { app.say('파일 첫 시트에서 세부항목·금액 열이 있는 표를 찾지 못했습니다.'); return; }
    await save(pasteMonth, { [pasteKind]: rows }, `${f.name}(${KINDS.find((x) => x.k === pasteKind)?.name} ${rows.length}행)`, true, { [pasteKind]: raw });
  });
  const makeReport = () => app.run('결과 보고서 만들기', async () => {
    if ((process.env.NEXT_PUBLIC_STORAGE || 'server') !== 'server') { app.say('보고서 만들기는 서버판(로컬 패키지·사내 서버)에서만 됩니다 — 이 화면은 서버 없는 정적 배포입니다.'); return; }
    const r = await fetch(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/tools/report`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ month: la }) }).catch(() => null);
    if (!r) { app.say('보고서 만들기는 로컬 패키지(원가배분_로컬)에서만 됩니다.'); return; }
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string; file?: string; notes?: string[]; template?: string };
    if (!j.ok) { app.say(j.message ?? `보고서 만들기 실패 ${r.status}`); return; }
    app.say(`보고서: ${j.file} (틀 ${j.template}) — ${(j.notes ?? []).join(' / ')}`);
    const a = document.createElement('a'); a.href = `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/tools/report?file=${encodeURIComponent(j.file!)}`; a.click();
  });
  const fromThisApp = () => app.run('앱 계산 가져오기', async () => {
    const t = fromApp((nm) => app.rows(nm));
    if (!Object.keys(t).length) { app.say('이 달 손익생성 표가 없습니다(배송비·간선비·노무비 생성 먼저).'); return; }
    await save(a, t, '앱 계산');
  });

  const L3: [string, string, string] = [ymDash(p2), ymDash(p1), ymDash(a)];
  const teams = useMemo(() => teamsOf(r3), [r3]);
  const story = useMemo(() => (team ? explainTeam(r3, team, L3) : []), [r3, team]); // eslint-disable-line react-hooks/exhaustive-deps
  const trendRows = useMemo<Row[]>(() => {
    const mk = (구분: string, 대상: string, 세부: string, v: [number, number, number], warn = false, pc = false) => {
      const r = (x: number) => (pc ? Math.round(x * 10) / 10 : Math.round(x));
      return { 구분, 대상, 세부, M2: r(v[0]), M1: r(v[1]), M0: r(v[2]), D1: r(v[2] - v[1]), D2: r(v[2] - v[0]), P1: v[1] && !pc ? ((v[2] - v[1]) / Math.abs(v[1])) * 100 : null, _warn: warn ? 1 : null } as unknown as Row;
    };
    if (!team) return teamMetrics(r3).map((m) => mk(m.지표, m.팀, '', m.v, m.지표 === '운송비 합계', m.지표 === '운송비 비중(%)'));
    const items = teamItems(r3, team).map((x) => mk(`항목 · ${x.구분}`, x.세부항목, '', x.v));
    const sh = teamShippers(r3, team).sort((x, y) => Math.max(Math.abs(y.v[2] - y.v[1]), Math.abs(y.v[2] - y.v[0])) - Math.max(Math.abs(x.v[2] - x.v[1]), Math.abs(x.v[2] - x.v[0]))).slice(0, 40)
      .map((x) => mk(`화주 · ${x.구분}`, x.대상, x.세부항목, x.v));
    return [...items, ...sh];
  }, [r3, team]);
  const trendCols: Col[] = [
    { k: '구분', t: team ? '구분' : '지표', w: 130, bg: P.kind }, { k: '대상', t: team ? '세부항목 / 화주' : '팀', w: 170, bg: P.name },
    ...(team ? [{ k: '세부', t: '변동 큰 세부항목', w: 110, bg: P.name } as Col] : []),
    { k: 'M2', t: `${L3[0]}\n(전전월)`, w: 120, type: 'num', dec: 1, bg: P.num }, { k: 'M1', t: `${L3[1]}\n(전월)`, w: 120, type: 'num', dec: 1, bg: P.num }, { k: 'M0', t: `${L3[2]}\n(기준월)`, w: 120, type: 'num', dec: 1, bg: P.num },
    { k: 'D1', t: '전월 대비', w: 115, type: 'num', dec: 1 }, { k: 'D2', t: '전전월 대비', w: 115, type: 'num', dec: 1 }, { k: 'P1', t: '전월 대비\n(%)', w: 75, type: 'pct', dec: 1 },
  ];
  const dept = useMemo(() => compareByDept(ra, rb), [ra, rb]);
  const ship = useMemo(() => compareByShipper(ra, rb), [ra, rb]);
  const rows = (tab === 'ship' ? ship : dept).filter((r) => !kindF || r.구분 === kindF).map((r) => ({ ...r, _warn: r._total ? 1 : null })) as unknown as Row[];
  const la = ymDash(a), lb = ymDash(b);
  const cols: Col[] = [
    { k: '구분', w: 120, bg: P.kind }, { k: '부서명', t: tab === 'ship' ? '화주명' : '부서명', w: 150, bg: P.name }, ...(tab === 'ship' ? [] : [{ k: '세부항목', w: 100, bg: P.name } as Col]),
    { k: 'A', t: `${la}\n(기준월)`, w: 130, type: 'int', sum: tab === 'ship', bg: P.num }, { k: 'B', t: `${lb}\n(비교월)`, w: 130, type: 'int', sum: tab === 'ship', bg: P.num },
    { k: '차이', w: 120, type: 'int', sum: tab === 'ship', bg: P.num }, { k: '증감(%)', w: 80, type: 'pct', dec: 1 },
  ];

  const checks = useMemo<Check[]>(() => {
    const c: Check[] = [];
    for (const [ym, r] of [[a, ra], [b, rb]] as const) {
      const have = KINDS.filter((k) => r?.tables[k.k]?.length).map((k) => k.name);
      c.push(have.length ? { level: 'ok', title: `${ymDash(ym)} 결과 ${have.length}개 표`, detail: `${have.join(', ')} · 출처 ${r?.source} · ${r?.at}` }
        : { level: 'warn', title: `${ymDash(ym)} 결과 없음`, detail: '「자료 넣기」 탭에서 결과 엑셀을 올리거나 종합정보 표를 붙여넣으세요.' });
    }
    const adjA = (ra?.tables.adj ?? []).reduce((t, r) => t + r.금액, 0);
    if (ra?.tables.adj?.length && Math.abs(adjA) > 1) c.push({ level: 'warn', title: '기준월 부서간조정 합계가 0이 아님', detail: `${Math.round(adjA).toLocaleString()}원` });
    const l0 = (ra?.tables.lab0 ?? []).reduce((t, r) => t + r.금액, 0), l1 = (ra?.tables.lab1 ?? []).reduce((t, r) => t + r.금액, 0);
    if (ra?.tables.lab0?.length && ra?.tables.lab1?.length) c.push(Math.abs(l0 - l1) < 2 ? { level: 'ok', title: '기준월 노무비 배분전 = 배분후', detail: `${Math.round(l1).toLocaleString()}원` } : { level: 'warn', title: '기준월 노무비 배분전 ≠ 배분후', detail: `${Math.round(l0).toLocaleString()} / ${Math.round(l1).toLocaleString()}` });
    return c;
  }, [a, b, ra, rb]);

  return (
    <Screen id="CA-C01" title="월별 결과 비교" menu="C01" checks={checks} tabs={TABS} tab={tab} onTab={setTab}
      conds={<>
        {tab === 'trend' ? <Cond label="팀"><select value={team} onChange={(e) => setTeam(e.target.value)}><option value="">전체(팀별 지표)</option>{teams.map((t) => <option key={t}>{t}</option>)}</select></Cond>
          : <Cond label="비교월"><select value={b} onChange={(e) => setB(e.target.value)}>{MONTHS.map((m) => <option key={m} value={m}>{ymDash(m)}</option>)}</select></Cond>}
        {tab !== 'trend' && <Cond label="구분"><select value={kindF} onChange={(e) => setKindF(e.target.value)}><option value="">전체</option>{KINDS.map((k) => <option key={k.k}>{k.name}</option>)}</select></Cond>}
        <span className="hint">{tab === 'trend' ? `${L3[0]} · ${L3[1]} · ${L3[2]}(기준월) — 팀을 고르거나 표에서 팀 줄을 누르면 원인 설명` : `기준월 = 맨 위 기준월(${la})`}</span>
      </>}
      actions={[
        { label: '결과 엑셀\n올리기', onClick: () => file.current?.click(), added: true, title: 'MM월_공동물류원가배분결과.xlsx 양식' },
        { label: '앱 계산\n가져오기', onClick: fromThisApp, added: true, title: `이 앱의 ${la} 손익생성 표로 ${la} 결과 만들기` },
        { label: '결과 보고서\n만들기', onClick: makeReport, added: true, title: `${la} 결과로 전 달 보고서 양식(보고서\\틀)을 채운 엑셀 만들기 — 로컬 패키지 전용` },
      ]}
      onQuery={() => void load()}
      onExcel={() => (tab === 'trend' ? exportRows(trendCols, view, `${a}_팀분석3개월${team ? '_' + team : ''}.xlsx`) : exportRows(cols, view, `${a}_${b}_월별결과비교_${TABS.find((t) => t.key === tab)?.title}.xlsx`))}
      help={<div>
        <h4>무엇을 하나</h4><p>두 달의 종합정보 반영 금액(배송비·간선비·부서간조정·노무비 배분전·배분후)을 부서·세부항목별, 화주별로 나란히 놓고 차이를 본다.</p>
        <h4>달마다 결과 넣기</h4>
        <ul>
          <li><b>결과 엑셀 올리기</b>: 「261110_10월_공동물류원가배분결과.xlsx」 같은 보고 파일. 시트 1. 배송비 배분 / 2. 간선비 배분 / 3. 간선비 - 부서간 조정 / 1. 노무비 배분전 / 2. 노무비 배분후 를 읽는다. 달은 시트의 기준월로.</li>
          <li><b>종합정보 표 붙여넣기</b>(자료 넣기 탭): 종합정보 화면 표 왼쪽 위 모서리를 눌러 복사 → 여기 붙여넣기 → 어떤 표인지 고르고 저장. 머리글이 없어도 종합정보 열 순서로 읽는다. 붙여넣기가 안 되면 엑셀에 먼저 붙여 저장한 뒤 [엑셀 파일로 넣기].</li>
          <li><b>앱 계산 가져오기</b>: 이 앱이 그 달 만든 손익생성 표.</li>
        </ul>
        <h4>결과 보고서 만들기</h4><p>로컬 패키지의 보고서\틀 폴더에 넣은 전 달 보고서(예: 261110_10월_공동물류원가배분결과.xlsx)를 틀로, 기준월 결과로 데이터 시트·피벗 요약을 바꾼 새 보고서를 보고서 폴더에 만들고 내려받는다. 「1. 화성데포노무비(x)」 시트는 별도 파일에서 복사하는 것이라 바꾸지 않는다.</p>
        <h4>팀 분석(3개월)</h4>
        <p>기준월·전월·전전월 결과가 모두 들어 있으면(없는 달은 0으로 보임) 팀별로 배송비·간선비·운송비 합계·운송비 비중·부서간 조정·노무비 배분전/배분후/조정을 나란히 본다. 팀을 고르면 위쪽에 원인 설명이 나온다.</p>
        <ul>
          <li>운송비 = 배송비 + 간선비. 비중 = 팀 운송비 ÷ 전체 운송비. 금액이 줄어도 전체가 더 줄면 비중은 오른다.</li>
          <li>배송비·간선비 중 크게 움직인 쪽 → 그 안의 세부항목 → 간선비가 부서간 조정에서 온 몫이면 같은 때 조정이 반대로 움직인 팀(내준 팀)을 같이 보여 준다.</li>
          <li>화주: 차이 큰 화주(구분·변동 큰 세부항목), 새로 생긴/없어진 화주.</li>
          <li>노무비: 배분 후 − 배분 전 = 조정. 조정을 가장 많이 받는/내주는 팀이면 표시.</li>
        </ul>
        <h4>보는 법</h4><p>노란 줄 = 구분별 합계. 차이 = 기준월 − 비교월. 증감(%) = 차이 ÷ 비교월.</p>
      </div>}
    >
      {tab === 'trend' ? (
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
          {team && <div className="ai-now" style={{ whiteSpace: 'pre-wrap', maxHeight: '40%', flexShrink: 0, overflow: 'auto', margin: 0, padding: '8px 12px', borderBottom: '1px solid var(--line2)', lineHeight: 1.6, fontSize: 13 }}>
            {story.length ? story.join('\n') : `${team}: 비교할 결과가 없습니다.`}</div>}
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <Grid cols={trendCols} rows={trendRows} onView={setView} onPick={(r) => { if (!team && r.대상) setTeam(String(r.대상)); }}
              empty={r3.every((x) => !x) ? `${L3.join(', ')} 결과가 없습니다. 「자료 넣기」 탭이나 [결과 엑셀 올리기]로 넣으세요.` : undefined} />
          </div>
        </div>
      ) : tab !== 'src' ? (
        <Grid cols={cols} rows={rows} onView={setView} empty={!ra && !rb ? '두 달 모두 결과가 없습니다. 「자료 넣기」 탭에서 넣으세요.' : undefined} />
      ) : (
        <div className="ai-settings">
          <div className="ai-row"><span className="ai-label">월</span>
            <select value={pasteMonth} onChange={(e) => setPasteMonth(e.target.value)}>{MONTHS.map((m) => <option key={m} value={m}>{ymDash(m)}</option>)}</select></div>
          <div className="ai-row"><span className="ai-label">어떤 표</span>
            <select value={pasteKind} onChange={(e) => setPasteKind(e.target.value as Kind)}>{KINDS.map((k) => <option key={k.k} value={k.k}>{k.name} — 종합정보 {k.cs}</option>)}</select></div>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={14}
            onPaste={(e) => { const h = e.clipboardData.getData('text/html'); const t = e.clipboardData.getData('text/plain'); if (!t.trim() && h) { e.preventDefault(); setText(htmlTableToTsv(h)); } }} spellCheck={false} placeholder="종합정보 화면 표를 복사해서 여기에 붙여넣기 (Ctrl+V)" style={{ width: '100%', fontFamily: 'monospace', fontSize: 12 }} />
          <div className="ai-actions">
            <button type="button" className="primary" onClick={paste} disabled={!text.trim()}>붙여넣은 표 저장</button>
            <button type="button" onClick={() => kindFile.current?.click()}>엑셀 파일로 넣기</button>
            <span className="hint">{text ? `${text.split('\n').filter((l) => l.trim()).length.toLocaleString()}줄` : ''}</span>
          </div>
          <div className="ai-now">저장된 결과 — {[a, b].map((ym) => `${ymDash(ym)}: ${KINDS.filter((k) => (ym === a ? ra : rb)?.tables[k.k]?.length).map((k) => `${k.name} ${(ym === a ? ra : rb)?.tables[k.k]?.length}행`).join(', ') || '없음'}`).join(' / ')}</div>
        </div>
      )}
      <input ref={kindFile} type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadKind(f); }} />
      <input ref={file} type="file" accept=".xlsx,.xls" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
    </Screen>
  );
}
