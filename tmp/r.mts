import fs from 'fs';
import { readResultBook, KINDS } from '../src/lib/result';
const f = '/mnt/user-data/attachments/7ba72682-b135-50ba-a60a-05b0230382b5/85714bcb-261110_10____________.xlsx';
const { month, tables } = await readResultBook(new File([fs.readFileSync(f)], 'a.xlsx'));
console.log('month', month);
for (const { k, name } of KINDS) { const r = tables[k] ?? []; console.log(name, r.length, Math.round(r.reduce((t, x) => t + x.금액, 0)).toLocaleString(), JSON.stringify(r[0])); }
