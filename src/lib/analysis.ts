/**
 * 팀 3개월 분석(전전월·전월·기준월) — 2026-12-11 추가
 * 「김해운영1팀이 10월보다 많다」 확인에서 쓴 순서를 그대로 프로그램으로 옮긴 것:
 *   1) 팀별 지표: 배송비·간선비·운송비(배송+간선)·운송비 비중·부서간 조정·노무비 배분전/배분후/조정(후−전)
 *   2) 늘어난(줄어든) 원인: 배송비/간선비 중 어느 쪽 → 그 안의 세부항목 → 부서간 조정에서 온 몫이면 어느 팀이 내준 것인지
 *   3) 화주: 차이 큰 화주(구분·세부항목까지), 새로 생긴/없어진 화주
 * 입력은 「월별 결과 비교」에 넣은 R.result@YYYYMM (MonthResult). 순수 함수 — 화면과 무관.
 */
import type { Kind, MonthResult, ResRow } from './result';

export type Trio = [number, number, number]; // [전전월, 전월, 기준월]
export const METRICS = ['배송비', '간선비', '운송비 합계', '운송비 비중(%)', '부서간 조정', '노무비 배분전', '노무비 배분후', '노무비 조정(후−전)'] as const;
export type Metric = (typeof METRICS)[number];

