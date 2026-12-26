import { useState } from 'react';
import { BackupCard } from './backup';
import { CategoryDonut, MonthColumns, SceneBars, TagCompare } from './charts';
import {
  addDays, addMonths, EMPTY_FILTER, inRange, longDate, matchInsight, matchMemo, mergeCandidates, monthLabel, monthly, monthRange,
  reportTitle, shortDate, stats, todayJST, weekRange, type Filter, type Range,
} from './logic';
import { edited, get, list, make, remove, removeConversation, save, useStore } from './store';
import { useSync } from './sync';
import {
  CATEGORIES, CATEGORY_LABEL, DEFAULT_TAGS, RELATION_SCENES, SIZE_SCENES, STATUS_LABEL, type Hypothesis, type Memo, type Rec,
} from './types';
import {
  ChipPicker, Chips, DirectInsight, Empty, InsightCard, loadLS, MemoCard, memosOf, saveLS, Section, useNav, useRun,
} from './ui';

export const allPeople = () => [...new Set(list('memo').flatMap((m) => m.data.people))];
export const allTags = () => [...new Set([...DEFAULT_TAGS, ...list('insight').flatMap((i) => i.data.tags)])];
const unsorted = () => list('memo').filter((m) => !m.data.sorted);
const BATCH = 5;

/* ================= ホーム ================= */
export function Home() {
  useStore();
  const nav = useNav();
  const sync = useSync();
  const drafts = list('insight').filter((i) => !i.data.confirmed);
  const recent = list('insight').filter((i) => i.data.confirmed).slice(0, 4);
  const questions = list('question').filter((q) => !q.data.answer);
  const actions = list('action').filter((a) => !a.data.done);
  const report = list('report').sort((a, b) => b.data.end.localeCompare(a.data.end))[0];
  const rest = unsorted();
  const syncLabel = { off: 'この端末に保存中', idle: 'クラウドに保存済み', syncing: '同期しています…', offline: 'オフライン（端末に保存済み）', error: '同期エラー（端末に保存済み）', login: 'クラウドに未ログイン（端末に保存済み）' }[sync.status];
  return (
    <main>
      <header className="top">
        <div><p className="brand">Reflect.</p><p className="today">{longDate(todayJST())}</p></div>
        <button className="sub" onClick={() => nav.open({ type: 'settings' })}>設定</button>
      </header>
      <p className={`sync ${sync.status}`}>{syncLabel}</p>

      <button className="hero" onClick={() => nav.tab('record')}><b>気づきを記録する</b><span>今日の会話で、心に残ったことは？</span></button>

      {nav.job && <button className="notice" onClick={() => nav.open({ type: 'job' })}><b>途中のAI作業があります</b><span>続きを開く ›</span></button>}
      {drafts.length > 0 && <button className="notice" onClick={() => nav.open({ type: 'review' })}><b>確認待ちの気づき {drafts.length}件</b><span>内容を確かめて確定する ›</span></button>}
      {rest.length > 0 && !nav.job && (
        <button className="notice plain" onClick={() => nav.startJob({ type: 'organize', memoIds: rest.slice(-BATCH).map((m) => m.id) })}>
          <b>未整理のメモ {rest.length}件</b><span>AIで整理する{rest.length > BATCH ? `（古い順に${BATCH}件ずつ）` : ''} ›</span>
        </button>
      )}

      <BackupCard />

      {questions.length > 0 && <Section title="考えを深める質問">{questions.slice(0, 3).map((q) => <QuestionCard key={q.id} rec={q} />)}</Section>}
      {actions.length > 0 && <Section title="試してみること">{actions.slice(0, 3).map((a) => <ActionCard key={a.id} rec={a} />)}</Section>}

      <Section title="最近の気づき">
        {recent.length ? recent.map((r) => <InsightCard key={r.id} rec={r} />) : <Empty>まだ気づきがありません。まずは一言、メモを書いてみましょう。</Empty>}
      </Section>
      <Section title="最新レポート" action={report && <button className="link" onClick={() => nav.open({ type: 'reports' })}>すべて見る</button>}>
        {report ? <ReportCard rec={report} /> : <Empty>週次は毎週月曜、月次は毎月1日の8:00以降にアプリを開くと作られます。</Empty>}
      </Section>
    </main>
  );
}

