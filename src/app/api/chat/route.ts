import { KNOWLEDGE } from '../../../lib/knowledge';
import { streamChat, type AiMsg } from '../../../lib/ai';
import { effectiveAi } from '../ai-settings/_secret';

export const dynamic = 'force-dynamic';

/**
 * 챗봇: 「AI 도우미 설정」 화면에서 고른 AI(Claude 또는 ChatGPT)를 부른다. 키는 서버에만 있고 브라우저로 가지 않는다.
 *   설정이 없으면 .env.local 의 ANTHROPIC_API_KEY / OPENAI_API_KEY 를 쓴다.
 * 요청: { messages, context } — context 는 화면이 보낸 현재 상태 요약
 * 응답: 글자 스트림(text/plain). AI 쪽 오류(키 틀림 등)는 스트림 안에 「⚠ ...」 글로 나온다.
 */
export async function POST(req: Request) {
  const { cfg } = await effectiveAi();
  if (!cfg) return new Response('AI API 키가 없습니다. 메뉴 「AI 도우미 설정」에서 ChatGPT 또는 Claude 키를 넣으세요. (또는 프로젝트 폴더 .env.local 에 OPENAI_API_KEY / ANTHROPIC_API_KEY 를 넣고 서버를 다시 시작)', { status: 500 });
  const { messages, context } = (await req.json()) as { messages: AiMsg[]; context: string };
  const enc = new TextEncoder();
  const maxTokens = Number(process.env.AI_MAX_TOKENS || process.env.ANTHROPIC_MAX_TOKENS || 2000);
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      try {
        await streamChat(cfg, [KNOWLEDGE, `[현재 상태]\n${context}`], messages, (t) => ctrl.enqueue(enc.encode(t)), { maxTokens });
      } catch (e) {
        ctrl.enqueue(enc.encode(`⚠ ${(e as Error).message}\n(메뉴 「AI 도우미 설정」에서 키·모델을 확인하세요)`));
      }
      ctrl.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-ai-provider': cfg.provider } });
}
