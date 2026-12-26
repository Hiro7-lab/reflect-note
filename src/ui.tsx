import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { extendAlias, type Alias } from './ai';
import { norm, shortDate } from './logic';
import { edited, get, list, make, save } from './store';
import { CATEGORIES, CATEGORY_LABEL, type Category, type Insight, type Job, type Rec } from './types';

/* ---------- 端末内の小さな設定 ---------- */
export function loadLS<T>(key: string, fallback: T): T {
  try { return (JSON.parse(localStorage.getItem('reflect.' + key) ?? 'null') as T) ?? fallback; } catch { return fallback; }
}
export function saveLS(key: string, v: unknown) {
  if (v === null) localStorage.removeItem('reflect.' + key);
  else localStorage.setItem('reflect.' + key, JSON.stringify(v));
}

/** 登録済みの人物すべてに仮名を割り当てて返す（割り当ては端末内だけに保存） */
export function currentAlias(): Alias {
  const saved = loadLS<Alias>('alias', {});
  const next = extendAlias(saved, list('memo').reverse().flatMap((m) => m.data.people));
  if (Object.keys(next).length !== Object.keys(saved).length) saveLS('alias', next);
  return next;
}

/* ---------- 画面遷移 ---------- */
export type Tab = 'home' | 'notes' | 'record' | 'analysis' | 'coach' | 'backup';
export type SheetState =
  | { type: 'memo'; id: string }
  | { type: 'insight'; id: string }
  | { type: 'newInsight'; memoId: string }
  | { type: 'review' }
  | { type: 'merge' }
  | { type: 'evidence'; title: string; ids: string[] }
  | { type: 'report'; id: string }
  | { type: 'reports' }
  | { type: 'chat'; id: string }
  | { type: 'job' }
  | { type: 'settings' };

export interface Nav {
  tab(t: Tab): void;
  open(s: SheetState): void;
  back(): void;
  job: Job | null;
  startJob(j: Job): void;
  endJob(): void;
  toast(msg: string): void;
}
export const NavContext = createContext<Nav>(null!);
export const useNav = () => useContext(NavContext);

/** 未保存の入力があるとき、閉じる前に確認する */
export const unsaved = { current: false };
export function useUnsaved(dirty: boolean) {
  useEffect(() => { unsaved.current = dirty; return () => { unsaved.current = false; }; }, [dirty]);
}

/** 保存処理。失敗したら必ず画面に出す */
export function useRun() {
  const nav = useNav();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try { await fn(); } catch (e) { nav.toast('エラー: ' + (e instanceof Error ? e.message : String(e))); }
    finally { lock.current = false; setBusy(false); }
  };
  return [run, busy] as const;
}

/* ---------- 部品 ---------- */
export function Sheet({ title, children, onBack }: { title: string; children: ReactNode; onBack: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // 表示と同時に移す。遅れると、開いてすぐ始めた入力から焦点を奪ってしまう
  useLayoutEffect(() => { ref.current?.focus(); }, []);
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
      <header className="sheet-head">
        <button className="back" onClick={onBack} aria-label="戻る">‹ 戻る</button>
        <h1>{title}</h1>
      </header>
      <div className="sheet-body">{children}</div>
    </div>
  );
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section><div className="sec-head"><h2>{title}</h2>{action}</div>{children}</section>;
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

export function Chips({ options, value, onToggle, label }: { options: string[]; value: string[]; onToggle: (v: string) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => <button type="button" key={o} className="chip" aria-pressed={value.includes(o)} onClick={() => onToggle(o)}>{o}</button>)}
    </div>
  );
}
export const toggled = (xs: string[], x: string) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

/** 候補から選ぶか、新しく入力して追加する */
export function ChipPicker({ label, options, value, onChange, placeholder }: { label: string; options: string[]; value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim();
    if (t && !value.includes(t)) onChange([...value, t]);
    setText('');
  };
  return (
    <div className="field">
      <span className="label">{label}</span>
      <Chips label={label} options={[...new Set([...options, ...value])]} value={value} onToggle={(o) => onChange(toggled(value, o))} />
      <div className="add-row">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={placeholder} maxLength={30}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } }} />
        <button type="button" className="sub" onClick={add} disabled={!text.trim()}>追加</button>
      </div>
    </div>
  );
}

