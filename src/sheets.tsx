import { useMemo, useState } from 'react';
import { addDays, longDate, mergeCandidates, monthRange, similarity, stats, todayJST, weekRange } from './logic';
import { edited, get, list, make, remove, removeMemo, save, useStore } from './store';
import { ActionCard, allTags, MemoFields, QuestionCard, ReportCard, type MemoForm } from './tabs';
import { CATEGORIES, CATEGORY_LABEL, type Insight, type Rec, type Report } from './types';
import { CatMark, ChipPicker, Chips, DirectInsight, Empty, InsightCard, isVerbatim, MemoCard, OriginalMemo, Section, TextField, unsaved, useNav, useRun, useUnsaved } from './ui';

export const Gone = () => <Empty>この記録は削除されています。</Empty>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/* ================= メモ ================= */
const pick = (r: Rec<'memo'>): MemoForm => ({ text: r.data.text, date: r.data.date, people: r.data.people, scenes: r.data.scenes });

export function MemoSheet({ id }: { id: string }) {
  useStore();
  const nav = useNav();
  const rec = get('memo', id);
  const [form, setForm] = useState<MemoForm | null>(null);
  const [run, busy] = useRun();
  useUnsaved(!!form && !!rec && !same(form, pick(rec)));
  if (!rec) return <Gone />;
  const m = rec.data;
  if (form) return (
    <>
      <MemoFields value={form} onChange={setForm} />
      <button className="main wide" disabled={busy || !form.text.trim()} onClick={() => run(async () => {
        // 日付を変えたら、このメモだけを元にした気づきの日付もそろえる
        const linked = form.date === m.date ? [] : list('insight').filter((i) => i.data.memoIds.length === 1 && i.data.memoIds[0] === id).map((i) => edited(i, { date: form.date }));
        await save(edited(rec, { ...form, text: form.text.trim() }), ...linked);
        setForm(null);
      })}>変更を保存</button>
      <button className="sub wide" onClick={() => setForm(null)}>やめる</button>
    </>
  );
  const insights = list('insight').filter((i) => i.data.memoIds.includes(id));
  const questions = list('question').filter((q) => q.data.memoIds.includes(id));
  return (
    <>
      <p className="meta">{longDate(m.date)}{[...m.people, ...m.scenes].map((x) => '・' + x)}</p>
      <OriginalMemo ids={[id]} />
      <div className="row wrap">
        <button className="main" onClick={() => nav.startJob({ type: 'organize', memoIds: [id] })}>AIで整理する</button>
        <button className="sub" onClick={() => nav.open({ type: 'newInsight', memoId: id })}>自分で気づきを書く</button>
        <DirectInsight memo={rec} />
      </div>
      <Section title="気づき">
        {insights.map((i) => <InsightCard key={i.id} rec={i} />)}
        {!insights.length && <Empty>まだ整理していません。</Empty>}
        {!insights.length && !m.sorted && <button className="link" onClick={() => run(() => save(edited(rec, { sorted: true })))}>整理せずに済みにする</button>}
      </Section>
      {questions.length > 0 && <Section title="考えを深める質問">{questions.map((q) => <QuestionCard key={q.id} rec={q} />)}</Section>}
      <div className="row foot">
        <button className="sub" onClick={() => setForm(pick(rec))}>原文を編集</button>
        <button className="danger" disabled={busy} onClick={() => {
          const only = insights.filter((i) => i.data.memoIds.length === 1).length;
          if (confirm(`このメモを削除しますか？${only ? `\nこのメモから作った気づき${only}件も削除されます。` : ''}\n元に戻せません。`)) void run(async () => { await removeMemo(id); nav.back(); });
        }}>削除</button>
      </div>
    </>
  );
}

