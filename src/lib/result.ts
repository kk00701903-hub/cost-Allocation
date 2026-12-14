/**
 * 월별 원가배분 결과(종합정보 반영 금액) — 두 달 비교용 (2026-12-10 추가)
 * 출처 세 가지:
 *   1) 결과 보고 엑셀(「YYMMDD_MM월_공동물류원가배분결과.xlsx」 양식: 1. 배송비 배분 / 2. 간선비 배분 / 3. 간선비 - 부서간 조정 / 1. 노무비 배분전 / 2. 노무비 배분후 시트)
 *   2) 종합정보 화면 표를 복사해 붙여넣기(탭 구분 글)
 *   3) 이 앱이 계산한 그 달 손익생성 표(M09.pnl, M10.pnl, M10.deptadj, M11.input, M11.pnl)
 * 저장: `R.result@YYYYMM` = { source, at, tables: { dlv, trk, adj, lab0, lab1 } } — 행은 부서명·세부항목·화주명·금액만 남긴다.
 */
import * as XLSX from 'xlsx';
import type { Row } from './types';
import { n, s } from './util';

export type Kind = 'dlv' | 'trk' | 'adj' | 'lab0' | 'lab1';
export const KINDS: { k: Kind; name: string; sheet: RegExp; cs: string }[] = [
  { k: 'dlv', name: '배송비', sheet: /배송비\s*배분/, cs: '배송비 배분 조회 › 손익생성' },
  { k: 'trk', name: '간선비', sheet: /^\s*2\.\s*간선비\s*배분/, cs: '간선비 배분 조회 › 손익생성' },
  { k: 'adj', name: '간선비 부서간조정', sheet: /부서간\s*조정/, cs: '간선비 배분 조회 › 부서간조정' },
  { k: 'lab0', name: '노무비(배분전)', sheet: /노무비\s*배분전/, cs: '노무비 배분 조회 › 작업비 입력' },
  { k: 'lab1', name: '노무비(배분후)', sheet: /노무비\s*배분후/, cs: '노무비 배분 조회 › 손익생성' },
];
export const kindName = (k: Kind) => KINDS.find((x) => x.k === k)!.name;

export interface ResRow { 부서명: string; 세부항목: string; 화주명: string; 금액: number }
export interface RawTable { head: string[]; rows: (string | number | null)[][] }
export interface MonthResult { source: string; at: string; tables: Partial<Record<Kind, ResRow[]>>; raw?: Partial<Record<Kind, RawTable>> }
export const resultKey = (ym: string) => `R.result@${ym}`;

/** 종합정보 화면 열 순서(머리글 없이 붙여넣었을 때) */
const CS_ORDER: Record<Kind, string[]> = {
  dlv: ['기준월', '부서', '화주', '부문', '사업영역', '중구분', '소계정', '배분여부', '금액', '화주명', '세부항목', '부서명', '이력'],
  trk: ['기준월', '부서', '화주', '부문', '사업영역', '중구분', '소계정', '배분여부', '금액', '화주명', '세부항목', '부서명', '생성이력'],
  adj: ['기준월', '부서', '화주', '부문', '사업영역', '중구분', '소계정', '배분여부', '금액', '화주명', '세부항목', '부서명', '생성이력'],
  lab0: ['년월', '센터코드', '센터명', '관리부서', '원가구분', '세부항목', '총계', '이력'],
  lab1: ['기준월', '부서', '부문명', '사업영역', '화주', '중구분', '소계정', '배분여부', '금액', '화주명', '세부항목', '부서명', '이력'],
};