export function ReportCard({ rec }: { rec: Rec<'report'> }) {
  const nav = useNav();
  const s = stats(list('memo'), list('insight'), rec.data);
  return (
    <button className="card" onClick={() => nav.open({ type: 'report', id: rec.id })}>
      <span className="card-text">{reportTitle(rec.data)}</span>
      <span className="tags">{!s.enough && <b className="wait">データ不足</b>}<span>メモ{s.memos.length}件・気づき{s.insights.length}件</span><span>{rec.data.aiText ? 'AIの文章あり' : '集計のみ'}</span></span>
    </button>
  );
}

export function QuestionCard({ rec }: { rec: Rec<'question'> }) {
  const [text, setText] = useState(rec.data.answer);
  const [open, setOpen] = useState(false);
  const [run, busy] = useRun();
  return (
    <div className="card question">
      <p className="card-text">{rec.data.text}</p>
      {rec.data.answer && !open && <p className="answer">{rec.data.answer}</p>}
      {open ? (
        <>
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-label="質問への回答" autoFocus />
          <div className="row">
            <button className="main" disabled={busy || !text.trim()} onClick={() => run(async () => { await save(edited(rec, { answer: text.trim() })); setOpen(false); })}>回答を保存</button>
            <button className="sub" onClick={() => { setText(rec.data.answer); setOpen(false); }}>やめる</button>
          </div>
        </>
      ) : (
        <div className="row">
          <button className="sub" onClick={() => setOpen(true)}>{rec.data.answer ? '回答を直す' : '答える'}</button>
          <button className="link" onClick={() => { if (confirm('この質問を削除しますか？')) void run(() => remove(rec.id)); }}>削除</button>
        </div>
      )}
    </div>
  );
}

export function ActionCard({ rec }: { rec: Rec<'action'> }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(rec.data.result);
  const [run, busy] = useRun();
  const a = rec.data;
  return (
    <div className="card action">
      <p className="card-text">{a.text}</p>
      {a.done && !open && <p className="answer">{a.doneDate && shortDate(a.doneDate) + ' '}{a.result || '実践した'}</p>}
      {open ? (
        <>
          <textarea rows={2} value={result} onChange={(e) => setResult(e.target.value)} placeholder="やってみてどうだった？（任意）" aria-label="実践の結果" />
          <div className="row">
            <button className="main" disabled={busy} onClick={() => run(async () => { await save(edited(rec, { done: true, result: result.trim(), doneDate: a.doneDate ?? todayJST() })); setOpen(false); })}>結果を保存</button>
            <button className="sub" onClick={() => setOpen(false)}>やめる</button>
          </div>
        </>
      ) : (
        <div className="row">
          <button className="sub" onClick={() => setOpen(true)}>{a.done ? '結果を直す' : 'やってみた'}</button>
          <button className="link" onClick={() => { if (confirm('この行動を削除しますか？')) void run(() => remove(rec.id)); }}>削除</button>
        </div>
      )}
    </div>
  );
}

/* ================= 記録 ================= */
export type MemoForm = Pick<Memo, 'text' | 'date' | 'people' | 'scenes'>;
const blank = (): MemoForm => ({ text: '', date: todayJST(), people: [], scenes: [] });