const rowsOf = (r: MonthResult | undefined, k: Kind): ResRow[] => r?.tables[k] ?? [];
const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
const byDept = (rows: ResRow[]) => { const m = new Map<string, number>(); for (const r of rows) if (r.부서명) add(m, r.부서명, r.금액); return m; };
const tot = (rows: ResRow[]) => rows.reduce((t, r) => t + r.금액, 0);
const won = (x: number) => `${Math.round(x).toLocaleString()}`;
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.round(Math.abs(x)).toLocaleString()}`;
const pct = (x: number, base: number) => (base ? ` (${x >= 0 ? '+' : '−'}${Math.abs((x / Math.abs(base)) * 100).toFixed(1)}%)` : '');

/** 세 달 모두에 나오는 팀 목록(운송비·노무비 기준, 금액 큰 순) */
export function teamsOf(ms: (MonthResult | undefined)[]): string[] {
  const m = new Map<string, number>();
  for (const r of ms) for (const k of ['dlv', 'trk', 'adj', 'lab0', 'lab1'] as Kind[]) for (const x of rowsOf(r, k)) if (x.부서명) add(m, x.부서명, Math.abs(x.금액));
  return [...m].filter(([, v]) => Math.round(v) !== 0).sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

/** 팀 × 지표 × 세 달 */
export function teamMetrics(ms: (MonthResult | undefined)[]): { 팀: string; 지표: Metric; v: Trio }[] {
  const per = ms.map((r) => {
    const dlv = byDept(rowsOf(r, 'dlv')), trk = byDept(rowsOf(r, 'trk')), adj = byDept(rowsOf(r, 'adj'));
    const l0 = byDept(rowsOf(r, 'lab0')), l1 = byDept(rowsOf(r, 'lab1'));
    const all = tot(rowsOf(r, 'dlv')) + tot(rowsOf(r, 'trk'));
    return { dlv, trk, adj, l0, l1, all, hasLab: !!(rowsOf(r, 'lab0').length && rowsOf(r, 'lab1').length) };
  });
  const out: { 팀: string; 지표: Metric; v: Trio }[] = [];
  for (const t of teamsOf(ms)) {
    const f = (fn: (p: (typeof per)[number]) => number) => per.map(fn) as Trio;
    const g = (m: Map<string, number>) => m.get(t) ?? 0;
    out.push(
      { 팀: t, 지표: '배송비', v: f((p) => g(p.dlv)) },
      { 팀: t, 지표: '간선비', v: f((p) => g(p.trk)) },
      { 팀: t, 지표: '운송비 합계', v: f((p) => g(p.dlv) + g(p.trk)) },
      { 팀: t, 지표: '운송비 비중(%)', v: f((p) => (p.all ? ((g(p.dlv) + g(p.trk)) / p.all) * 100 : 0)) },
      { 팀: t, 지표: '부서간 조정', v: f((p) => g(p.adj)) },
      { 팀: t, 지표: '노무비 배분전', v: f((p) => g(p.l0)) },
      { 팀: t, 지표: '노무비 배분후', v: f((p) => g(p.l1)) },
      { 팀: t, 지표: '노무비 조정(후−전)', v: f((p) => (p.hasLab ? g(p.l1) - g(p.l0) : 0)) },
    );
  }
  return out;
}

export interface DriverRow { 구분: string; 대상: string; 세부항목: string; v: Trio }
const KN: Record<string, string> = { dlv: '배송비', trk: '간선비', adj: '부서간 조정', lab0: '노무비 배분전', lab1: '노무비 배분후' };

/** 팀 하나의 세부항목별(배송비·간선비·부서간 조정·노무비 배분후) 세 달 */
export function teamItems(ms: (MonthResult | undefined)[], team: string): DriverRow[] {
  const out: DriverRow[] = [];
  for (const k of ['dlv', 'trk', 'adj', 'lab1'] as Kind[]) {
    const m = new Map<string, Trio>();
    ms.forEach((r, i) => { for (const x of rowsOf(r, k)) if (x.부서명 === team) { const v = m.get(x.세부항목) ?? [0, 0, 0]; v[i] += x.금액; m.set(x.세부항목, v); } });
    for (const [it, v] of m) out.push({ 구분: KN[k], 대상: team, 세부항목: it, v });
  }
  return out;
}

/** 팀 하나의 화주별(구분별) 세 달 — 세부항목은 차이(기준월−전전월, 없으면 전월)가 가장 큰 항목 */
export function teamShippers(ms: (MonthResult | undefined)[], team: string, kinds: Kind[] = ['dlv', 'trk', 'lab1']): DriverRow[] {
  const out: DriverRow[] = [];
  for (const k of kinds) {
    const m = new Map<string, { v: Trio; it: Map<string, Trio> }>();
    ms.forEach((r, i) => {
      for (const x of rowsOf(r, k)) {
        if (x.부서명 !== team) continue;
        const e = m.get(x.화주명) ?? { v: [0, 0, 0] as Trio, it: new Map<string, Trio>() };
        e.v[i] += x.금액; const iv = e.it.get(x.세부항목) ?? [0, 0, 0]; iv[i] += x.금액; e.it.set(x.세부항목, iv);
        m.set(x.화주명, e);
      }
    });
    for (const [sh, e] of m) {
      const top = [...e.it].sort((a, b) => Math.abs(b[1][2] - b[1][0]) + Math.abs(b[1][2] - b[1][1]) - Math.abs(a[1][2] - a[1][0]) - Math.abs(a[1][2] - a[1][1]))[0];
      out.push({ 구분: KN[k], 대상: sh, 세부항목: top?.[0] ?? '', v: e.v });
    }
  }
  return out;
}

const big = <T extends { v: Trio }>(rows: T[], j: 0 | 1, n: number, dir: 1 | -1) =>
  rows.filter((r) => dir * (r.v[2] - r.v[j]) > 0.5).sort((a, b) => dir * ((b.v[2] - b.v[j]) - (a.v[2] - a.v[j]))).slice(0, n);

/**
 * 팀 하나의 변동 원인 설명(문장 목록). labels = [전전월, 전월, 기준월] 표시 이름.
 * 비교 기준(j): 0 = 전전월 대비, 1 = 전월 대비. 앞 달 자료가 없으면 그 비교는 건너뜀.
 */
export function explainTeam(ms: (MonthResult | undefined)[], team: string, labels: [string, string, string]): string[] {
  const out: string[] = [];
  const met = teamMetrics(ms).filter((r) => r.팀 === team);
  const get = (k: Metric) => met.find((r) => r.지표 === k)?.v ?? ([0, 0, 0] as Trio);
  const [dl, tr, sumv, share, adj] = (['배송비', '간선비', '운송비 합계', '운송비 비중(%)', '부서간 조정'] as Metric[]).map(get);
  const has = (i: number, k: Kind) => rowsOf(ms[i], k).length > 0;
  const items = teamItems(ms, team), ships = teamShippers(ms, team, ['dlv', 'trk']);
  for (const j of [1, 0] as const) {
    if (!has(j, 'dlv') && !has(j, 'trk')) continue;
    if (!has(2, 'dlv') && !has(2, 'trk')) break;
    const lb = labels[j], d = sumv[2] - sumv[j];
    out.push(`【${lb} 대비 운송비】 ${won(sumv[j])} → ${won(sumv[2])} ${signed(d)}${pct(d, sumv[j])}, 비중 ${share[j].toFixed(1)}% → ${share[2].toFixed(1)}%`
      + (d < 0 && share[2] > share[j] + 0.05 ? ' — 금액은 줄었지만 전체가 더 많이 줄어 비중은 올라감' : ''));
    const dd = dl[2] - dl[j], dt = tr[2] - tr[j];
    out.push(`  · 배송비 ${signed(dd)}${pct(dd, dl[j])} / 간선비 ${signed(dt)}${pct(dt, tr[j])}`);
    // 가장 크게 움직인 쪽의 세부항목
    const kind = Math.abs(dt) >= Math.abs(dd) ? '간선비' : '배송비', dk = kind === '간선비' ? dt : dd;
    const it = items.filter((r) => r.구분 === kind).sort((a, b) => Math.abs(b.v[2] - b.v[j]) - Math.abs(a.v[2] - a.v[j]))[0];
    if (it && Math.abs(it.v[2] - it.v[j]) > 0.5) out.push(`  · ${kind}에서 가장 크게 바뀐 항목: ${it.세부항목} ${won(it.v[j])} → ${won(it.v[2])} (${signed(it.v[2] - it.v[j])})`);
    // 간선비 변동이 부서간 조정에서 온 몫이면 내준 팀
    const da = adj[2] - adj[j];
    if (kind === '간선비' && has(j, 'adj') && Math.abs(da) >= Math.abs(dk) * 0.3 && Math.abs(da) > 0.5) {
      const ai = items.filter((r) => r.구분 === '부서간 조정').sort((a, b) => Math.abs(b.v[2] - b.v[j]) - Math.abs(a.v[2] - a.v[j]))[0];
      const others = teamMetrics(ms).filter((r) => r.지표 === '부서간 조정' && r.팀 !== team).map((r) => ({ t: r.팀, d: r.v[2] - r.v[j], v: r.v }));
      const giver = others.filter((o) => Math.sign(o.d) === -Math.sign(da)).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
      out.push(`  · 부서간 조정으로 받은 금액 ${won(adj[j])} → ${won(adj[2])} (${signed(da)})`
        + (ai ? `, 주로 ${ai.세부항목} ${won(ai.v[j])} → ${won(ai.v[2])}` : '')
        + (giver ? ` — 같은 때 ${da > 0 ? '가장 많이 더 내준' : '대신 가장 많이 더 받은'} 팀: ${giver.t} ${won(giver.v[j])} → ${won(giver.v[2])} (${signed(giver.d)})` : ''));
    }
    // 화주
    const dir = d >= 0 ? 1 : -1;
    const main = big(ships, j, 3, dir as 1 | -1);
    if (main.length) out.push(`  · ${d >= 0 ? '늘어난' : '줄어든'} 화주: ` + main.map((r) => `${r.대상}(${r.구분} ${r.세부항목}) ${won(r.v[j])} → ${won(r.v[2])}`).join(', '));
    const opp = big(ships, j, 2, (-dir) as 1 | -1);
    if (opp.length) out.push(`  · 반대로 ${d >= 0 ? '줄어든' : '늘어난'} 화주: ` + opp.map((r) => `${r.대상}(${r.구분}) ${signed(r.v[2] - r.v[j])}`).join(', '));
    const nm = new Map<string, Trio>();
    for (const r of ships) { const v = nm.get(r.대상) ?? [0, 0, 0]; for (let i = 0; i < 3; i++) v[i] += r.v[i]; nm.set(r.대상, v); }
    const born = [...nm].filter(([, v]) => Math.abs(v[j]) < 0.5 && Math.abs(v[2]) > 0.5).sort((a, b) => b[1][2] - a[1][2]);
    const gone = [...nm].filter(([, v]) => Math.abs(v[j]) > 0.5 && Math.abs(v[2]) < 0.5).sort((a, b) => b[1][j] - a[1][j]);
    if (born.length) out.push(`  · 새로 생긴 화주 ${born.length}곳: ` + born.slice(0, 3).map(([s, v]) => `${s} ${won(v[2])}`).join(', '));
    if (gone.length) out.push(`  · 없어진 화주 ${gone.length}곳: ` + gone.slice(0, 3).map(([s, v]) => `${s} ${won(v[j])}`).join(', '));
  }
  // 노무비
  const l0 = get('노무비 배분전'), l1 = get('노무비 배분후'), la = get('노무비 조정(후−전)');
  if (has(2, 'lab1')) {
    const j: 0 | 1 | null = has(1, 'lab1') ? 1 : has(0, 'lab1') ? 0 : null;
    const allAdj = teamMetrics(ms).filter((r) => r.지표 === '노무비 조정(후−전)').sort((a, b) => b.v[2] - a.v[2]);
    const rank = allAdj.findIndex((r) => r.팀 === team);
    out.push(`【노무비】 배분전 ${won(l0[2])} → 배분후 ${won(l1[2])}, 조정 ${signed(la[2])}`
      + (j !== null ? ` (${labels[j]} 조정 ${signed(la[j])}, 배분후 ${signed(l1[2] - l1[j])})` : '')
      + (rank === 0 && la[2] > 0.5 ? ' — 이번 달 조정을 가장 많이 받는 팀' : rank === allAdj.length - 1 && la[2] < -0.5 ? ' — 이번 달 조정을 가장 많이 내주는 팀' : ''));
  }
  return out;
}
