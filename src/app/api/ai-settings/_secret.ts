import { promises as fs } from 'fs';
import path from 'path';
import { ROOT } from '../kv/_store';
import { DEFAULT_MODEL, type AiConfig, type AiProvider } from '../../../lib/ai';

/**
 * AI 도우미 설정(API 키 포함)은 저장 폴더 아래 secret/ai.json 에 둔다.
 * 업무 표를 읽고 쓰는 /api/kv 는 저장 폴더 바로 아래 파일만 다루므로(키 이름의 '/'는 %2F로 바뀜) 이 파일에 닿지 않는다.
 * → 브라우저가 키를 다시 읽어 갈 수 없다.
 */
const FILE = path.join(ROOT, 'secret', 'ai.json');

export async function readAi(): Promise<AiConfig | null> {
  try { return JSON.parse(await fs.readFile(FILE, 'utf8')) as AiConfig; } catch { return null; }
}
export async function writeAi(cfg: AiConfig) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(cfg), 'utf8');
}
export async function clearAi() {
  try { await fs.unlink(FILE); } catch { /* 없음 */ }
}

/** 실제로 쓸 설정: 설정 화면에서 저장한 값 → 없으면 .env.local (AI_PROVIDER, OPENAI_API_KEY, ANTHROPIC_API_KEY) */
export async function effectiveAi(): Promise<{ cfg: AiConfig | null; source: 'settings' | 'env' | 'none' }> {
  const saved = await readAi();
  if (saved?.apiKey) return { cfg: saved, source: 'settings' };
  // env-example 의 자리표시 값(「여기에」)은 키로 치지 않는다
  const real = (k?: string) => (k && !k.includes('여기에') ? k : '');
  const oa = real(process.env.OPENAI_API_KEY), an = real(process.env.ANTHROPIC_API_KEY);
  const want: AiProvider = process.env.AI_PROVIDER === 'openai' || process.env.AI_PROVIDER === 'claude' ? process.env.AI_PROVIDER : oa && !an ? 'openai' : 'claude';
  const key = want === 'openai' ? oa : an;
  if (key) {
    const model = want === 'openai' ? process.env.OPENAI_MODEL || DEFAULT_MODEL.openai : process.env.ANTHROPIC_MODEL || DEFAULT_MODEL.claude;
    return { cfg: { provider: want, model, apiKey: key }, source: 'env' };
  }
  return { cfg: null, source: 'none' };
}
