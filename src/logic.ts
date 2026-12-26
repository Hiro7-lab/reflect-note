import { CATEGORIES, CATEGORY_LABEL, type Category, type Insight, type Memo, type Rec, type Report } from './types';

/* ---------- 日付（すべて日本時間） ---------- */
const DAY = 86400000;
const toUtc = (d: string) => Date.parse(d + 'T00:00:00Z');
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const todayJST = (now = Date.now()) => fromUtc(now + 9 * 3600000);
export const addDays = (d: string, n: number) => fromUtc(toUtc(d) + n * DAY);
export const weekStart = (d: string) => addDays(d, -((new Date(toUtc(d)).getUTCDay() + 6) % 7));
export const monthStart = (d: string) => d.slice(0, 7) + '-01';
export function addMonths(first: string, n: number) {
  const t = Number(first.slice(0, 4)) * 12 + Number(first.slice(5, 7)) - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-01`;
}
export interface Range { start: string; end: string }
export const weekRange = (d: string): Range => { const s = weekStart(d); return { start: s, end: addDays(s, 6) }; };
export const monthRange = (d: string): Range => { const s = monthStart(d); return { start: s, end: addDays(addMonths(s, 1), -1) }; };
export const inRange = (d: string, r: Range | null) => !r || (d >= r.start && d <= r.end);
export const shortDate = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
export const longDate = (d: string) => `${Number(d.slice(0, 4))}年${Number(d.slice(5, 7))}月${Number(d.slice(8, 10))}日`;
export const monthLabel = (d: string) => `${Number(d.slice(0, 4))}年${Number(d.slice(5, 7))}月`;

/* ---------- レポートの予定と補完 ---------- */
export const reportId = (period: Report['period'], start: string) => `report-${period}-${start}`;
export const reportTitle = (r: Report) =>
  r.period === 'month' ? `${monthLabel(r.start)}の月次レポート` : `${shortDate(r.start)}〜${shortDate(r.end)}の週次レポート`;

/**
 * 作成予定時刻（週次=月曜8:00、月次=1日8:00）を過ぎた期間のうち、まだ無いレポートを返す。
 * 直前の期間は記録がなくても作り、それより前は記録がある期間だけ補完する。
 */
export function dueReports(memoDates: string[], exists: (id: string) => boolean, now = Date.now()): Report[] {
  if (!memoDates.length) return [];
  const basis = todayJST(now - 8 * 3600000); // 8:00 までは前日扱い
  const first = memoDates.reduce((a, b) => (a < b ? a : b));
  const out: Report[] = [];
  const walk = (period: Report['period'], range: (d: string) => Range) => {
    let r = range(addDays(range(basis).start, -1));
    for (let latest = true; r.end >= first; latest = false, r = range(addDays(r.start, -1))) {
      if (!exists(reportId(period, r.start)) && (latest || memoDates.some((d) => inRange(d, r)))) out.push({ period, ...r, aiText: '' });
    }
  };
  walk('week', weekRange);
  walk('month', monthRange);
  return out;
}

/* ---------- 集計 ---------- */
export type Counts = Record<Category, number>;
const zero = (): Counts => ({ other_good: 0, self_improve: 0, self_good: 0 });
export const MIN_MEMOS = 3;

export function stats(memos: Rec<'memo'>[], insights: Rec<'insight'>[], range: Range | null) {
  const ms = memos.filter((m) => inRange(m.data.date, range));
  const is = insights.filter((i) => i.data.confirmed && inRange(i.data.date, range));
  const byCategory = zero();
  const tagMap = new Map<string, Counts>();
  for (const i of is) {
    byCategory[i.data.category]++;
    for (const t of new Set(i.data.tags)) {
      const c = tagMap.get(t) ?? zero();
      c[i.data.category]++;
      tagMap.set(t, c);
    }
  }
  const total = (c: Counts) => CATEGORIES.reduce((s, k) => s + c[k], 0);
  const tags = [...tagMap].map(([tag, c]) => ({ tag, ...c, total: total(c) })).sort((a, b) => b.total - a.total || a.tag.localeCompare(b.tag));
  const sceneMap = new Map<string, number>();
  for (const m of ms) for (const s of new Set(m.data.scenes)) sceneMap.set(s, (sceneMap.get(s) ?? 0) + 1);
  const scenes = [...sceneMap].map(([scene, count]) => ({ scene, count })).sort((a, b) => b.count - a.count);
  return { memos: ms, insights: is, byCategory, tags, scenes, enough: ms.length >= MIN_MEMOS };
}
export type Stats = ReturnType<typeof stats>;

/** 直近 n か月の月別メモ数（0件の月も含む） */
export function monthly(memos: Rec<'memo'>[], n = 6, today = todayJST()) {
  const last = monthStart(today);
  return Array.from({ length: n }, (_, k) => addMonths(last, k - n + 1)).map((m) => ({
    month: m, count: memos.filter((x) => monthStart(x.data.date) === m).length,
  }));
}

/* ---------- 検索・類似 ---------- */
export const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

export interface Filter { category: Category | ''; tag: string; person: string; from: string; to: string; q: string }
export const EMPTY_FILTER: Filter = { category: '', tag: '', person: '', from: '', to: '', q: '' };

const dateOk = (d: string, f: Filter) => (!f.from || d >= f.from) && (!f.to || d <= f.to);

export function matchInsight(i: Insight, sources: Memo[], f: Filter): boolean {
  if (f.category && i.category !== f.category) return false;
  if (f.tag && !i.tags.includes(f.tag)) return false;
  if (f.person && !sources.some((m) => m.people.includes(f.person))) return false;
  if (!dateOk(i.date, f)) return false;
  const q = norm(f.q);
  return !q || norm([i.text, i.event, i.emotion, i.thought, i.practice, ...i.tags, ...sources.flatMap((m) => [m.text, ...m.people, ...m.scenes])].join('\n')).includes(q);
}

export function matchMemo(m: Memo, f: Filter): boolean {
  if (f.person && !m.people.includes(f.person)) return false;
  if (!dateOk(m.date, f)) return false;
  const q = norm(f.q);
  return !q || norm([m.text, ...m.people, ...m.scenes].join('\n')).includes(q);
}

export function similarity(a: string, b: string): number {
  const grams = (s: string) => {
    const t = norm(s).replace(/[、。,.!?！？「」]/g, '');
    return new Set(Array.from({ length: Math.max(0, t.length - 1) }, (_, i) => t.slice(i, i + 2)));
  };
  const x = grams(a), y = grams(b);
  if (!x.size || !y.size) return 0;
  let hit = 0;
  for (const g of x) if (y.has(g)) hit++;
  return (2 * hit) / (x.size + y.size);
}

/** 同じ分類で文が似ている組。似ている順 */
export function mergeCandidates(insights: Rec<'insight'>[], threshold = 0.5) {
  const is = insights.filter((i) => i.data.confirmed);
  const out: { a: Rec<'insight'>; b: Rec<'insight'>; score: number }[] = [];
  for (let i = 0; i < is.length; i++) for (let j = i + 1; j < is.length; j++) {
    if (is[i].data.category !== is[j].data.category) continue;
    const score = similarity(is[i].data.text, is[j].data.text);
    if (score >= threshold) out.push({ a: is[i], b: is[j], score });
  }
  return out.sort((p, q) => q.score - p.score);
}

/* ---------- CSV ---------- */
const cell = (v: string) => `"${v.replace(/"/g, '""')}"`;
export function toCsv(memos: Rec<'memo'>[], insights: Rec<'insight'>[]): string {
  const memo = new Map(memos.map((m) => [m.id, m.data]));
  const rows = [['種類', '日付', '分類', '内容', 'タグ', '人物', '場面', '出来事', '感情', '考え', '確認状態', '元メモ']];
  for (const m of memos) rows.push(['メモ', m.data.date, '', m.data.text, '', m.data.people.join('・'), m.data.scenes.join('・'), '', '', '', '', '']);
  for (const { data: i } of insights) {
    const src = i.memoIds.flatMap((id) => memo.get(id) ?? []);
    const uniq = (f: (m: Memo) => string[]) => [...new Set(src.flatMap(f))].join('・');
    rows.push(['気づき', i.date, CATEGORY_LABEL[i.category], i.text, i.tags.join('・'), uniq((m) => m.people), uniq((m) => m.scenes),
      i.event, i.emotion, i.thought, i.confirmed ? '確認済み' : '確認待ち', src.map((m) => m.text).join('\n---\n')]);
  }
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}
