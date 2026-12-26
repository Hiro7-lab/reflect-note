import { describe, expect, it } from 'vitest';
import { extendAlias, mask, organizePrompt, parseHypotheses, parseOrganize, plainInsight, unmask } from '../src/ai';
import { addMonths, dueReports, matchInsight, EMPTY_FILTER, mergeCandidates, monthly, monthRange, stats, toCsv, todayJST, weekRange } from '../src/logic';
import { daysSince } from '../src/backup';
import { parseBackup } from '../src/store';
import { checkConfig } from '../src/sync';
import type { Insight, Memo, Rec } from '../src/types';

let n = 0;
const wrap = <K extends 'memo' | 'insight'>(kind: K, data: unknown) =>
  ({ id: `${kind}${++n}`, kind, data, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deleted: false, dirty: false }) as Rec<K>;
const memo = (p: Partial<Memo> = {}) => wrap('memo', { text: '本文', date: '2026-12-21', people: [], scenes: [], sorted: false, ...p });
const insight = (p: Partial<Insight> = {}) => wrap('insight', {
  memoIds: [], category: 'other_good', text: '話を振る', tags: [], date: '2026-12-21', event: '', emotion: '', thought: '', valueHypothesis: '', practice: '', confirmed: true, source: 'me', ...p,
});
const at = (jst: string) => Date.parse(jst + '+09:00');

describe('日付（日本時間）', () => {
  it('UTCでは前日でも日本の日付になる', () => {
    expect(todayJST(at('2026-12-27T00:30:00'))).toBe('2026-12-27');
    expect(todayJST(at('2026-12-26T23:59:00'))).toBe('2026-12-26');
  });
  it('週は月曜から日曜', () => {
    expect(weekRange('2026-12-27')).toEqual({ start: '2026-12-21', end: '2026-12-27' });
    expect(weekRange('2026-12-28').start).toBe('2026-12-28');
  });
  it('月末と年またぎ', () => {
    expect(monthRange('2028-02-10').end).toBe('2028-02-29');
    expect(addMonths('2026-12-01', 1)).toBe('2027-01-01');
    expect(addMonths('2026-01-01', -1)).toBe('2025-12-01');
  });
});

describe('レポートの補完', () => {
  const ids = (xs: ReturnType<typeof dueReports>) => xs.map((r) => `${r.period} ${r.start}`);
  it('月曜8:00より前は作らず、過ぎたら作る', () => {
    expect(ids(dueReports(['2026-12-22'], () => false, at('2026-12-28T07:59:00')))).toEqual([]);
    expect(ids(dueReports(['2026-12-22'], () => false, at('2026-12-28T08:00:00')))).toEqual(['week 2026-12-21']);
  });
  it('長く開かなくても、記録のある期間を補完し重複しない', () => {
    const now = at('2027-01-20T12:00:00');
    const due = dueReports(['2026-12-22'], () => false, now);
    expect(ids(due)).toEqual(['week 2027-01-11', 'week 2026-12-21', 'month 2026-12-01']);
    expect(dueReports(['2026-12-22'], () => true, now)).toEqual([]);
  });
  it('記録がなければ作らない', () => expect(dueReports([], () => false)).toEqual([]));
});

describe('集計', () => {
  it('未確認の下書きは数えず、期間で絞る', () => {
    const s = stats([memo(), memo({ date: '2026-11-01' })],
      [insight({ tags: ['傾聴', '傾聴', '気遣い'] }), insight({ category: 'self_improve', tags: ['傾聴'] }), insight({ confirmed: false }), insight({ date: '2026-11-01' })],
      weekRange('2026-12-21'));
    expect(s.byCategory).toEqual({ other_good: 1, self_improve: 1, self_good: 0 });
    expect(s.tags[0]).toMatchObject({ tag: '傾聴', other_good: 1, self_improve: 1, total: 2 });
    expect(s.enough).toBe(false);
  });
  it('0件の月も並べる', () => {
    expect(monthly([memo()], 3, '2027-01-05').map((m) => [m.month, m.count])).toEqual([['2026-11-01', 0], ['2026-12-01', 1], ['2027-01-01', 0]]);
  });
  it('検索は元メモの本文と人物も対象にする', () => {
    const m = memo({ text: '５人で食事', people: ['たろう'] }).data;
    expect(matchInsight(insight().data, [m], { ...EMPTY_FILTER, q: '5人' })).toBe(true);
    expect(matchInsight(insight().data, [m], { ...EMPTY_FILTER, person: 'はなこ' })).toBe(false);
  });
  it('統合候補は同じ分類だけ', () => {
    const a = insight({ text: '話していない人に話を振る' }), b = insight({ text: '話していない人にも話を振る' });
    expect(mergeCandidates([a, b])).toHaveLength(1);
    expect(mergeCandidates([a, { ...b, data: { ...b.data, category: 'self_good' } }])).toHaveLength(0);
  });
  it('CSVの引用符と改行を壊さない', () => {
    expect(toCsv([memo({ text: '彼は"はい"と\n言った' })], [])).toContain('"彼は""はい""と\n言った"');
  });
});

