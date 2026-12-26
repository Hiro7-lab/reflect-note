/** Supabase Free との同期。未設定でも端末内の記録はすべて動く */
import { useSyncExternalStore } from 'react';
import { allRecords, dirtyRecords, getRaw, setLocalChangeHandler, writeRaw } from './store';
import type { Kind, Rec } from './types';

interface Config { url: string; key: string }
interface Session { access: string; refresh: string; expiresAt: number; userId: string; email: string }
export interface SyncState { status: 'off' | 'idle' | 'syncing' | 'offline' | 'error' | 'login'; error: string; lastAt: string }

const LS = { config: 'reflect.cloud', session: 'reflect.session', cursor: 'reflect.cursor', lastUser: 'reflect.lastUser', lastAt: 'reflect.lastSync' };
const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: unknown) => (v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)));

let state: SyncState = { status: 'off', error: '', lastAt: '' };
const subs = new Set<() => void>();
function set(p: Partial<SyncState>) { state = { ...state, ...p }; subs.forEach((s) => s()); }
export const useSync = () => useSyncExternalStore((l) => { subs.add(l); return () => { subs.delete(l); }; }, () => state);

export const cloudConfig = () => read<Config>(LS.config);
export const cloudEmail = () => read<Session>(LS.session)?.email ?? '';
export const signedIn = () => !!read<Session>(LS.session);

/** 管理者用の鍵はRLSを無視できるため、スマホには置かせない */
export function checkConfig(url: string, key: string): Config {
  const u = url.trim().replace(/\/+$/, ''), k = key.trim();
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(u)) throw new Error('Project URLは https://xxxx.supabase.co の形で入力してください');
  let role = '';
  try { role = JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch { /* 新形式の鍵 */ }
  if (k.startsWith('sb_secret_') || role === 'service_role') throw new Error('これは管理者用の秘密鍵です。Publishable key（またはanon key）を入力してください');
  if (!k.startsWith('sb_publishable_') && role !== 'anon') throw new Error('Publishable key（またはanon key）を入力してください');
  return { url: u, key: k };
}

class AuthError extends Error {}

async function auth(cfg: Config, grant: 'password' | 'refresh_token', body: object): Promise<Session> {
  const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new AuthError('ログインできませんでした。メールアドレスとパスワードを確認してください');
  if (!res.ok) throw new Error(`認証サーバーのエラー（${res.status}）`);
  const j = await res.json();
  return { access: j.access_token, refresh: j.refresh_token, expiresAt: Date.now() + j.expires_in * 1000, userId: j.user.id, email: j.user.email ?? '' };
}

export async function signIn(url: string, key: string, email: string, password: string) {
  const cfg = checkConfig(url, key);
  const s = await auth(cfg, 'password', { email: email.trim(), password }).catch((e) => {
    throw e instanceof TypeError ? new Error('クラウドに接続できません。Project URLと通信状態を確認してください') : e;
  });
  const who = `${cfg.url}|${s.userId}`;
  if (read<string>(LS.lastUser) !== who) {
    // 初めての接続先には端末内の記録をすべて送る
    write(LS.cursor, null);
    await writeRaw(allRecords().filter((r) => !r.dirty).map((r) => ({ ...r, dirty: true })));
  }
  write(LS.config, cfg); write(LS.session, s); write(LS.lastUser, who);
  await syncNow();
}

export function signOut() {
  write(LS.session, null);
  set({ status: 'off', error: '' });
}

async function request(cfg: Config, path: string, init: RequestInit = {}): Promise<Response> {
  const call = (s: Session) => fetch(`${cfg.url}/rest/v1/${path}`, {
    ...init, headers: { apikey: cfg.key, Authorization: `Bearer ${s.access}`, 'Content-Type': 'application/json', ...init.headers },
  });
  const renew = async (s: Session) => { const n = await auth(cfg, 'refresh_token', { refresh_token: s.refresh }); write(LS.session, n); return n; };
  let s = read<Session>(LS.session);
  if (!s) throw new AuthError('ログインが必要です');
  if (s.expiresAt - Date.now() < 60000) s = await renew(s);
  let res = await call(s);
  if (res.status === 401) res = await call(await renew(s));
  if (res.status === 401) throw new AuthError('ログインの期限が切れました');
  if (res.status === 404) throw new Error('クラウドに records 表がありません。schema.sql を実行してください');
  if (!res.ok) throw new Error(`クラウドのエラー（${res.status}）。無料枠の休止中なら、Supabaseの管理画面で再開してください`);
  return res;
}

interface Row { id: string; kind: Kind; data: Rec['data']; created_at: string; updated_at: string; deleted: boolean; server_at: string }
const PAGE = 500;

async function pull(cfg: Config) {
  const from = read<string>(LS.cursor);
  let last = from;
  for (let offset = 0; ; offset += PAGE) {
    const q = new URLSearchParams({ select: 'id,kind,data,created_at,updated_at,deleted,server_at', order: 'server_at.asc,id.asc', limit: String(PAGE), offset: String(offset) });
    if (from) q.set('server_at', `gte.${from}`);
    const rows: Row[] = await (await request(cfg, `records?${q}`)).json();
    const fresh: Rec[] = [];
    for (const r of rows) {
      const updatedAt = new Date(r.updated_at).toISOString();
      const cur = getRaw(r.id);
      if (!cur || cur.updatedAt < updatedAt) fresh.push({ id: r.id, kind: r.kind, data: r.data, createdAt: new Date(r.created_at).toISOString(), updatedAt, deleted: r.deleted, dirty: false });
      last = r.server_at;
    }
    await writeRaw(fresh);
    if (rows.length < PAGE) break;
  }
  if (last) write(LS.cursor, last);
}

async function push(cfg: Config) {
  const dirty = dirtyRecords();
  const userId = read<Session>(LS.session)!.userId;
  for (let i = 0; i < dirty.length; i += 200) {
    const part = dirty.slice(i, i + 200);
    await request(cfg, 'records?on_conflict=user_id,id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(part.map((r) => ({ user_id: userId, id: r.id, kind: r.kind, data: r.data, created_at: r.createdAt, updated_at: r.updatedAt, deleted: r.deleted }))),
    });
    // 送信中に編集された記録は未送信のまま残す
    await writeRaw(part.filter((r) => getRaw(r.id)?.updatedAt === r.updatedAt).map((r) => ({ ...r, dirty: false })));
  }
}

let running: Promise<void> | null = null;
let again = false;

export function syncNow(): Promise<void> {
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      const cfg = cloudConfig();
      if (!cfg || !signedIn()) { set({ status: cfg && read(LS.lastUser) ? 'login' : 'off' }); return; }
      if (!navigator.onLine) { set({ status: 'offline' }); return; }
      set({ status: 'syncing', error: '' });
      try {
        await pull(cfg);
        await push(cfg);
        const lastAt = new Date().toISOString();
        write(LS.lastAt, lastAt);
        set({ status: 'idle', lastAt });
      } catch (e) {
        if (e instanceof AuthError) { write(LS.session, null); set({ status: 'login', error: 'もう一度ログインしてください' }); }
        else if (e instanceof TypeError) set({ status: 'offline', error: 'クラウドに接続できません' });
        else set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
        return;
      }
    } while (again);
  })().finally(() => { running = null; });
  return running;
}

let timer = 0;
export function startSync() {
  set({ lastAt: read<string>(LS.lastAt) ?? '' });
  setLocalChangeHandler(() => { clearTimeout(timer); timer = window.setTimeout(syncNow, 1500); });
  window.addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => void syncNow());
  return syncNow();
}