export function MemoFields({ value, onChange }: { value: MemoForm; onChange: (v: MemoForm) => void }) {
  const set = (p: Partial<MemoForm>) => onChange({ ...value, ...p });
  const used = list('memo').flatMap((m) => m.data.scenes);
  return (
    <>
      <label className="field"><span className="label">できごと・感じたこと</span>
        <textarea rows={8} value={value.text} onChange={(e) => set({ text: e.target.value })}
          placeholder="例：5人で食事をしたとき、友達があまり話していない人にも話を振っていた。" />
        <span className="hint">キーボードのマイクボタンで音声入力もできます。</span>
      </label>
      <label className="field"><span className="label">日付</span>
        <input type="date" value={value.date} max={todayJST()} onChange={(e) => e.target.value && set({ date: e.target.value })} /></label>
      <ChipPicker label="人物（任意・ニックネーム）" options={allPeople()} value={value.people} onChange={(people) => set({ people })} placeholder="ニックネームを追加" />
      <ChipPicker label="場面（任意）" options={[...SIZE_SCENES, ...RELATION_SCENES, ...used]} value={value.scenes} onChange={(scenes) => set({ scenes })} placeholder="場面を追加" />
    </>
  );
}

export function RecordTab() {
  useStore();
  const nav = useNav();
  const [form, setForm] = useState<MemoForm>(() => {
    const draft = loadLS<Partial<MemoForm>>('draft', {});
    return draft.text ? { ...blank(), ...draft } : blank();
  });
  const [saved, setSaved] = useState<string | null>(null);
  const [run, busy] = useRun();
  const update = (f: MemoForm) => { setForm(f); saveLS('draft', f); setSaved(null); };
  const submit = () => run(async () => {
    const rec = make('memo', { ...form, text: form.text.trim(), sorted: false });
    await save(rec);
    saveLS('draft', null);
    setForm(blank());
    setSaved(rec.id);
    scrollTo(0, 0);
  });
  const memo = saved && get('memo', saved);
  return (
    <main>
      <h1>記録</h1>
      {memo && (
        <div className="saved" role="status">
          <b>原文を保存しました</b>
          <div className="row wrap">
            <button className="main" onClick={() => nav.startJob({ type: 'organize', memoIds: [memo.id] })}>AIで整理する</button>
            <button className="sub" onClick={() => nav.open({ type: 'newInsight', memoId: memo.id })}>自分で整理する</button>
            <DirectInsight key={memo.id} memo={memo} />
          </div>
        </div>
      )}
      <MemoFields value={form} onChange={update} />
      <button className="main wide" disabled={busy || !form.text.trim()} onClick={submit}>保存する</button>
    </main>
  );
}

