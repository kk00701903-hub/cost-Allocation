// 통합테스트: 설치판과 같은 구성(런처+서버) — SCE 운행실적 → 간선비 업로드 파일 → 월 결과 넣기 → 비교 → 결과 보고서(엑셀)
const { chromium } = require('playwright'); const XLSX = require(process.argv[2] + '/node_modules/xlsx');
// 사용법: (설치판 또는 로컬 패키지 서버를 켠 뒤) node tests/e2e/it_chain.js <cost-alloc 폴더> <작업 폴더>
//   작업 폴더에 sce.xlsx(SCE 화주별 운행실적), prev.xlsx(전 달 결과 보고서), cur.xlsx(이번 달 결과 보고서) 를 둔다. 결과는 작업 폴더에.
//   BASE 환경변수로 주소(기본 http://localhost:3100/). 기대값(업로드 6행 등)은 2026-11 기준.
const S = process.argv[3], T = S, URL = process.env.BASE || 'http://localhost:3100/';
const R = []; const ok = (n, c, d = '') => { R.push([n, !!c]); console.log((c ? 'PASS ' : 'FAIL ') + n + (d ? ' — ' + d : '')); };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1440, height: 860 }, acceptDownloads: true }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|favicon/.test(m.text())) errs.push(m.text().slice(0, 160)); });
  const dialogs = []; p.on('dialog', (d) => { dialogs.push(d.message().split('\n')[0]); d.accept(); });
  const body = () => p.locator('body').innerText();
  const month = async (m) => { await p.locator('select:visible').filter({ has: p.locator('option[value="202611"]') }).first().selectOption(m); await p.waitForTimeout(1500); };
  await p.goto(URL); await p.waitForTimeout(3500);
  ok('1 화면 열림', (await p.title()).length > 0 && /원가배분/.test(await body()));

  // 2. 간선비: SCE 운행실적 올리기
  await p.getByText('간선비 배분 조회', { exact: true }).first().click(); await p.waitForTimeout(800); await month('202611');
  await p.locator('button.tab:visible', { hasText: '운행 권역판정' }).click(); await p.waitForTimeout(500);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator('button.act:visible', { hasText: '운행실적' }).click()]);
  await fc.setFiles(S + '/sce.xlsx');
  await p.waitForFunction(() => /운행실적 [\d,]+건을 올렸습니다/.test(document.body.innerText), null, { timeout: 180000 });
  const upMsg = (await body()).match(/운행실적 [\d,]+건을 올렸습니다[^\n]*/)[0]; ok('2 SCE 운행실적 올리기', true, upMsg);
  await p.screenshot({ path: T + '/s1_judge.png' });
  // 3. 권역조정 생성 → 업로드 파일
  await p.locator('button.tab:visible', { hasText: '간선비업로드' }).click(); await p.waitForTimeout(500);
  await p.locator('button.act:visible', { hasText: '권역조정' }).click(); await p.waitForTimeout(800);
  if (await p.getByText('월 마감 정기 생성', { exact: true }).count()) { await p.getByText('월 마감 정기 생성', { exact: true }).click(); await p.getByRole('button', { name: '확인 후 실행' }).click(); }
  await p.waitForTimeout(2500); await p.screenshot({ path: T + '/s2_upload.png' });
  const [dl1] = await Promise.all([p.waitForEvent('download'), p.locator('button.act:visible', { hasText: '업로드 파일' }).click()]);
  const upFile = T + '/' + dl1.suggestedFilename(); await dl1.saveAs(upFile);
  const up = XLSX.utils.sheet_to_json(XLSX.readFile(upFile).Sheets['Sheet1'], { header: 1 });
  console.log(JSON.stringify(up));
  const want = [['6110', '권역간', -6850000, 0, 0, 0, -41770000], ['6110', '권역내', 6850000, 0, 0, 0, 41770000],
    ['6510', '권역간', -1040000, -63800, -299677, 0, -7620000], ['6510', '권역내', 1040000, 63800, 299677, 0, 7620000],
    ['6520', '권역간', -124000, -2600, 0, 0, -24680000], ['6520', '권역내', 124000, 2600, 0, 0, 24680000]];
  const got = up.slice(1).map((r) => [String(r[1]), r[3], ...r.slice(4, 9).map(Number)]);
  const key = (a) => a.map((x) => JSON.stringify(x)).sort().join('|');
  ok('3 업로드 파일 = 종합정보 간선비입력 EXCEL 6행', key(got) === key(want), `${dl1.suggestedFilename()} ${up.length - 1}행, 헤더 ${up[0].join(',')}`);
  ok('3b 실적년월 202611·비용구분 간선비', up.slice(1).every((r) => r[0] === 202611 && r[2] === '간선비'));

  // 4. 월별 결과 비교: 10월·11월 결과 엑셀 넣기
  await p.getByText('월별 결과 비교', { exact: true }).first().click(); await p.waitForTimeout(800);
  await p.locator('button.tab:visible', { hasText: '부서·항목별' }).click(); await p.waitForTimeout(500); // 첫 탭(팀 분석)에는 비교월 칸이 없음
  for (const [m, f] of [['202610', S + '/prev.xlsx'], ['202611', S + '/cur.xlsx']]) {
    await month(m);
    const [fc2] = await Promise.all([p.waitForEvent('filechooser'), p.locator('button.act:visible', { hasText: '결과 엑셀' }).click()]);
    await fc2.setFiles(f); await p.waitForTimeout(5000);
  }
  const kv = await (await p.request.get(URL + 'api/kv')).json();
  ok('4 10월·11월 결과 저장', kv.keys.includes('R.result@202610') && kv.keys.includes('R.result@202611'), kv.keys.filter((k) => k.startsWith('R.')).join(','));
  await p.locator('button.tab:visible', { hasText: '부서·항목별' }).click(); await p.waitForTimeout(1000);
  const cmp = (await p.locator('table:visible tbody tr').allInnerTexts()).map((x) => x.replace(/\s+/g, ' '));
  ok('5 10월↔11월 부서·항목별 비교 표', cmp.length > 5, cmp.length + '행 / ' + cmp.slice(-1)[0]?.slice(0, 160));
  await p.screenshot({ path: T + '/s3_compare.png' });
  await p.locator('button.tab:visible', { hasText: '화주별' }).click(); await p.waitForTimeout(1000);
  ok('5b 화주별 비교 표', (await p.locator('table:visible tbody tr').count()) > 5);

  // 5c. 팀 분석(3개월): 전전월(9월) 결과도 넣고 김해운영1팀 원인 설명 확인 — 작업 폴더에 sep.xlsx(전전월 결과 보고서)가 있을 때
  if (require('fs').existsSync(S + '/sep.xlsx')) {
    const [fc3] = await Promise.all([p.waitForEvent('filechooser'), p.locator('button.act:visible', { hasText: '결과 엑셀' }).click()]);
    await fc3.setFiles(S + '/sep.xlsx'); await p.waitForTimeout(5000);
    await p.locator('button.tab:visible', { hasText: '팀 분석' }).click(); await p.waitForTimeout(1200);
    const teamRows = await p.locator('table:visible tbody tr').count();
    ok('5c 팀 분석 — 팀별 지표 표', teamRows > 20, teamRows + '행');
    await p.locator('table:visible tbody tr', { hasText: '김해운영1팀' }).first().click(); await p.waitForTimeout(1200);
    const story = await p.locator('.main .ai-now').first().innerText().catch(() => '');
    ok('5d 팀 분석 — 김해운영1팀 원인 설명', /전전월|2026-09 대비 운송비/.test(story) && /부서간 조정으로 받은 금액/.test(story) && /김해운영2팀/.test(story), story.split('\n').slice(0, 2).join(' / '));
    await p.screenshot({ path: T + '/s3b_trend.png' });
    await p.locator('select:visible').filter({ hasText: '전체(팀별 지표)' }).first().selectOption(''); await p.waitForTimeout(500);
    await p.locator('button.tab:visible', { hasText: '부서·항목별' }).click(); await p.waitForTimeout(500);
  }

  // 6. 11월 결과 보고서(최종 엑셀)
  await p.locator('button.tab:visible', { hasText: '부서·항목별' }).click(); await month('202611');
  const [dl2] = await Promise.all([p.waitForEvent('download', { timeout: 120000 }), p.locator('button.act:visible', { hasText: '결과 보고서' }).click()]);
  const rep = T + '/' + dl2.suggestedFilename(); await dl2.saveAs(rep);
  const say = await p.locator('.statusbar .msg').first().innerText().catch(() => '');
  console.log('보고서 메모:', say.slice(0, 600));
  const lst = await (await p.request.get(URL + 'api/tools/report')).json().catch(() => ({}));
  const saved = JSON.stringify(lst).match(/\d{6}_11월_공동물류원가배분결과\.xlsx/);
  // 리눅스 헤드리스 크롬은 한글 파일 이름을 「download」로 바꿔 받음 → 서버 보고서 폴더의 이름으로 확인
  ok('6 결과 보고서 만들기·내려받기', (/11월_공동물류원가배분결과\.xlsx$/.test(dl2.suggestedFilename()) || !!saved) && require('fs').statSync(rep).size > 100000, `${saved?.[0] ?? dl2.suggestedFilename()} ${require('fs').statSync(rep).size.toLocaleString()} bytes`);
  console.log('REPORT=' + rep);

  // 7. CS 자동 실행 화면
  await p.getByText('CS 자동 실행', { exact: true }).first().click(); await p.waitForTimeout(1500);
  const s02 = await (await p.request.get(URL + 'api/tools/cs-auto?month=2026-11')).json();
  ok('7 CS 자동 실행 화면·기본 업로드 경로', s02.ok && /202611_간선비업로드\.xlsx$/.test(s02.uploadDefault), s02.uploadDefault);
  await p.screenshot({ path: T + '/s4_s02.png' });
  ok('8 화면 오류 없음', errs.length === 0, errs.slice(0, 3).join(' / '));
  console.log('dialogs:', dialogs.slice(0, 8));
  console.log(`RESULT ${R.filter((r) => r[1]).length}/${R.length}`);
  await b.close();
})();
