# cost-alloc — Claude Code 작업 규칙

종합정보(CS) › 손익관리 › 공동물류 원가배분 13개 메뉴를 같은 화면으로 다시 만든 Next.js 앱.
목표: 9월 실데이터로 **종합정보와 같은 숫자**가 나오게 하는 것. 지금까지의 경과는 `docs/인수인계_ClaudeCode_2026-10-27.md` 를 먼저 읽을 것.

## 사용자 규칙 (꼭 지킬 것)

- 답은 한국어로.
- **커밋하지 않는다.** 사용자가 Cursor에서 직접 커밋한다. 파일만 고친다.
- **요청한 부분만 고친다.** 다른 곳을 바꿔야 하면 먼저 묻는다.
- 작업 내역·특이사항은 매번 `docs/work-log.md` 에 날짜별로 남긴다.
- 임시·큰 데이터는 E 드라이브(`E:\C_temp_archive\...`)에 둔다. C 드라이브에 쌓지 않는다.
- **종합정보(CS) 화면에서는 조회만.** 저장·생성·삭제·손익반영·Excel Upload·원가배분·전체생성 버튼은 절대 누르지 않는다(운영 데이터가 바뀜).
  - 예외(2026-12-10 사용자 요청): `tools/cs_auto/` 스크립트는 사용자가 직접 실행해 간선비 업로드·배송비 생성·손익반영·화주별/부서별 생성을 누른다. Claude가 대신 CS 버튼을 누르지는 않는다.
- 사용자에게 줄 요청서·엑셀 문구는 「~함 / ~하면 됨」 체로, 자료는 「CSV 파일로 저장」이라고 쓴다.

## 명령

| 명령 | 용도 |
|---|---|
| `npm run dev` | 개발 서버 http://localhost:3100 |
| `npm run build` / `npm run start` | 운영 빌드 / 실행 (`start-local.bat` 도 같음) |
| `npm test` | 단위 테스트(vitest) — 지금 19개 |
| `npm run lint` | 타입 검사 |
| `python tests/e2e/it_e2e.py` | 브라우저 통합테스트 47개(Playwright, 서버 켠 뒤). 맨 위 `S=` 경로를 PC 경로로 바꿔야 함 |
| `..\recon\` | 9월 원천부터 생성해 종합정보와 비교하는 도구. `..\recon\README.md` |

## 구조

- `src/calc/*.ts` 계산(화면과 무관한 순수 함수): `volume`(이고·산출재고), `delivery`(배송비), `trunk`(간선비), `labor`(노무비), `storage`(보관비), `admin`(일반관리비)
- `src/screens/*.tsx` 화면(M01~M13, N00 월 마감 흐름, X01 배분 제외 기준), `src/screens/cols.ts` 그리드 열
- `src/lib/seed.ts` 9월 기준값(종합정보 화면에서 읽은 값), `public/data/` 고객사 관리·운행실적 원천
- 저장소: 서버 PC 폴더에 표마다 JSON (`COST_ALLOC_STORAGE`)
- 계산 함수 맨 위 주석에 "종합정보와 어떻게 맞췄는지(근거 행·숫자)"를 적어 둠. 규칙을 바꿀 땐 그 주석도 같이 고칠 것.

## 확인 방법

- 계산을 고치면: `npm test` → `..\recon` 의 chain.ts·cmp.py 로 9월 대사 숫자가 나빠지지 않았는지 확인 → work-log 기록.
- 화면을 고치면: `npm run build` 후 통합테스트.
