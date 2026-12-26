import { useSyncExternalStore } from 'react';
import { KINDS, type Kind, type KindMap, type Rec } from './types';

const DB_NAME = 'reflect';
const STORE = 'records';

let db: IDBDatabase | null = null;
const records = new Map<string, Rec>();
let version = 0;
const listeners = new Set<() => void>();
let onLocalChange: () => void = () => {};

function emit() {
  version++;
  listeners.forEach((l) => l());
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** ストアが変わるたびに再描画する */
export function useStore() {
  return useSyncExternalStore(subscribe, () => version);
}

export function setLocalChangeHandler(fn: () => void) { onLocalChange = fn; }

export async function openStore(): Promise<void> {
  db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const all = await new Promise<Rec[]>((resolve, reject) => {
    const req = db!.transaction(STORE).objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  records.clear();
  all.forEach((r) => records.set(r.id, r));
  emit();
}

/** 端末DBへの書き込みが完了してから画面側へ反映する */
export async function writeRaw(recs: Rec[]): Promise<void> {
  if (!recs.length) return;
  if (!db) throw new Error('保存領域を開けていません');
  await new Promise<void>((resolve, reject) => {
    const tx = db!.transaction(STORE, 'readwrite');
    const os = tx.objectStore(STORE);
    recs.forEach((r) => os.put(r));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('保存が中断されました'));
  });
  recs.forEach((r) => records.set(r.id, r));
  emit();
}

export function nextStamp(prev?: string): string {
  return new Date(Math.max(Date.now(), prev ? Date.parse(prev) + 1 : 0)).toISOString();
}

export function make<K extends Kind>(kind: K, data: KindMap[K], id: string = crypto.randomUUID()): Rec<K> {
  const now = nextStamp();
  return { id, kind, data, createdAt: now, updatedAt: now, deleted: false, dirty: true };
}

export function edited<K extends Kind>(rec: Rec<K>, patch: Partial<KindMap[K]>): Rec<K> {
  const cur = (records.get(rec.id) as Rec<K> | undefined) ?? rec;
  return { ...cur, data: { ...cur.data, ...patch }, updatedAt: nextStamp(cur.updatedAt), dirty: true };
}

function tombstone(rec: Rec): Rec {
  return { ...rec, data: {} as Rec['data'], deleted: true, updatedAt: nextStamp(rec.updatedAt), dirty: true };
}

export async function save(...recs: Rec[]) {
  await writeRaw(recs);
  onLocalChange();
}

export async function remove(...ids: string[]) {
  await save(...ids.flatMap((id) => { const r = records.get(id); return r && !r.deleted ? [tombstone(r)] : []; }));
}

export function getRaw(id: string) { return records.get(id); }

export function get<K extends Kind>(kind: K, id: string): Rec<K> | undefined {
  const r = records.get(id);
  return r && !r.deleted && r.kind === kind ? (r as Rec<K>) : undefined;
}

/** 新しい順 */
export function list<K extends Kind>(kind: K): Rec<K>[] {
  const out: Rec<K>[] = [];
  for (const r of records.values()) if (!r.deleted && r.kind === kind) out.push(r as Rec<K>);
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function dirtyRecords() { return [...records.values()].filter((r) => r.dirty); }
export function allRecords() { return [...records.values()]; }

/** メモを消すときは、そのメモだけを根拠とする気づき・質問も消す */
export async function removeMemo(id: string) {
  const dead: string[] = [id];
  const keep: Rec[] = [];
  for (const kind of ['insight', 'question'] as const) {
    for (const r of list(kind)) {
      if (!r.data.memoIds.includes(id)) continue;
      const rest = r.data.memoIds.filter((m) => m !== id);
      if (rest.length) keep.push(edited(r as Rec<'insight'>, { memoIds: rest }));
      else dead.push(r.id);
    }
  }
  await save(...keep, ...dead.map((d) => tombstone(records.get(d)!)));
}

export async function removeConversation(id: string) {
  await remove(id, ...list('message').filter((m) => m.data.conversationId === id).map((m) => m.id));
}

/** 全削除。keepTombstones=true ならクラウド側にも削除を伝えるため、中身のない削除印だけ残す */
export async function wipe(keepTombstones: boolean) {
  if (keepTombstones) {
    await save(...allRecords().filter((r) => !r.deleted).map(tombstone));
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db!.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  records.clear();
  emit();
}

export interface Backup { app: 'reflect'; version: 1; exportedAt: string; records: Rec[] }

export function makeBackup(): Backup {
  return { app: 'reflect', version: 1, exportedAt: new Date().toISOString(), records: allRecords().filter((r) => !r.deleted) };
}

const REQUIRED: Record<Kind, Record<string, 'string' | 'array'>> = {
  memo: { text: 'string', date: 'string', people: 'array', scenes: 'array' },
  insight: { text: 'string', date: 'string', category: 'string', tags: 'array', memoIds: 'array' },
  hypothesis: { text: 'string', status: 'string', evidence: 'array' },
  question: { text: 'string', answer: 'string', memoIds: 'array' },
  action: { text: 'string', result: 'string' },
  conversation: { title: 'string' },
  message: { text: 'string', conversationId: 'string', role: 'string' },
  report: { period: 'string', start: 'string', end: 'string', aiText: 'string' },
};

export function parseBackup(text: string): Rec[] {
  let b: Partial<Backup>;
  try { b = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('JSONとして読み取れませんでした'); }
  if (b?.app !== 'reflect' || b.version !== 1 || !Array.isArray(b.records)) throw new Error('Reflect.のバックアップではありません');
  for (const r of b.records) {
    const ok = r && typeof r.id === 'string' && KINDS.includes(r.kind) && r.data
      && !Number.isNaN(Date.parse(r.updatedAt)) && !Number.isNaN(Date.parse(r.createdAt))
      && Object.entries(REQUIRED[r.kind]).every(([k, t]) => {
        const v = (r.data as unknown as Record<string, unknown>)[k];
        return t === 'array' ? Array.isArray(v) && v.every((x) => typeof x === 'string') : typeof v === 'string';
      });
    if (!ok) throw new Error('壊れた記録が含まれているため、復元を中止しました（変更はしていません）');
  }
  return b.records;
}

/** ない記録・削除した記録・古い記録だけをバックアップの内容に戻す。端末側が新しい記録は残す */
export async function restore(recs: Rec[]): Promise<number> {
  const out: Rec[] = [];
  for (const r of recs) {
    const cur = records.get(r.id);
    if (cur && !cur.deleted && cur.updatedAt >= r.updatedAt) continue;
    out.push({ ...r, deleted: false, dirty: true, updatedAt: nextStamp(cur?.updatedAt) });
  }
  await save(...out);
  return out.length;
}