/* ================= ノート ================= */
export function Notes() {
  useStore();
  const nav = useNav();
  const [mode, setMode] = useState<'insight' | 'memo'>('insight');
  const [f, setF] = useState<Filter>(EMPTY_FILTER);
  const [more, setMore] = useState(false);
  const [limit, setLimit] = useState(50);
  const set = (p: Partial<Filter>) => { setF({ ...f, ...p }); setLimit(50); };
  const byDate = <T extends { data: { date: string } }>(xs: T[]) => xs.sort((a, b) => b.data.date.localeCompare(a.data.date));
  const insights = byDate(list('insight').filter((i) => matchInsight(i.data, memosOf(i.data.memoIds).map((m) => m.data), f)));
  const memos = byDate(list('memo').filter((m) => matchMemo(m.data, f)));
  const n = mode === 'insight' ? insights.length : memos.length;
  const merges = mergeCandidates(list('insight')).length;
  const extra = [f.tag, f.person, f.from, f.to].filter(Boolean).length;
  const people = allPeople();
  return (
    <main>
      <h1>ノート</h1>
      <div className="seg" role="group" aria-label="表示の切り替え">
        <button aria-pressed={mode === 'insight'} onClick={() => setMode('insight')}>気づき</button>
        <button aria-pressed={mode === 'memo'} onClick={() => setMode('memo')}>原文メモ</button>
      </div>
      <input type="search" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="キーワードで検索" aria-label="キーワードで検索" />
      {mode === 'insight' && <Chips label="分類" options={CATEGORIES.map((c) => CATEGORY_LABEL[c])} value={f.category ? [CATEGORY_LABEL[f.category]] : []}
        onToggle={(l) => { const c = CATEGORIES.find((x) => CATEGORY_LABEL[x] === l)!; set({ category: f.category === c ? '' : c }); }} />}
      <button className="link" aria-expanded={more} onClick={() => setMore(!more)}>くわしく絞り込む{extra ? `（${extra}）` : ''}</button>
      {more && (
        <div className="filters">
          {mode === 'insight' && <label>タグ<select value={f.tag} onChange={(e) => set({ tag: e.target.value })}><option value="">すべて</option>{allTags().map((t) => <option key={t}>{t}</option>)}</select></label>}
          <label>人物<select value={f.person} onChange={(e) => set({ person: e.target.value })}><option value="">すべて</option>{people.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label>開始日<input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} /></label>
          <label>終了日<input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} /></label>
          <button className="sub" onClick={() => setF(EMPTY_FILTER)}>条件を消す</button>
        </div>
      )}
      {mode === 'insight' && merges > 0 && <button className="notice plain" onClick={() => nav.open({ type: 'merge' })}><b>似ている気づき {merges}組</b><span>まとめるか確認する ›</span></button>}
      <p className="count">{n}件</p>
      {mode === 'insight' ? insights.slice(0, limit).map((r) => <InsightCard key={r.id} rec={r} />) : memos.slice(0, limit).map((r) => <MemoCard key={r.id} rec={r} />)}
      {!n && <Empty>当てはまる記録がありません。</Empty>}
      {n > limit && <button className="sub wide" onClick={() => setLimit(limit + 50)}>さらに表示</button>}
    </main>
  );
}