export function TextField({ label, value, onChange, rows = 2, hint }: { label: string; value: string; onChange: (v: string) => void; rows?: number; hint?: string }) {
  return (
    <label className="field"><span className="label">{label}</span>
      <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export const CatMark = ({ c }: { c: Category }) => <span className={`cat ${c}`}><i aria-hidden="true" />{CATEGORY_LABEL[c]}</span>;

export function InsightCard({ rec }: { rec: Rec<'insight'> }) {
  const nav = useNav();
  const i = rec.data;
  return (
    <button className={`card insight ${i.category}`} onClick={() => nav.open({ type: 'insight', id: rec.id })}>
      <span className="card-top"><CatMark c={i.category} /><span className="date">{shortDate(i.date)}</span></span>
      <span className="card-text">{i.text}</span>
      {(i.tags.length > 0 || !i.confirmed || isVerbatim(i)) && <span className="tags">{!i.confirmed && <b className="wait">確認待ち</b>}{isVerbatim(i) && <span>原文のまま</span>}{i.tags.map((t) => <span key={t}>#{t}</span>)}</span>}
    </button>
  );
}

export function MemoCard({ rec }: { rec: Rec<'memo'> }) {
  const nav = useNav();
  const m = rec.data;
  return (
    <button className="card memo" onClick={() => nav.open({ type: 'memo', id: rec.id })}>
      <span className="card-top"><span className="meta">{[...m.people, ...m.scenes].join('・') || 'メモ'}</span><span className="date">{shortDate(m.date)}</span></span>
      <span className="card-text clamp">{m.text}</span>
      {!m.sorted && <span className="tags"><b className="wait">未整理</b></span>}
    </button>
  );
}

export const memosOf = (ids: string[]) => ids.flatMap((id) => get('memo', id) ?? []);

/** 端末内AIが原文の文をそのまま入れた気づきか（本人が書いたもの・書き直したものは含まない） */
export const isVerbatim = (i: Insight) => i.source === 'ai' && memosOf(i.memoIds).some((m) => norm(m.data.text).includes(norm(i.text)));

/** 気づきと見分けられるよう、原文は見出しと枠を付けて別に見せる */
export function OriginalMemo({ ids }: { ids: string[] }) {
  return memosOf(ids).map((m) => (
    <div className="source" key={m.id}><b>原文メモ（{shortDate(m.data.date)}）</b><p>{m.data.text}</p></div>
  ));
}

/** 原文をそのまま確定済みの気づきにする。分類を選ぶだけで済み、原文メモは残る */
export function DirectInsight({ memo }: { memo: Rec<'memo'> }) {
  const nav = useNav();
  const [open, setOpen] = useState(false);
  const [run, busy] = useRun();
  const { text, date } = memo.data;
  if (list('insight').some((i) => i.data.memoIds.includes(memo.id) && i.data.text === text)) return null;
  if (!open) return <button className="sub" onClick={() => setOpen(true)}>このまま気づきにする</button>;
  const add = (category: Category) => run(async () => {
    await save(make('insight', {
      memoIds: [memo.id], category, text, tags: [], date, event: '', emotion: '', thought: '', valueHypothesis: '', practice: '', confirmed: true, source: 'me',
    }), edited(memo, { sorted: true }));
    nav.toast('気づきに追加しました。原文メモも残っています');
  });
  return (
    <div className="direct">
      <p>分類を選ぶと、原文がそのまま気づきになります。</p>
      <div className="chips" role="group" aria-label="気づきの分類">
        {CATEGORIES.map((c) => <button key={c} className="chip" disabled={busy} onClick={() => void add(c)}>{CATEGORY_LABEL[c]}</button>)}
      </div>
      <button className="link" onClick={() => setOpen(false)}>やめる</button>
    </div>
  );
}
