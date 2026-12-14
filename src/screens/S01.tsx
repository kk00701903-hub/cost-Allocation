'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Screen, { type Check } from '../ui/Screen';
import { useApp } from '../lib/store';
import { DEFAULT_MODEL, MODEL_HINTS, PROVIDER_NAME, loadBrowserAi, maskKey, saveBrowserAi, testConnection, type AiProvider } from '../lib/ai';

/**
 * AI 도우미 설정 (CA-S01, 2026-11-24 추가)
 *  - 어느 AI(ChatGPT / Claude), 모델, API 키를 넣는다.
 *  - 로컬 서버로 띄웠을 때: 서버 PC 저장 폴더 secret/ai.json 에 저장. 화면에는 가린 키만 다시 보인다.
 *  - 정적 배포(서버 없음)일 때: 이 브라우저에만 저장되고, 브라우저가 AI 서비스로 바로 요청한다.
 */
const isStatic = () => (process.env.NEXT_PUBLIC_STORAGE || 'server') !== 'server';
const api = () => `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/api/ai-settings`;
type Status = { provider: AiProvider; model: string; hasKey: boolean; keyMasked: string; source: 'settings' | 'env' | 'none' | 'browser' };

export default function S01() {
  const app = useApp();
  const local = isStatic();
  const [st, setSt] = useState<Status | null>(null);
  const [provider, setProvider] = useState<AiProvider>('openai');
  const [model, setModel] = useState(DEFAULT_MODEL.openai);
  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    let s: Status;
    if (local) {
      const c = loadBrowserAi();
      s = c ? { provider: c.provider, model: c.model, hasKey: !!c.apiKey, keyMasked: maskKey(c.apiKey), source: 'browser' } : { provider: 'openai', model: DEFAULT_MODEL.openai, hasKey: false, keyMasked: '', source: 'none' };
    } else {
      const r = await fetch(api(), { cache: 'no-store' });
      s = (await r.json()) as Status;
    }
    setSt(s); setProvider(s.provider); setModel(s.model); setKey('');
  }, [local]);
  useEffect(() => { load().catch((e) => setMsg({ ok: false, text: `설정을 읽지 못했습니다: ${(e as Error).message}` })); }, [load]);

  const changeProvider = (p: AiProvider) => {
    setProvider(p);
    if (!MODEL_HINTS[p].includes(model)) setModel(DEFAULT_MODEL[p]);
  };
  const sameProviderKey = st?.hasKey && st.provider === provider;

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      if (!key.trim() && !sameProviderKey) { setMsg({ ok: false, text: 'API 키를 넣으세요.' }); return; }
      if (local) {
        const old = loadBrowserAi();
        saveBrowserAi({ provider, model: model.trim() || DEFAULT_MODEL[provider], apiKey: key.trim() || old?.apiKey || '' });
      } else {
        const r = await fetch(api(), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, model, apiKey: key }) });
        if (!r.ok) { setMsg({ ok: false, text: (await r.json()).error ?? `저장 실패 ${r.status}` }); return; }
      }
      app.say(`AI 도우미 설정 저장: ${PROVIDER_NAME[provider]} · ${model}`);
      setMsg({ ok: true, text: '저장했습니다. AI 도우미에서 바로 쓰입니다.' });
      await load();
    } finally { setBusy(false); }
  };

  const test = async () => {
    setBusy(true); setMsg(null);
    try {
      if (local) {
        const old = loadBrowserAi();
        const r = await testConnection({ provider, model: model.trim() || DEFAULT_MODEL[provider], apiKey: key.trim() || (old?.provider === provider ? old.apiKey : '') }, { browser: true });
        setMsg({ ok: r.ok, text: r.message });
      } else {
        const r = await fetch(api(), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provider, model, apiKey: key }) });
        const j = (await r.json()) as { ok: boolean; message: string };
        setMsg({ ok: j.ok, text: j.message });
      }
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };

  const clear = async () => {
    if (!window.confirm('저장된 API 키를 지울까요? (.env.local 에 넣은 키는 그대로 남습니다)')) return;
    if (local) saveBrowserAi(null); else await fetch(api(), { method: 'DELETE' });
    app.say('AI 도우미 API 키를 지웠습니다.');
    setMsg({ ok: true, text: '지웠습니다.' });
    await load();
  };

  const checks = useMemo<Check[]>(() => {
    if (!st) return [];
    const c: Check[] = [];
    if (st.hasKey) c.push({ level: 'ok', title: `사용 중: ${PROVIDER_NAME[st.provider]} · ${st.model}`, detail: `키 ${st.keyMasked} · ${st.source === 'env' ? '.env.local 값' : st.source === 'browser' ? '이 브라우저에 저장' : '설정 화면에서 저장(서버)'}` });
    else c.push({ level: 'warn', title: 'API 키 없음', detail: local ? 'AI 도우미가 화면 규칙 기반 안내(로컬 안내)로만 답합니다.' : 'AI 도우미가 답하지 못합니다. 키를 넣고 저장하세요.' });
    if (local) c.push({ level: 'info', title: '정적 배포 모드', detail: '키는 이 브라우저에만 저장되고, 브라우저가 AI 서비스에 바로 요청합니다. 공용 PC에서는 쓰고 나서 [키 지우기]를 누르세요.' });
    return c;
  }, [st, local]);

  return (
    <Screen id="CA-S01" title="AI 도우미 설정" menu="S01" checks={checks}
      conds={<span className="hint">AI 도우미가 쓸 AI 서비스와 API 키를 정합니다. 저장한 키는 다시 화면에 보이지 않고 앞·뒤 몇 글자만 보입니다.</span>}
      help={<div>
        <h4>무엇을 하나</h4><p>오른쪽 AI 도우미가 답할 때 쓸 AI(ChatGPT 또는 Claude)와 API 키·모델을 정한다.</p>
        <h4>ChatGPT 키 받기</h4><p>platform.openai.com › API keys 에서 만든 키(sk-로 시작)를 넣는다. ChatGPT 유료 구독과 API 요금은 따로이며, API 사용량만큼 OpenAI에 요금이 나간다.</p>
        <h4>어디에 저장되나</h4>
        <ul>
          <li>로컬 서버(start-local.bat)로 띄웠을 때: 서버 PC 저장 폴더의 secret/ai.json. 같은 서버를 쓰는 모든 사람이 이 설정을 함께 쓴다.</li>
          <li>정적 배포(cost.core4i.com 등)일 때: 이 브라우저에만 저장된다.</li>
        </ul>
        <h4>보내는 내용</h4><p>질문, 원가배분 산식 설명, 지금 화면의 검증 결과·합계·건수만 보낸다. 원천 행 데이터는 보내지 않는다.</p>
        <h4>순서</h4><ol><li>사용할 AI 고르기</li><li>API 키 붙여넣기</li><li>[연결 테스트]</li><li>[저장]</li></ol>
      </div>}
    >
      <div className="ai-settings">
        <div className="ai-row">
          <span className="ai-label">사용할 AI</span>
          <div className="ai-seg" role="radiogroup" aria-label="사용할 AI">
            {(['openai', 'claude'] as AiProvider[]).map((p) => (
              <button type="button" key={p} role="radio" aria-checked={provider === p} className={provider === p ? 'on' : ''} onClick={() => changeProvider(p)}>{PROVIDER_NAME[p]}</button>
            ))}
          </div>
        </div>
        <label className="ai-row">
          <span className="ai-label">API 키</span>
          <span className="ai-key">
            <input type={show ? 'text' : 'password'} value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false}
              placeholder={sameProviderKey ? `저장된 키 ${st?.keyMasked} — 바꿀 때만 입력` : provider === 'openai' ? 'sk-...' : 'sk-ant-...'} />
            <button type="button" onClick={() => setShow((v) => !v)}>{show ? '가리기' : '보기'}</button>
          </span>
        </label>
        <label className="ai-row">
          <span className="ai-label">모델</span>
          <input list="ai-models" value={model} onChange={(e) => setModel(e.target.value)} spellCheck={false} />
          <datalist id="ai-models">{MODEL_HINTS[provider].map((m) => <option key={m} value={m} />)}</datalist>
          <span className="hint">목록에 없는 모델 이름도 그대로 넣을 수 있음</span>
        </label>
        <div className="ai-actions">
          <button type="button" className="primary" onClick={() => void save()} disabled={busy}>저장</button>
          <button type="button" onClick={() => void test()} disabled={busy}>연결 테스트</button>
          <button type="button" onClick={() => void clear()} disabled={busy || !st?.hasKey || st.source === 'env'}>키 지우기</button>
        </div>
        {msg && <div className={`ai-msg ${msg.ok ? 'ok' : 'bad'}`} role="status">{msg.text}</div>}
        {st && (
          <div className="ai-now">
            지금 AI 도우미: {st.hasKey ? <b>{PROVIDER_NAME[st.provider]} · {st.model}</b> : <b>키 없음</b>}
            {st.hasKey && <> · 키 {st.keyMasked}</>}
            {st.source === 'env' && <> · .env.local 값 사용 중 (여기서 저장하면 저장한 값이 먼저 쓰임)</>}
          </div>
        )}
      </div>
    </Screen>
  );
}
