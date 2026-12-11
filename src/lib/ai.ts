/**
 * AI 도우미가 부르는 AI 서비스(Claude / ChatGPT) 공통 코드. 서버(/api/chat)와 브라우저(정적 배포) 둘 다에서 쓴다.
 * - 설정(어느 AI·모델·API 키)은 「AI 도우미 설정」 화면에서 넣는다.
 *   로컬 서버 실행: 서버 PC 저장 폴더의 secret/ai.json (브라우저로 키를 돌려보내지 않음)
 *   정적 배포(Cloudflare Pages 등, 서버 없음): 이 브라우저의 localStorage (그 PC·그 브라우저에서만 쓰임)
 * - 2026-11-24 추가
 */
export type AiProvider = 'claude' | 'openai';
export interface AiConfig { provider: AiProvider; model: string; apiKey: string }
export interface AiMsg { role: 'user' | 'assistant'; content: string }

export const PROVIDER_NAME: Record<AiProvider, string> = { claude: 'Claude (Anthropic)', openai: 'ChatGPT (OpenAI)' };
export const DEFAULT_MODEL: Record<AiProvider, string> = { claude: 'claude-sonnet-5-5', openai: 'gpt-5-mini' };
/** 입력 칸 추천 목록일 뿐, 다른 모델 이름도 그대로 넣을 수 있다 */
export const MODEL_HINTS: Record<AiProvider, string[]> = {
  claude: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'],
  openai: ['gpt-5-mini', 'gpt-5', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4o-mini'],
};

/** 화면에 보여 줄 때: 앞 5자 … 뒤 4자 */
export const maskKey = (k: string) => (!k ? '' : k.length <= 12 ? '••••' : `${k.slice(0, 5)}…${k.slice(-4)}`);

const OPENAI_BASE = () => (typeof process !== 'undefined' && process.env?.OPENAI_BASE_URL) || 'https://api.openai.com/v1';
const ANTHROPIC_URL = () => (typeof process !== 'undefined' && process.env?.ANTHROPIC_BASE_URL) || 'https://api.anthropic.com/v1/messages';

function headers(cfg: AiConfig, browser: boolean): Record<string, string> {
  if (cfg.provider === 'openai') return { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` };
  const h: Record<string, string> = { 'content-type': 'application/json', 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01' };
  if (browser) h['anthropic-dangerous-direct-browser-access'] = 'true';
  return h;
}

/**
 * 대화 요청을 보내고 답 글자를 조각마다 onText로 넘긴다. 실패하면 Error(메시지에 상태 코드·이유).
 * system 은 원가배분 지식 + 현재 화면 상태.
 */
export async function streamChat(cfg: AiConfig, system: string[], messages: AiMsg[], onText: (t: string) => void, opts: { browser?: boolean; maxTokens?: number } = {}): Promise<void> {
  const browser = !!opts.browser;
  const maxTokens = opts.maxTokens ?? 2000;
  const msgs = messages.slice(-20);
  let r: Response;
  if (cfg.provider === 'openai') {
    r = await fetch(`${OPENAI_BASE()}/chat/completions`, {
      method: 'POST', headers: headers(cfg, browser),
      body: JSON.stringify({ model: cfg.model, stream: true, max_completion_tokens: maxTokens, messages: [{ role: 'system', content: system.join('\n\n') }, ...msgs] }),
    });
  } else {
    r = await fetch(ANTHROPIC_URL(), {
      method: 'POST', headers: headers(cfg, browser),
      body: JSON.stringify({
        model: cfg.model, max_tokens: maxTokens, stream: true, messages: msgs,
        system: system.map((text, i) => (i === 0 ? { type: 'text', text, cache_control: { type: 'ephemeral' } } : { type: 'text', text })),
      }),
    });
  }
  if (!r.ok || !r.body) throw new Error(`${PROVIDER_NAME[cfg.provider]} 오류 ${r.status}: ${(await r.text()).slice(0, 500)}`);
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split('\n'); buf = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const ev = JSON.parse(data);
        if (cfg.provider === 'openai') {
          const t = ev.choices?.[0]?.delta?.content;
          if (t) onText(t);
          if (ev.error) onText(`\n[오류] ${ev.error.message ?? ''}`);
        } else {
          if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') onText(ev.delta.text);
          if (ev.type === 'error') onText(`\n[오류] ${ev.error?.message ?? ''}`);
        }
      } catch { /* 줄 중간에서 끊긴 조각 */ }
    }
  }
}

/** 연결 테스트: 모델 목록을 불러 키가 맞는지, 고른 모델이 목록에 있는지 본다(요금 거의 없음) */
export async function testConnection(cfg: AiConfig, opts: { browser?: boolean } = {}): Promise<{ ok: boolean; message: string }> {
  if (!cfg.apiKey) return { ok: false, message: 'API 키가 없습니다.' };
  const url = cfg.provider === 'openai' ? `${OPENAI_BASE()}/models` : ANTHROPIC_URL().replace(/\/messages$/, '/models?limit=100');
  try {
    const r = await fetch(url, { headers: headers(cfg, !!opts.browser) });
    if (r.status === 401 || r.status === 403) return { ok: false, message: `키가 맞지 않거나 권한이 없습니다 (${r.status}).` };
    if (!r.ok) return { ok: false, message: `연결 실패 ${r.status}: ${(await r.text()).slice(0, 300)}` };
    const j = (await r.json()) as { data?: { id: string }[] };
    const ids = (j.data ?? []).map((x) => x.id);
    if (ids.length && !ids.includes(cfg.model)) return { ok: true, message: `키는 맞습니다. 다만 모델 「${cfg.model}」이 목록에 없습니다. 예: ${ids.slice(0, 6).join(', ')}` };
    return { ok: true, message: `연결 성공 · ${PROVIDER_NAME[cfg.provider]} · 모델 ${cfg.model}` };
  } catch (e) {
    return { ok: false, message: `연결 실패: ${(e as Error).message}` };
  }
}

// ---------- 정적 배포(서버 없음)용: 이 브라우저에 저장 ----------
// 'cost-alloc:' 접두어(업무 데이터)와 섞이지 않게 따로 둔다
const LS_KEY = 'cost-alloc-secret:ai';
export function loadBrowserAi(): AiConfig | null {
  try { const raw = localStorage.getItem(LS_KEY); return raw ? (JSON.parse(raw) as AiConfig) : null; } catch { return null; }
}
export function saveBrowserAi(cfg: AiConfig | null) {
  try { if (cfg) localStorage.setItem(LS_KEY, JSON.stringify(cfg)); else localStorage.removeItem(LS_KEY); } catch { /* 저장 안 됨 */ }
}