/** 2차원 표(첫 몇 줄 안에 머리글) → 요약 행 + 원본(머리글·행, 보고서 다시 만들 때 씀). 머리글이 없으면 종합정보 화면 열 순서로 본다. */
export function toTable(kind: Kind, aoa: unknown[][]): { rows: ResRow[]; raw: RawTable } {
  let h = -1;
  for (let i = 0; i < Math.min(aoa.length, 8); i++) {
    const r = (aoa[i] ?? []).map((x) => s(x).trim());
    if (r.includes('세부항목') && (r.includes('금액') || r.includes('총계'))) { h = i; break; }
  }
  const head = h >= 0 ? (aoa[h] ?? []).map((x) => s(x).trim()) : CS_ORDER[kind];
  const ix = (...ks: string[]) => { for (const k of ks) { const i = head.indexOf(k); if (i >= 0) return i; } return -1; };
  const iAmt = ix('금액', '총계'), iItem = ix('세부항목'), iDept = ix('부서명', '관리부서'), iShip = ix('화주명', '센터명');
  const out: ResRow[] = []; const raw: RawTable['rows'] = [];
  const cell = (v: unknown) => (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}` : typeof v === 'number' ? v : v == null ? null : s(v));
  for (const r of aoa.slice(h + 1)) {
    if (!r || iAmt < 0 || iItem < 0) continue;
    const item = s(r[iItem]).trim(), amt = n(r[iAmt]);
    if (!item || /합계|총계|^\[/.test(s(r[0]))) continue;
    out.push({ 부서명: s(r[iDept]).trim(), 세부항목: item, 화주명: s(r[iShip]).trim(), 금액: amt });
    raw.push(head.map((_, i) => cell(r[i])));
  }
  return { rows: out, raw: { head, rows: raw } };
}
export const toRows = (kind: Kind, aoa: unknown[][]) => toTable(kind, aoa).rows;

/** 결과 보고 엑셀 → 표 다섯 개 */
export async function readResultBook(file: File): Promise<{ month: string; tables: Partial<Record<Kind, ResRow[]>>; raw: Partial<Record<Kind, RawTable>> }> {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const tables: Partial<Record<Kind, ResRow[]>> = {}; const raw: Partial<Record<Kind, RawTable>> = {};
  let month = '';
  for (const sn of wb.SheetNames) {
    const kd = KINDS.find((x) => x.sheet.test(sn));
    if (!kd || tables[kd.k]) continue;
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sn], { header: 1, raw: true, defval: null });
    const t = toTable(kd.k, aoa); tables[kd.k] = t.rows; raw[kd.k] = t.raw;
    if (!month) {
      for (const r of aoa.slice(0, 6)) for (const v of r ?? []) {
        if (v instanceof Date) { month = `${v.getFullYear()}${String(v.getMonth() + 1).padStart(2, '0')}`; break; }
        const m = s(v).match(/^(20\d{2})-(\d{2})-01/); if (m) { month = m[1] + m[2]; break; }
      }
    }
  }
  return { month, tables, raw };
}

/** 붙여넣은 글(탭 구분) → 행 + 원본 */
export const parsePaste = (kind: Kind, text: string) => toTable(kind, text.replace(/\r/g, '').split('\n').filter((l) => l.trim()).map((l) => l.split('\t')));

/** 엑셀 파일 하나(첫 시트에 머리글 있는 표 — 종합정보 표를 엑셀에 붙여 저장한 것) → 행 + 원본 */
export async function readKindFile(kind: Kind, file: File) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
  return toTable(kind, aoa);
}

/** 붙여넣기 HTML(표) → 탭 구분 글. 종합정보처럼 글 대신 표(HTML)로만 복사되는 프로그램용 */
export function htmlTableToTsv(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('tr')].map((tr) => [...tr.querySelectorAll('th,td')].map((td) => (td.textContent ?? '').trim()).join('\t')).join('\n');
}

/** 이 앱의 그 달 표 → 결과 */
export function fromApp(get: (name: string) => Row[]): Partial<Record<Kind, ResRow[]>> {
  const m = (rows: Row[], amt = '금액', dept = '부서명', ship = '화주명'): ResRow[] =>
    rows.map((r) => ({ 부서명: s(r[dept]), 세부항목: s(r.세부항목), 화주명: s(r[ship]), 금액: n(r[amt]) }));
  const t: Partial<Record<Kind, ResRow[]>> = {};
  const put = (k: Kind, rows: ResRow[]) => { if (rows.length) t[k] = rows; };
  put('dlv', m(get('M09.pnl')));
  put('trk', m(get('M10.pnl')));
  put('adj', m(get('M10.deptadj')));
  put('lab0', m(get('M11.input'), '총계', '관리부서', '센터명'));
  put('lab1', m(get('M11.pnl')));
  return t;
}

export interface CmpRow { 구분: string; 부서명: string; 세부항목: string; A: number; B: number; 차이: number; '증감(%)': number | null; _k: Kind; _total?: boolean }

/** 두 달 비교: 구분 × 부서 × 세부항목 (구분별 합계 행 포함). A = 기준월, B = 비교월 */
export function compareByDept(a: MonthResult | undefined, b: MonthResult | undefined): CmpRow[] {
  const out: CmpRow[] = [];
  for (const { k, name } of KINDS) {
    const ra = a?.tables[k] ?? [], rb = b?.tables[k] ?? [];
    if (!ra.length && !rb.length) continue;
    const m = new Map<string, [number, number]>();
    for (const r of ra) { const key = `${r.부서명}|${r.세부항목}`; const v = m.get(key) ?? [0, 0]; v[0] += r.금액; m.set(key, v); }
    for (const r of rb) { const key = `${r.부서명}|${r.세부항목}`; const v = m.get(key) ?? [0, 0]; v[1] += r.금액; m.set(key, v); }
    const rows = [...m].sort(([x], [y]) => x.localeCompare(y, 'ko')).map(([key, [x, y]]) => {
      const [dept, item] = key.split('|');
      return { 구분: name, 부서명: dept, 세부항목: item, A: Math.round(x), B: Math.round(y), 차이: Math.round(x - y), '증감(%)': y ? ((x - y) / Math.abs(y)) * 100 : null, _k: k } as CmpRow;
    });
    const ta = rows.reduce((t, r) => t + r.A, 0), tb = rows.reduce((t, r) => t + r.B, 0);
    out.push({ 구분: name, 부서명: '합계', 세부항목: '', A: ta, B: tb, 차이: ta - tb, '증감(%)': tb ? ((ta - tb) / Math.abs(tb)) * 100 : null, _k: k, _total: true }, ...rows);
  }
  return out;
}

/** 화주별 비교(배송비·간선비·노무비 배분후), 차이 큰 순 */
export function compareByShipper(a: MonthResult | undefined, b: MonthResult | undefined): CmpRow[] {
  const out: CmpRow[] = [];
  for (const k of ['dlv', 'trk', 'lab1'] as Kind[]) {
    const m = new Map<string, [number, number]>();
    for (const r of a?.tables[k] ?? []) { const v = m.get(r.화주명) ?? [0, 0]; v[0] += r.금액; m.set(r.화주명, v); }
    for (const r of b?.tables[k] ?? []) { const v = m.get(r.화주명) ?? [0, 0]; v[1] += r.금액; m.set(r.화주명, v); }
    for (const [ship, [x, y]] of m) out.push({ 구분: kindName(k), 부서명: ship, 세부항목: '', A: Math.round(x), B: Math.round(y), 차이: Math.round(x - y), '증감(%)': y ? ((x - y) / Math.abs(y)) * 100 : null, _k: k });
  }
  return out.sort((x, y) => Math.abs(y.차이) - Math.abs(x.차이));
}