describe('仮名化', () => {
  it('長い名前を優先し、往復で元に戻る', () => {
    const a = extendAlias({}, ['ゆう', 'ゆうた']);
    const text = 'ゆうたとゆうが話した';
    expect(mask(text, a)).toBe('人物Bと人物Aが話した');
    expect(unmask(mask(text, a), a)).toBe(text);
  });
  it('既存の割り当てを変えない', () => expect(extendAlias({ 花: '人物A' }, ['太郎', '花'])).toEqual({ 花: '人物A', 太郎: '人物B' }));
  it('27人を超えても重複しない', () => {
    const a = extendAlias({}, Array.from({ length: 40 }, (_, i) => `n${i}`));
    expect(new Set(Object.values(a)).size).toBe(40);
  });
  it('送る文章に登録名が残らない', () => {
    const p = organizePrompt([memo({ text: 'ゆうたが話を振った', people: ['ゆうた'] }).data], { ゆうた: '人物A' });
    expect(p).not.toContain('ゆうた');
    expect(p).toContain('人物Aが話を振った');
  });
});

describe('返答の取り込み', () => {
  const m = memo({ text: 'ゆうたが、話していない人にも話を振っていた。' });
  const alias = { ゆうた: '人物A' };
  const item = { memo: 'M1', category: '他人の良さ', text: '人物Aは話を振る', quote: '話していない人にも話を振っていた', tags: ['気遣い'] };
  it('前後の文章やコードブロックがあっても読み、仮名を戻す', () => {
    const r = parseOrganize('整理しました。\n```json\n' + JSON.stringify({ insights: [item], questions: [{ memo: 'M1', text: 'なぜ？' }] }) + '\n```', [m], alias);
    expect(r.insights[0]).toMatchObject({ text: 'ゆうたは話を振る', confirmed: false, quoteMissing: false, memoIds: [m.id] });
    expect(r.questions).toHaveLength(1);
  });
  it('原文にない引用は印を付ける', () => {
    expect(parseOrganize(JSON.stringify({ insights: [{ ...item, quote: 'とても楽しかった' }] }), [m], alias).insights[0].quoteMissing).toBe(true);
  });
  it('存在しないメモ番号や分類は取り込まない', () => {
    const r = parseOrganize(JSON.stringify({ insights: [item, { ...item, memo: 'M9' }, { ...item, category: '謎' }] }), [m, memo()], alias);
    expect(r.insights).toHaveLength(1);
    expect(r.skipped).toBe(2);
  });
  it('壊れた返答は説明付きで失敗する', () => {
    expect(() => parseOrganize('わかりません', [m], alias)).toThrow('JSONが見つかりません');
    expect(() => parseOrganize('{"insights":[{"a":1}', [m], alias)).toThrow('途中で切れている');
  });
  it('根拠のない仮説は捨てる', () => {
    const i = insight({ memoIds: ['x'] });
    const r = parseHypotheses(JSON.stringify({ hypotheses: [{ text: 'A', evidence: ['K1'], question: '' }, { text: 'B', evidence: ['K7'] }] }), [i], {});
    expect(r).toHaveLength(1);
    expect(r[0].evidence).toEqual([i.id]);
  });
});

describe('設定とバックアップの検査', () => {
  const jwt = (role: string) => `a.${btoa(JSON.stringify({ role }))}.c`;
  it('管理者用の鍵を拒否する', () => {
    expect(() => checkConfig('https://abc.supabase.co', 'sb_secret_x')).toThrow('秘密鍵');
    expect(() => checkConfig('https://abc.supabase.co', jwt('service_role'))).toThrow('秘密鍵');
    expect(checkConfig(' https://abc.supabase.co/ ', jwt('anon')).url).toBe('https://abc.supabase.co');
    expect(() => checkConfig('http://evil.example', 'sb_publishable_x')).toThrow('Project URL');
  });
  it('壊れたバックアップを拒否する', () => {
    expect(() => parseBackup('x')).toThrow('JSON');
    expect(() => parseBackup('{"app":"other"}')).toThrow('Reflect');
    expect(() => parseBackup(JSON.stringify({ app: 'reflect', version: 1, records: [{ ...memo(), data: { text: 1 } }] }))).toThrow('壊れた');
    expect(parseBackup(JSON.stringify({ app: 'reflect', version: 1, records: [memo(), insight()] }))).toHaveLength(2);
  });
});

describe('バックアップの間隔', () => {
  it('月や年をまたいで日数を数える', () => {
    expect(daysSince('2026-12-26', '2026-12-26')).toBe(0);
    expect(daysSince('2026-12-26', '2027-01-02')).toBe(7);
  });
  it('先頭にBOMが付いたファイルも読める', () => {
    expect(parseBackup('\uFEFF{"app":"reflect","version":1,"records":[]}')).toEqual([]);
  });
});

describe('文章のままの返答', () => {
  it('貼り付けた文章を気づきにし、仮名を元に戻す', () => {
    const i = plainInsight(' 人物Aは話を振るのが上手。\n見習いたい。 ', memo(), { ゆうた: '人物A' });
    expect(i.text).toBe('ゆうたは話を振るのが上手。\n見習いたい。');
    expect([i.confirmed, i.unsure]).toEqual([false, true]);
  });
});