/* ================= 分析 ================= */
export function Analysis() {
  useStore();
  const nav = useNav();
  const [unit, setUnit] = useState<'week' | 'month' | 'all'>('month');
  const [base, setBase] = useState(todayJST());
  const range: Range | null = unit === 'all' ? null : unit === 'week' ? weekRange(base) : monthRange(base);
  const memos = list('memo'), insights = list('insight');
  const s = stats(memos, insights, range);
  const move = (n: number) => setBase(unit === 'week' ? addDays(base, n * 7) : addMonths(monthRange(base).start, n));
  const label = !range ? '全期間' : unit === 'week' ? `${shortDate(range.start)}〜${shortDate(range.end)}` : monthLabel(range.start);
  const show = (title: string, xs: Rec[]) => nav.open({ type: 'evidence', title, ids: xs.map((x) => x.id) });
  const compare = s.tags.filter((t) => t.other_good || t.self_improve);
  const shared = s.tags.filter((t) => t.other_good && t.self_improve);
  const hyps = list('hypothesis').filter((h) => !range || h.data.evidence.some((e) => { const i = get('insight', e); return i && inRange(i.data.date, range); }));
  const live = hyps.filter((h) => h.data.status !== 'denied'), denied = hyps.filter((h) => h.data.status === 'denied');
  const feelings = s.insights.filter((i) => i.data.event || i.data.emotion || i.data.thought);
  const done = list('action').filter((a) => a.data.done && inRange(a.data.doneDate ?? '', range));
  const answered = list('question').filter((q) => q.data.answer && (!range || memosOf(q.data.memoIds).some((m) => inRange(m.data.date, range))));
  return (
    <main>
      <h1>分析</h1>
      <div className="seg" role="group" aria-label="期間">
        {([['week', '週'], ['month', '月'], ['all', '全期間']] as const).map(([u, l]) => <button key={u} aria-pressed={unit === u} onClick={() => { setUnit(u); setBase(todayJST()); }}>{l}</button>)}
      </div>
      {range ? (
        <div className="period"><button onClick={() => move(-1)} aria-label="前の期間">‹</button><b>{label}</b><button onClick={() => move(1)} disabled={range.end >= todayJST()} aria-label="次の期間">›</button></div>
      ) : <p className="period"><b>{label}</b></p>}
      <p className="count">メモ{s.memos.length}件・確認済みの気づき{s.insights.length}件</p>
      {!s.enough && <p className="lack"><b>データ不足</b>　この期間はメモが3件未満のため、傾向は読み取れません。</p>}

      {s.insights.length > 0 && <Section title="気づきの内訳"><div className="panel">
        <CategoryDonut counts={s.byCategory} onPick={(c) => show(CATEGORY_LABEL[c], s.insights.filter((i) => i.data.category === c))} />
      </div></Section>}

      {compare.length > 0 && <Section title="価値観と問題意識の比較"><div className="panel">
        <TagCompare tags={compare.slice(0, 8)} onPick={(t) => show('#' + t, s.insights.filter((i) => i.data.tags.includes(t)))} />
        <p className="hint">母数は他人の良さ{s.byCategory.other_good}件・自分の改善点{s.byCategory.self_improve}件。一つの気づきに複数のタグが付くと重複して数えます。タップで根拠を表示。</p>
        {s.enough && shared.length > 0 && <p className="shared">両方に出てくるテーマ：{shared.slice(0, 3).map((t) => t.tag).join('、')}</p>}
      </div></Section>}

      {s.scenes.length > 0 && <Section title="場面別の記録"><div className="panel">
        <SceneBars scenes={s.scenes.slice(0, 8)} onPick={(x) => show(x, s.memos.filter((m) => m.data.scenes.includes(x)))} />
        <p className="hint">母数はメモ{s.memos.length}件。場面は複数選べるため重複します。</p>
      </div></Section>}

      {memos.length > 0 && <Section title="月別のメモ数（直近6か月）"><div className="panel"><MonthColumns data={monthly(memos)} /></div></Section>}
      <p className="hint">件数は記録の多さを表すもので、重要度や能力を表すものではありません。</p>

      <Section title="価値観の仮説">
        {live.map((h) => <HypothesisCard key={h.id} rec={h} />)}
        {!live.length && <Empty>この期間の仮説はまだありません。</Empty>}
        <button className="sub wide" disabled={s.insights.length < 3} onClick={() => nav.startJob({ type: 'hypothesis', insightIds: s.insights.slice(0, 60).map((i) => i.id) })}>この期間の記録からAIに仮説をたずねる</button>
        {s.insights.length < 3 && <p className="hint">確認済みの気づきが3件以上になると使えます。</p>}
        {denied.length > 0 && <details><summary>否定した仮説（{denied.length}）</summary>{denied.map((h) => <HypothesisCard key={h.id} rec={h} />)}</details>}
      </Section>

      {feelings.length > 0 && <Section title="できごと・感情・考え">{feelings.slice(0, 10).map((i) => (
        <button key={i.id} className="card feel" onClick={() => nav.open({ type: 'insight', id: i.id })}>
          <span className="date">{shortDate(i.data.date)}</span>
          {i.data.event && <span><b>できごと</b>{i.data.event}</span>}
          {i.data.emotion && <span><b>感情</b>{i.data.emotion}</span>}
          {i.data.thought && <span><b>考え</b>{i.data.thought}</span>}
        </button>
      ))}</Section>}
      {answered.length > 0 && <Section title="質問への回答">{answered.slice(0, 10).map((q) => <QuestionCard key={q.id} rec={q} />)}</Section>}
      {done.length > 0 && <Section title="実践の結果">{done.map((a) => <ActionCard key={a.id} rec={a} />)}</Section>}
    </main>
  );
}

