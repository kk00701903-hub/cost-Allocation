import fs from 'fs';
import { readResultBook } from '../src/lib/result';
const f = '/mnt/user-data/attachments/7ba72682-b135-50ba-a60a-05b0230382b5/85714bcb-261110_10____________.xlsx';
const r = await readResultBook(new File([fs.readFileSync(f)], 'a.xlsx'));
fs.writeFileSync('/tmp/claude-0/-home-claude/7ba72682-b135-50ba-a60a-05b0230382b5/scratchpad/rt/R.result@202610.json', JSON.stringify({ source: 'test', at: '', tables: r.tables, raw: r.raw }));