/* ================= 気づき ================= */
/** 確定時に、価値観の仮説と実践の提案を独立した記録として作る */
function confirmed(rec: Rec<'insight'>, patch: Partial<Insight> = {}): Rec[] {
  const next = edited(rec, { ...patch, confirmed: true, unsure: false });
  const out: Rec[] = [next];
  if (rec.data.confirmed) return out;
  const { valueHypothesis: v, practice: p } = next.data;
  if (v) {
    const twin = list('hypothesis').find((h) => similarity(h.data.text, v) >= 0.8);
    out.push(twin ? edited(twin, { evidence: [...new Set([...twin.data.evidence, rec.id])] })
      : make('hypothesis', { text: v, status: 'ai', held: false, evidence: [rec.id] }));
  }
  if (p) out.push(make('action', { text: p, insightId: rec.id, done: false, result: '' }));
  return out;
}

function InsightForm({ init, onSave, saveLabel }: { init: Insight; onSave: (i: Insight) => Promise<void>; saveLabel: string }) {
  const [f, setF] = useState(init);
  const [run, busy] = useRun();
  const set = (p: Partial<Insight>) => setF({ ...f, ...p });
  useUnsaved(!same(f, init));
  return (
    <>
      <div className="field"><span className="label">分類</span>
        <Chips label="分類" options={CATEGORIES.map((c) => CATEGORY_LABEL[c])} value={[CATEGORY_LABEL[f.category]]} onToggle={(l) => set({ category: CATEGORIES.find((c) => CATEGORY_LABEL[c] === l)! })} /></div>
      <TextField label="気づき" value={f.text} onChange={(text) => set({ text })} rows={3} />
      <ChipPicker label="タグ" options={allTags()} value={f.tags} onChange={(tags) => set({ tags })} placeholder="タグを追加" />
      <details open={!!(init.event || init.emotion || init.thought)}><summary>できごと・感情・考え（任意）</summary>
        <TextField label="できごと" value={f.event} onChange={(event) => set({ event })} />
        <TextField label="感情" value={f.emotion} onChange={(emotion) => set({ emotion })} rows={1} />
        <TextField label="考え" value={f.thought} onChange={(thought) => set({ thought })} />
      </details>
      {!init.confirmed && <>
        <TextField label="価値観の仮説（任意）" value={f.valueHypothesis} onChange={(valueHypothesis) => set({ valueHypothesis })} hint="確定すると「分析」に仮説として加わります。" />
        <TextField label="次に試すこと（任意）" value={f.practice} onChange={(practice) => set({ practice })} hint="確定すると「ホーム」に表示されます。" />
      </>}
      <button className="main wide" disabled={busy || !f.text.trim()} onClick={() => run(() => onSave({ ...f, text: f.text.trim(), valueHypothesis: f.valueHypothesis.trim(), practice: f.practice.trim() }))}>{saveLabel}</button>
    </>
  );
}

export function InsightSheet({ id }: { id: string }) {
  useStore();
  const nav = useNav();
  const [run] = useRun();
  const rec = get('insight', id);
  if (!rec) return <Gone />;
  return (
    <>
      {rec.data.quoteMissing && !rec.data.confirmed && <p className="warn">根拠の引用が原文に見つかりませんでした。原文と見比べてください。</p>}
      <InsightForm key={rec.updatedAt} init={rec.data} saveLabel={rec.data.confirmed ? '変更を保存' : 'この内容で確定する'} onSave={async (f) => {
        await save(...confirmed(rec, f));
        unsaved.current = false;
        nav.back();
      }} />
      <OriginalMemo ids={rec.data.memoIds} />
      {rec.data.memoIds.map((m) => get('memo', m) && <button key={m} className="link" onClick={() => nav.open({ type: 'memo', id: m })}>原文メモを開く</button>)}
      <button className="danger wide" onClick={() => { if (confirm('この気づきを削除しますか？\n元のメモは残ります。')) void run(async () => { await remove(id); unsaved.current = false; nav.back(); }); }}>この気づきを削除</button>
    </>
  );
}