export function HypothesisCard({ rec }: { rec: Rec<'hypothesis'> }) {
  const nav = useNav();
  const h = rec.data;
  const [edit, setEdit] = useState<string | null>(null);
  const [run, busy] = useRun();
  const set = (p: Partial<Hypothesis>) => run(() => save(edited(rec, p)));
  const evidence = h.evidence.filter((e) => get('insight', e));
  const deepen = () => run(async () => {
    const c = make('conversation', { title: h.text.slice(0, 30), hypothesisId: rec.id });
    await save(edited(rec, { status: 'exploring', held: false }), c);
    nav.open({ type: 'chat', id: c.id });
  });
  return (
    <div className={`card hyp ${h.status}`}>
      <span className="card-top"><b className="status">{STATUS_LABEL[h.status]}{h.held ? '（保留）' : ''}</b>
        {evidence.length ? <button className="link" onClick={() => nav.open({ type: 'evidence', title: '仮説の根拠', ids: evidence })}>根拠 {evidence.length}件</button> : <span className="date">根拠の記録なし</span>}</span>
      {edit === null ? <p className="card-text">{h.text}</p> : (
        <>
          <textarea rows={3} value={edit} onChange={(e) => setEdit(e.target.value)} aria-label="仮説を自分の言葉に直す" autoFocus />
          <div className="row">
            <button className="main" disabled={busy || !edit.trim()} onClick={() => { void set({ text: edit.trim(), status: 'confirmed', held: false, confirmedDate: todayJST() }); setEdit(null); }}>この内容で確認済みにする</button>
            <button className="sub" onClick={() => setEdit(null)}>やめる</button>
          </div>
        </>
      )}
      {edit === null && <div className="row wrap">
        {h.status !== 'confirmed' && <button className="sub" disabled={busy} onClick={() => set({ status: 'confirmed', held: false, confirmedDate: todayJST() })}>そう思う</button>}
        <button className="sub" onClick={() => setEdit(h.text)}>直す</button>
        {h.status !== 'confirmed' && h.status !== 'denied' && <button className="sub" aria-pressed={h.held} disabled={busy} onClick={() => set({ held: !h.held })}>{h.held ? '保留を解く' : '保留'}</button>}
        {h.status !== 'denied' && <button className="sub" disabled={busy} onClick={() => set({ status: 'denied', held: false })}>違うと思う</button>}
        <button className="sub" disabled={busy} onClick={deepen}>深掘りする</button>
        <button className="link" onClick={() => { if (confirm('この仮説を削除しますか？')) void run(() => remove(rec.id)); }}>削除</button>
      </div>}
    </div>
  );
}

/* ================= コーチ ================= */
export function Coach() {
  useStore();
  const nav = useNav();
  const [run, busy] = useRun();
  const msgs = list('message');
  const convs = list('conversation').map((c) => ({ c, last: msgs.find((m) => m.data.conversationId === c.id) }))
    .sort((a, b) => (b.last ?? b.c).createdAt.localeCompare((a.last ?? a.c).createdAt));
  return (
    <main>
      <h1>コーチ</h1>
      <p className="lead">気になっていることを書き、ChatGPTと一緒に掘り下げます。質問文はこのアプリが用意し、iPhoneのショートカットかコピーで渡します。</p>
      <button className="main wide" disabled={busy} onClick={() => run(async () => { const c = make('conversation', { title: '新しい対話' }); await save(c); nav.open({ type: 'chat', id: c.id }); })}>新しい対話を始める</button>
      <Section title="これまでの対話">
        {convs.map(({ c, last }) => (
          <div className="card conv" key={c.id}>
            <button className="conv-open" onClick={() => nav.open({ type: 'chat', id: c.id })}>
              <span className="card-text">{c.data.title}</span>
              <span className="meta clamp1">{last ? `${last.data.role === 'me' ? '自分' : 'コーチ'}：${last.data.text}` : 'まだ発言がありません'}</span>
            </button>
            <button className="link" onClick={() => { if (confirm('この対話を履歴ごと削除しますか？')) void run(() => removeConversation(c.id)); }}>削除</button>
          </div>
        ))}
        {!convs.length && <Empty>まだ対話はありません。</Empty>}
      </Section>
    </main>
  );
}
