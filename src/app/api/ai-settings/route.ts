import { NextResponse } from 'next/server';
import { DEFAULT_MODEL, maskKey, testConnection, type AiConfig, type AiProvider } from '../../../lib/ai';
import { clearAi, effectiveAi, readAi, writeAi } from './_secret';

export const dynamic = 'force-dynamic';

/** 설정 조회: API 키는 가린 값만 돌려준다 */
export async function GET() {
  const { cfg, source } = await effectiveAi();
  return NextResponse.json({
    provider: cfg?.provider ?? 'openai', model: cfg?.model ?? DEFAULT_MODEL.openai,
    hasKey: !!cfg?.apiKey, keyMasked: maskKey(cfg?.apiKey ?? ''), source,
  });
}

/** 저장: apiKey 를 비워 보내면 저장된 키를 그대로 둔다(같은 AI일 때) */
export async function PUT(req: Request) {
  const b = (await req.json()) as { provider?: AiProvider; model?: string; apiKey?: string };
  if (b.provider !== 'claude' && b.provider !== 'openai') return NextResponse.json({ error: 'provider 는 claude 또는 openai' }, { status: 400 });
  const old = await readAi();
  const apiKey = (b.apiKey ?? '').trim() || (old?.provider === b.provider ? old.apiKey : '');
  if (!apiKey) return NextResponse.json({ error: 'API 키를 넣으세요.' }, { status: 400 });
  const cfg: AiConfig = { provider: b.provider, model: (b.model ?? '').trim() || DEFAULT_MODEL[b.provider], apiKey };
  await writeAi(cfg);
  return NextResponse.json({ ok: true, keyMasked: maskKey(apiKey) });
}

/** 저장된 키 지우기 (.env.local 값은 그대로) */
export async function DELETE() {
  await clearAi();
  return NextResponse.json({ ok: true });
}

/** 연결 테스트: 화면에 입력 중인 값(키를 비우면 저장된 키)으로 */
export async function POST(req: Request) {
  const b = (await req.json()) as { provider?: AiProvider; model?: string; apiKey?: string };
  const { cfg: cur } = await effectiveAi();
  const provider = b.provider === 'claude' || b.provider === 'openai' ? b.provider : cur?.provider ?? 'openai';
  const apiKey = (b.apiKey ?? '').trim() || (cur?.provider === provider ? cur.apiKey : '');
  const r = await testConnection({ provider, model: (b.model ?? '').trim() || DEFAULT_MODEL[provider], apiKey });
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
