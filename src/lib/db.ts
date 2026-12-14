/**
 * 키-값 저장소.
 * - 로컬(`npm run start`): `/api/kv` → 서버 PC storage 폴더
 * - GitHub Pages·Cloudflare 정적 배포: 브라우저 localStorage (NEXT_PUBLIC_STORAGE=local, 5MB 안팎까지)
 * - 제때 AI 「내 앱」 정적 배포: 브라우저 IndexedDB (NEXT_PUBLIC_STORAGE=idb, 수백 MB — 한 달 원천도 들어감)
 * - 테스트(비브라우저): 메모리 Map
 */
const mem = new Map<string, unknown>();
const isBrowser = typeof window !== 'undefined';
const LS = 'cost-alloc:';
const useLocal = () => (process.env.NEXT_PUBLIC_STORAGE || 'server') === 'local';
const useIdb = () => process.env.NEXT_PUBLIC_STORAGE === 'idb';

// IndexedDB: DB 「cost-alloc」 › 저장소 「kv」 (키 = 표 이름@월). 브라우저·PC마다 따로 저장됨
let idbP: Promise<IDBDatabase> | null = null;
function idb(): Promise<IDBDatabase> {
  if (!idbP) {
    idbP = new Promise((ok, no) => {
      const req = indexedDB.open('cost-alloc', 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv'); };
      req.onsuccess = () => ok(req.result);
      req.onerror = () => { idbP = null; no(req.error ?? new Error('IndexedDB 열기 실패')); };
    });
  }
  return idbP;
}
async function idbDo<T>(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await idb();
  return new Promise<T>((ok, no) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => ok(req.result as T);
    tx.onerror = () => no(tx.error ?? req.error ?? new Error('IndexedDB 오류'));
    tx.onabort = () => no(tx.error ?? new Error('IndexedDB 저장이 취소됨(용량 부족일 수 있음)'));
  });
}
const basePath = () => process.env.NEXT_PUBLIC_BASE_PATH || '';
const url = (key: string) => `${basePath()}/api/kv/${encodeURIComponent(key)}`;

export async function dbGet<T>(key: string): Promise<T | undefined> {
  if (!isBrowser) return mem.get(key) as T | undefined;
  if (useIdb()) {
    const v = await idbDo<T | undefined>('readonly', (st) => st.get(key));
    return v ?? undefined;
  }
  if (useLocal()) {
    try {
      const raw = localStorage.getItem(LS + key);
      if (raw == null) return undefined;
      return JSON.parse(raw) as T;
    } catch {
      return undefined;
    }
  }
  const r = await fetch(url(key), { cache: 'no-store' });
  if (!r.ok) throw new Error(`저장소 읽기 실패: ${key} (${r.status})`);
  const v = (await r.json()) as T | null;
  return v === null ? undefined : v;
}

export async function dbSet(key: string, val: unknown): Promise<void> {
  if (!isBrowser) { mem.set(key, val); return; }
  if (useIdb()) { await idbDo('readwrite', (st) => st.put(val, key)); return; }
  if (useLocal()) {
    localStorage.setItem(LS + key, JSON.stringify(val));
    return;
  }
  const r = await fetch(url(key), { method: 'PUT', body: JSON.stringify(val), headers: { 'content-type': 'application/json' } });
  if (!r.ok) throw new Error(`저장소 쓰기 실패: ${key} (${r.status})`);
}

export async function dbDel(key: string): Promise<void> {
  if (!isBrowser) { mem.delete(key); return; }
  if (useIdb()) { await idbDo('readwrite', (st) => st.delete(key)); return; }
  if (useLocal()) {
    localStorage.removeItem(LS + key);
    return;
  }
  await fetch(url(key), { method: 'DELETE' });
}

export async function dbInfo(): Promise<{ root: string; keys: string[] }> {
  if (!isBrowser) return { root: '(memory)', keys: [...mem.keys()] };
  if (useIdb()) {
    const keys = await idbDo<IDBValidKey[]>('readonly', (st) => st.getAllKeys());
    return { root: '이 브라우저 (IndexedDB · 제때 AI 내 앱)', keys: keys.map(String) };
  }
  if (useLocal()) {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(LS)) keys.push(k.slice(LS.length));
    }
    return { root: 'localStorage (GitHub Pages)', keys };
  }
  return (await fetch(`${basePath()}/api/kv`, { cache: 'no-store' })).json();
}