export function NewInsightSheet({ memoId }: { memoId: string }) {
  useStore();
  const nav = useNav();
  const memo = get('memo', memoId);
  const [n, setN] = useState(0);
  const init = useMemo<Insight>(() => ({
    memoIds: [memoId], category: 'other_good', text: '', tags: [], date: get('memo', memoId)?.data.date ?? todayJST(), event: '', emotion: '', thought: '',
    valueHypothesis: '', practice: '', confirmed: false, source: 'me',
  }), [memoId]);
  if (!memo) return <Gone />;
  return (
    <>
      <p className="original">{memo.data.text}</p>
      {n > 0 && <p className="saved" role="status">{n}件保存しました。続けて書くこともできます。</p>}
      <InsightForm key={n} init={init} saveLabel="保存する" onSave={async (f) => {
        const rec = make('insight', f);
        await save(...confirmed(rec, f), edited(memo, { sorted: true }));
        setN(n + 1);
      }} />
      {n > 0 && <button className="sub wide" onClick={() => nav.back()}>終わる</button>}
    </>
  );
}

export function ReviewSheet() {
  useStore();
  const nav = useNav();
  const [run, busy] = useRun();
  const drafts = list('insight').filter((i) => !i.data.confirmed);
  if (!drafts.length) return <><Empty>確認待ちの気づきはありません。</Empty><button className="main wide" onClick={() => nav.back()}>閉じる</button></>;
  return (
    <>
      <p className="lead">AIが整理した下書きです。原文と合っているか確かめてから確定してください。</p>
      {drafts.map((d) => {
        const i = d.data;
        return (
          <article key={d.id} className={`card insight ${i.category}`}>
            <span className="card-top"><CatMark c={i.category} /><span className="date">{i.tags.map((t) => '#' + t).join(' ')}</span></span>
            <p className="part">気づき{isVerbatim(i) && '（原文のまま）'}</p>
            <p className="card-text">{i.text}</p>
            {i.quoteMissing && <p className="warn">根拠の引用が原文に見つかりません。原文を確認してください。</p>}
            {i.unsure && <p className="warn">分類に自信がありません。違っていれば選び直してください。</p>}
            <Chips label="分類" options={CATEGORIES.map((c) => CATEGORY_LABEL[c])} value={[CATEGORY_LABEL[i.category]]} onToggle={(l) => run(() => save(edited(d, { category: CATEGORIES.find((c) => CATEGORY_LABEL[c] === l)!, unsure: false })))} />
            {i.valueHypothesis && <p className="value"><b>価値観の仮説</b>{i.valueHypothesis}</p>}
            {i.practice && <p className="practice"><b>次に試すこと</b>{i.practice}</p>}
            <OriginalMemo ids={i.memoIds} />
            <div className="row">
              <button className="main" disabled={busy} onClick={() => run(() => save(...confirmed(d)))}>確定</button>
              <button className="sub" onClick={() => nav.open({ type: 'insight', id: d.id })}>直す</button>
              <button className="link" onClick={() => { if (confirm('この下書きを削除しますか？\n元のメモは残ります。')) void run(() => remove(d.id)); }}>削除</button>
            </div>
          </article>
        );
      })}
    </>
  );
}

export function MergeSheet() {
  useStore();
  const [run, busy] = useRun();
  const [skip, setSkip] = useState<string[]>([]);
  const pairs = mergeCandidates(list('insight')).map((p) => ({ ...p, key: p.a.id + p.b.id })).filter((p) => !skip.includes(p.key));
  const merge = (keep: Rec<'insight'>, drop: Rec<'insight'>) => run(async () => {
    const u = (a: string[], b: string[]) => [...new Set([...a, ...b])];
    const swap = (ids: string[]) => [...new Set(ids.map((e) => (e === drop.id ? keep.id : e)))];
    await save(
      edited(keep, { memoIds: u(keep.data.memoIds, drop.data.memoIds), tags: u(keep.data.tags, drop.data.tags) }),
      ...list('hypothesis').filter((h) => h.data.evidence.includes(drop.id)).map((h) => edited(h, { evidence: swap(h.data.evidence) })),
    );
    await remove(drop.id);
  });
  if (!pairs.length) return <Empty>似ている気づきはありません。</Empty>;
  return (
    <>
      <p className="lead">残す方の文を選ぶと、タグと元メモが一つにまとまります。原文メモはどちらも残ります。</p>
      {pairs.slice(0, 10).map(({ a, b, key }) => (
        <div className="card" key={key}>
          <CatMark c={a.data.category} />
          {[[a, b], [b, a]].map(([keep, drop]) => (
            <button key={keep.id} className="choice" disabled={busy} onClick={() => { if (confirm(`「${keep.data.text}」にまとめますか？\nもう一方の文は消えます。`)) void merge(keep, drop); }}>{keep.data.text}<small>この文を残す</small></button>
          ))}
          <button className="link" onClick={() => setSkip([...skip, key])}>まとめない</button>
        </div>
      ))}
    </>
  );
}

