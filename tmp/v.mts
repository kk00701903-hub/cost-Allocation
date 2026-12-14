import fs from 'fs';
import { readResultBook, KINDS } from '../src/lib/result';
const S = '/tmp/claude-0/-home-claude/7ba72682-b135-50ba-a60a-05b0230382b5/scratchpad/';
for (const nm of ['oct.xlsx', 'nov.xlsx']) {
  const { month, tables, raw } = await readResultBook(new File([fs.readFileSync(S + nm)], nm));
  console.log('==', nm, month);
  for (const { k, name } of KINDS) { const r = tables[k] ?? []; const months = new Set((raw[k]?.rows ?? []).map((x) => String(x[0] ?? '').slice(0, 7))); console.log(name, r.length, Math.round(r.reduce((t, x) => t + x.금액, 0)).toLocaleString(), [...months].join(',')); }
  fs.writeFileSync(S + nm + '.json', JSON.stringify({ tables, raw }));
}
