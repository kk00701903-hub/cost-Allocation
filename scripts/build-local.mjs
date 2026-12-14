/**
 * 로컬 패키지(원가배분_로컬) 만들기 — Node 없이 파이썬 서버(local/server.py)로 띄우는 PWA 설치형.
 *   npm run build:local  →  dist-local/원가배분_로컬/ (+ .zip)
 * 화면은 정적 빌드지만 저장은 서버 모드(/api/kv)라서, 서버 PC 저장 폴더를 팀이 함께 쓴다.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'src', 'app', 'api');
const bak = path.join(root, 'src', 'app', '_api_bak_local');
const dist = path.join(root, 'dist-local');
const pkg = path.join(dist, '원가배분_로컬');
const rm = (p) => fs.existsSync(p) && fs.rmSync(p, { recursive: true, force: true });

if (fs.existsSync(bak)) { console.error('이전 빌드 잔여 _api_bak_local 이 있습니다. src/app/api 로 되돌린 뒤 다시 하세요.'); process.exit(1); }
fs.cpSync(api, bak, { recursive: true });
rm(api);
try {
  rm(path.join(root, 'out'));
  execSync('npx next build', { cwd: root, stdio: 'inherit', env: { ...process.env, STATIC_EXPORT: 'true', NEXT_PUBLIC_STORAGE: 'server', NEXT_PUBLIC_BASE_PATH: '' } });
} finally {
  rm(api);
  fs.cpSync(bak, api, { recursive: true });
  rm(bak);
}

rm(dist);
fs.mkdirSync(pkg, { recursive: true });
fs.cpSync(path.join(root, 'out'), path.join(pkg, 'app'), { recursive: true });
for (const f of ['_routes.json', '_headers', '.nojekyll']) rm(path.join(pkg, 'app', f));
for (const f of fs.readdirSync(path.join(root, 'local'))) {
  if (f === '__pycache__') continue;
  fs.cpSync(path.join(root, 'local', f), path.join(pkg, f), { recursive: true });
}
fs.cpSync(path.join(root, 'tools', 'cs_auto'), path.join(pkg, 'tools', 'cs_auto'), { recursive: true, filter: (s) => !/[\\/](logs|__pycache__)([\\/]|$)/.test(s) && !s.endsWith('.deps_ok') });
fs.cpSync(path.join(root, 'tools', 'report'), path.join(pkg, 'tools', 'report'), { recursive: true, filter: (s) => !/__pycache__/.test(s) });
fs.mkdirSync(path.join(pkg, '보고서', '틀'), { recursive: true });
const k = fs.readFileSync(path.join(root, 'src', 'lib', 'knowledge.ts'), 'utf8').match(/export const KNOWLEDGE = `([\s\S]*?)`;/);
fs.writeFileSync(path.join(pkg, 'knowledge.txt'), k ? k[1].trim() : '');
fs.mkdirSync(path.join(pkg, 'storage'), { recursive: true });
fs.mkdirSync(path.join(pkg, '업로드'), { recursive: true });
fs.writeFileSync(path.join(pkg, 'storage', '여기에 데이터가 저장됨.txt'), '표마다 JSON 파일 하나. 백업은 이 폴더를 통째로 복사.\r\n');
fs.writeFileSync(path.join(pkg, 'VERSION.txt'), `${new Date().toISOString()}  ${execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim()}\r\n`);
console.log(`만듦: ${pkg}`);
