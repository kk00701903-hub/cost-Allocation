/**
 * 제때 AI 「내 앱」(앱 배포 · 호스팅 중계)용 정적 빌드 — 2026-12-14
 *   npm run build:jette  →  dist-jette/ (정적 파일)  +  dist-jette.zip (그대로 올리는 파일)
 *
 * 제때 호스팅 규칙(정적 웹만, 서버 코드·확장자 없는 파일 막힘, ZIP 20MB 이하)에 맞춘다.
 *  - 저장: 브라우저 IndexedDB (NEXT_PUBLIC_STORAGE=idb) — 서버 PC 없이 각자 브라우저에 저장
 *  - 오프라인 캐시(서비스워커) 끔 (NEXT_PUBLIC_PWA=off) — 버전 반영·사내 접속 확인은 호스팅이 맡음
 *  - NEXT_PUBLIC_TARGET=jette — 외부 AI 직접 호출·AI 도우미 설정·CS 자동 실행 메뉴를 뺀다
 *  - Cloudflare/GitHub 전용 파일(_headers · _routes.json · .nojekyll · sw.js)은 넣지 않는다
 * API 라우트는 static export 와 함께 쓸 수 없어 빌드 동안만 잠깐 치워 둔다(build-pages.mjs 와 같음).
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'src', 'app', 'api');
const bak = path.join(root, 'src', 'app', '_api_bak_jette');
const out = path.join(root, 'out');
const dist = path.join(root, 'dist-jette');
const zipPath = path.join(root, 'dist-jette.zip');

// 제때 호스팅 점검(scan.js)이 허용하는 확장자
const ALLOWED = new Set(['.html', '.htm', '.js', '.mjs', '.cjs', '.css', '.json', '.txt', '.md', '.svg', '.xml', '.csv', '.webmanifest',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.avif', '.bmp', '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.mp4', '.webm', '.mp3', '.wav', '.ogg', '.pdf', '.wasm']);
const DROP = new Set(['_headers', '_routes.json', '.nojekyll', 'sw.js']);
const LIMIT = { zip: 20 * 1024 * 1024, file: 25 * 1024 * 1024, files: 3000 };

const rm = (p) => { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); };

if (fs.existsSync(bak)) { console.error('이전 빌드 잔여 src/app/_api_bak_jette 가 있습니다. src/app/api 로 되돌린 뒤 다시 하세요.'); process.exit(1); }
fs.cpSync(api, bak, { recursive: true });
rm(api);
try {
  rm(out);
  execSync('npx next build', {
    cwd: root, stdio: 'inherit',
    env: { ...process.env, STATIC_EXPORT: 'true', NEXT_PUBLIC_STORAGE: 'idb', NEXT_PUBLIC_PWA: 'off', NEXT_PUBLIC_TARGET: 'jette', NEXT_PUBLIC_BASE_PATH: '' },
  });
} finally {
  rm(api);
  fs.cpSync(bak, api, { recursive: true });
  rm(bak);
}

// out → dist-jette (허용 파일만)
rm(dist);
const files = [];
const walk = (dir, rel = '') => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p, r); continue; }
    if (DROP.has(r)) continue;
    const ext = path.extname(e.name).toLowerCase();
    if (!ALLOWED.has(ext)) { console.error(`제때 호스팅이 막는 파일 형식: ${r}`); process.exit(1); }
    const data = fs.readFileSync(p);
    if (data.length > LIMIT.file) { console.error(`파일 하나가 25MB 를 넘습니다: ${r}`); process.exit(1); }
    fs.mkdirSync(path.dirname(path.join(dist, r)), { recursive: true });
    fs.writeFileSync(path.join(dist, r), data);
    files.push({ name: r, data });
  }
};
walk(out);
if (!files.some((f) => f.name === 'index.html')) { console.error('index.html 이 없습니다.'); process.exit(1); }
if (files.length > LIMIT.files) { console.error(`파일이 ${files.length}개 — 제때 호스팅은 3,000개까지`); process.exit(1); }

// ZIP (deflate, 외부 패키지 없이)
const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const parts = []; const central = []; let offset = 0;
for (const f of files) {
  const name = Buffer.from(f.name, 'utf8');
  const comp = zlib.deflateRawSync(f.data, { level: 9 });
  const crc = crc32(f.data);
  const lh = Buffer.alloc(30);
  lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(8, 8);
  lh.writeUInt32LE(0, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(f.data.length, 22);
  lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
  parts.push(lh, name, comp);
  const ch = Buffer.alloc(46);
  ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(8, 10);
  ch.writeUInt32LE(0, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(f.data.length, 24);
  ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
  central.push(ch, name);
  offset += 30 + name.length + comp.length;
}
const cd = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...parts, cd, end]);
if (zip.length > LIMIT.zip) { console.error(`ZIP 이 ${(zip.length / 1048576).toFixed(1)}MB — 제때 호스팅은 20MB 까지`); process.exit(1); }
fs.writeFileSync(zipPath, zip);
console.log(`제때 내 앱 빌드 OK → dist-jette/ (${files.length}개 파일), dist-jette.zip (${(zip.length / 1048576).toFixed(1)}MB)`);
