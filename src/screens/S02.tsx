'use client';
import { useEffect, useMemo, useState } from 'react';
import Screen, { type Check } from '../ui/Screen';
import { useApp } from '../lib/store';
import { ymDash } from '../lib/util';

/**
 * CS 자동 실행 (CA-S02, 2026-12-10 추가)
 *  - 로컬 패키지(원가배분_로컬, 파이썬 서버)로 띄웠을 때만 쓸 수 있다.
 *  - [점검] / [실행]을 누르면 이 PC에 새 명령 창이 열려 tools/cs_auto 스크립트가 종합정보(CS) 화면을 차례로 누른다.
 *    실행 중 버튼마다 그 창에서 y 를 넣어야 누른다. 다른 PC(10.31.1.31:3100 으로 들어온 사람)에서는 막힌다.
 */
const api = (p: string) => `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/tools/${p}`;
type Info = { ok: boolean; local: boolean; root: string; uploadDefault: string; logs: string[] };

export default function S02() {
  const app = useApp();
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState('');
  const [file, setFile] = useState('');
  const [steps, setSteps] = useState({ upload: true, delivery: true, trunk: true });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const month = ymDash(app.month);

  const load = () => fetch(`${api('cs-auto')}?month=${month}`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j: Info) => { setInfo(j); setFile((f) => f || j.uploadDefault); setErr(''); })
    .catch(() => { setInfo(null); setErr('로컬 패키지(원가배분_로컬 › 원가배분 시작.bat)로 띄웠을 때만 쓸 수 있습니다.'); });
  useEffect(() => { void load(); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (mode: 'check' | 'run') => {
    setMsg(null);
    const st = Object.entries(steps).filter(([, v]) => v).map(([k]) => k);
    if (!st.length) { setMsg({ ok: false, text: '단계를 하나 이상 고르세요.' }); return; }
    if (mode === 'run' && !window.confirm(`종합정보(CS) 운영 데이터가 바뀝니다.\n기준월 ${month}, 단계: ${st.join(', ')}\n새 명령 창에서 버튼마다 y 를 넣어야 누릅니다. 시작할까요?`)) return;
    const r = await fetch(api('cs-auto'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode, month, upload: file, steps: st }) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; message?: string };
    setMsg({ ok: !!j.ok, text: j.message ?? `실패 ${r.status}` });
    if (j.ok) app.say(`CS 자동 ${mode === 'check' ? '점검' : '실행'} 창을 열었습니다 (${month})`);
    setTimeout(() => void load(), 1500);
  };

  const checks = useMemo<Check[]>(() => {
    if (!info) return [{ level: 'warn', title: 'CS 자동 실행을 쓸 수 없음', detail: err }];
    const c: Check[] = [{ level: 'ok', title: '로컬 패키지 서버', detail: info.root }];
    if (!info.local) c.push({ level: 'block', title: '이 PC에서만 실행 가능', detail: '서버 PC(localhost)에서 열었을 때만 [점검]·[실행]이 됩니다.' });
    c.push({ level: 'info', title: '순서', detail: '간선비 업로드 → 배송비 생성 → 배송비 손익반영 → 화주별 생성 → 부서별 생성 → 간선비 손익반영' });
    return c;
  }, [info, err]);

  return (
    <Screen id="CA-S02" title="CS 자동 실행" menu="S02" checks={checks}
      conds={<span className="hint">종합정보(CS) 간선비·배송비 마감 버튼을 차례로 누르는 스크립트(tools/cs_auto)를 이 PC에서 실행합니다. 종합정보에 로그인해 두세요.</span>}
      help={<div>
        <h4>무엇을 하나</h4>
        <ol><li>간선비 배분 조회 › 간선비업로드 탭 [Excel Upload]</li><li>배송비 배분 조회 [배송비 생성] → [손익반영]</li><li>간선비 배분 조회 [화주별 생성] → [부서별 생성] → [손익반영]</li></ol>
        <h4>점검과 실행</h4><p>[점검]은 화면을 열고 버튼을 찾기만 하고 아무것도 누르지 않는다. [실행]은 새 명령 창에서 버튼마다 y 를 넣어야 누른다.</p>
        <h4>업로드 파일</h4><p>간선비 배분 조회 › 간선비업로드 탭 [업로드 파일 내려받기]로 받은 파일(샘플 양식 9열). 기본 경로는 이 패키지의 업로드 폴더.</p>
        <h4>기록</h4><p>tools\cs_auto\logs 에 단계별 화면 그림과 기록이 남는다.</p>
      </div>}
    >
      <div className="ai-settings">
        <div className="ai-row"><span className="ai-label">기준월</span><b>{month}</b><span className="hint">맨 위 기준월을 따라감</span></div>
        <label className="ai-row">
          <span className="ai-label">업로드 파일</span>
          <input className="ai-key" value={file} onChange={(e) => setFile(e.target.value)} spellCheck={false} style={{ minWidth: 420 }} />
        </label>
        <div className="ai-row">
          <span className="ai-label">단계</span>
          {([['upload', '간선비 업로드'], ['delivery', '배송비 생성·손익반영'], ['trunk', '간선비 화주별·부서별·손익반영']] as const).map(([k, t]) => (
            <label key={k} style={{ marginRight: 14 }}><input type="checkbox" checked={steps[k]} onChange={(e) => setSteps((s) => ({ ...s, [k]: e.target.checked }))} /> {t}</label>
          ))}
        </div>
        <div className="ai-actions">
          <button type="button" onClick={() => void run('check')} disabled={!info?.local}>점검(누르지 않음)</button>
          <button type="button" className="primary" onClick={() => void run('run')} disabled={!info?.local}>실행</button>
        </div>
        {msg && <div className={`ai-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</div>}
        {info && info.logs.length > 0 && (
          <div className="ai-now">최근 기록: {info.logs.slice(0, 5).join(' · ')}</div>
        )}
      </div>
    </Screen>
  );
}