export function EvidenceSheet({ ids }: { ids: string[] }) {
  useStore();
  const found = ids.flatMap((id) => { const i = get('insight', id); const m = get('memo', id); return i ? <InsightCard key={id} rec={i} /> : m ? <MemoCard key={id} rec={m} /> : []; });
  return <><p className="count">{found.length}件</p>{found}</>;
}

/* ================= レポート ================= */
export const prevRange = (r: Report) => (r.period === 'week' ? weekRange : monthRange)(addDays(r.start, -1));

export function ReportSheet({ id }: { id: string }) {
  useStore();
  const nav = useNav();
  const [run] = useRun();
  const rec = get('report', id);
  if (!rec) return <Gone />;
  const r = rec.data;
  const cur = stats(list('memo'), list('insight'), r), prev = stats(list('memo'), list('insight'), prevRange(r));
  const diff = (a: number, b: number) => { const d = a - b; return d === 0 ? '±0' : d > 0 ? `+${d}` : `−${-d}`; };
  const rows: [string, number, number][] = [['メモ', cur.memos.length, prev.memos.length], ...CATEGORIES.map((c): [string, number, number] => [CATEGORY_LABEL[c], cur.byCategory[c], prev.byCategory[c]])];
  const done = list('action').filter((a) => a.data.done && a.data.doneDate! >= r.start && a.data.doneDate! <= r.end);
  const ready = cur.enough && cur.insights.length > 0;
  return (
    <>
      {!cur.enough && <p className="lack"><b>データ不足</b>　メモが3件未満のため、傾向は読み取れません。</p>}
      <table>
        <thead><tr><th>件数</th><th>この期間</th><th>前の期間</th><th>差</th></tr></thead>
        <tbody>{rows.map(([l, a, b]) => <tr key={l}><th>{l}</th><td>{a}</td><td>{b}</td><td>{diff(a, b)}</td></tr>)}</tbody>
      </table>
      {cur.tags.length > 0 && <p className="meta">多かったタグ：{cur.tags.slice(0, 3).map((t) => `${t.tag}（${t.total}）`).join('、')}</p>}
      <Section title="AIの文章">
        {r.aiText ? <p className="ai-text">{r.aiText}</p> : <Empty>まだありません。ChatGPTに書いてもらえます。</Empty>}
        <button className={r.aiText ? 'sub wide' : 'main wide'} disabled={!ready} onClick={() => nav.startJob({ type: 'report', reportId: id })}>{r.aiText ? '書き直してもらう' : 'ChatGPTに書いてもらう'}</button>
        {!ready && <p className="hint">メモが3件以上、確認済みの気づきが1件以上あると使えます。</p>}
        {r.aiText && <button className="link" onClick={() => { if (confirm('AIの文章を消しますか？')) void run(() => save(edited(rec, { aiText: '' }))); }}>文章を消す</button>}
      </Section>
      {cur.insights.length > 0 && <Section title="この期間の気づき">{cur.insights.map((i) => <InsightCard key={i.id} rec={i} />)}</Section>}
      {done.length > 0 && <Section title="実践の結果">{done.map((a) => <ActionCard key={a.id} rec={a} />)}</Section>}
    </>
  );
}

export function ReportsSheet() {
  useStore();
  return <>{list('report').sort((a, b) => b.data.end.localeCompare(a.data.end)).map((r) => <ReportCard key={r.id} rec={r} />)}</>;
}
