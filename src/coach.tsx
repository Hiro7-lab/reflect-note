import { useEffect, useRef, useState } from 'react';
import { coachPrompt, hypothesisPrompt, organizePrompt, parseHypotheses, parseOrganize, plainInsight, reportPrompt, unmask, type Alias, type Context } from './ai';
import { DOWNLOAD_MB, modelReady, organize, supported } from './device';
import { norm, reportTitle, stats } from './logic';
import { Gone, prevRange } from './sheets';
import { edited, get, list, make, remove, save, useStore } from './store';
import type { Job } from './types';
import { currentAlias, Empty, isVerbatim, loadLS, memosOf, saveLS, Section, unsaved, useNav, useRun, useUnsaved, type Nav, type SheetState } from './ui';

const thread = (id: string) => list('message').filter((m) => m.data.conversationId === id).reverse();

/* ================= 対話 ================= */
export function ChatSheet({ id }: { id: string }) {
  useStore();
  const nav = useNav();
  const [text, setText] = useState('');
  const [run, busy] = useRun();
  const end = useRef<HTMLDivElement>(null);
  const conv = get('conversation', id);
  const msgs = thread(id);
  useUnsaved(!!text.trim());
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs.length]);
  if (!conv) return <Gone />;
  const hyp = conv.data.hypothesisId ? get('hypothesis', conv.data.hypothesisId) : undefined;
  const last = msgs.at(-1);
  const send = () => run(async () => {
    const t = text.trim();
    await save(make('message', { conversationId: id, role: 'me', text: t }), ...(msgs.length || hyp ? [] : [edited(conv, { title: t.slice(0, 30) })]));
    setText('');
    unsaved.current = false;
    nav.startJob({ type: 'coach', conversationId: id });
  });
  const toHypothesis = async (t: string) => {
    await save(make('hypothesis', { text: t, status: 'exploring', held: false, evidence: hyp?.data.evidence ?? [] }));
    nav.toast('分析の「全期間」に仮説を追加しました');
  };
  return (
    <div className="chat">
      {hyp && <p className="focus"><b>深掘りする仮説</b>{hyp.data.text}</p>}
      {!msgs.length && <Empty>{hyp ? 'この仮説について、思ったことを書いてみてください。' : '例：集団だと発言できないのが気になる。'}</Empty>}
      {msgs.map((m) => (
        <div key={m.id} className={`msg ${m.data.role}`}>
          <b>{m.data.role === 'me' ? '自分' : 'ChatGPTの返答'}</b>
          <p>{m.data.text}</p>
          {m.data.role === 'ai' && <ToHypothesis onSave={toHypothesis} />}
        </div>
      ))}
      {last?.data.role === 'me' ? (
        <div className="row wrap">
          <button className="main" onClick={() => nav.startJob({ type: 'coach', conversationId: id })}>ChatGPTに聞く・返答を取り込む</button>
          <button className="sub" disabled={busy} onClick={() => run(async () => {
            const t = last.data.text;
            await remove(last.id);
            setText(t);
            if (nav.job?.type === 'coach' && nav.job.conversationId === id) nav.endJob();
          })}>取り消して書き直す</button>
        </div>
      ) : (
        <div className="composer">
          <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="考えていることを書く" aria-label="メッセージ" />
          <button className="main wide" disabled={busy || !text.trim()} onClick={send}>送る文章を作る</button>
        </div>
      )}
      <div ref={end} />
    </div>
  );
}

function ToHypothesis({ onSave }: { onSave: (t: string) => Promise<void> }) {
  const [text, setText] = useState<string | null>(null);
  const [run, busy] = useRun();
  if (text === null) return <button className="link" onClick={() => setText('')}>この対話から仮説を書き留める</button>;
  return (
    <>
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="例：発言そのものより、関係を深めることを重視しているかもしれない" aria-label="仮説" autoFocus />
      <div className="row">
        <button className="main" disabled={busy || !text.trim()} onClick={() => run(async () => { await onSave(text.trim()); setText(null); })}>仮説に追加</button>
        <button className="sub" onClick={() => setText(null)}>やめる</button>
      </div>
    </>
  );
}

/* ================= ChatGPTとのやり取り ================= */
interface Prepared { title: string; prompt: string; json: boolean; apply: (reply: string) => Promise<void>; finish: (next?: SheetState) => void }

function prepare(job: Job, alias: Alias, nav: Nav): Prepared | null {
  const ctx: Context = { hypotheses: list('hypothesis').map((h) => h.data), questions: list('question').map((q) => q.data) };
  const finish = (next?: SheetState) => { unsaved.current = false; nav.endJob(); nav.back(); if (next) nav.open(next); };
  switch (job.type) {
    case 'organize': {
      const memos = memosOf(job.memoIds);
      if (!memos.length) return null;
      return {
        finish, title: `メモ${memos.length}件の整理`, json: true, prompt: organizePrompt(memos.map((m) => m.data), alias),
        apply: async (reply) => {
          const r = memos.length === 1 && !reply.includes('{')
            ? { insights: [plainInsight(reply, memos[0], alias)], questions: [], skipped: 0 }
            : parseOrganize(reply, memos, alias);
          const used = new Set(r.insights.flatMap((i) => i.memoIds));
          const old = list('insight').filter((i) => i.data.memoIds.length === 1 && used.has(i.data.memoIds[0]) && isVerbatim(i.data));
          const fixed = old.filter((i) => i.data.confirmed).length;
          const swap = old.length > 0 && confirm(`原文のままの気づき${old.length}件${fixed ? `（うち確定済み${fixed}件）` : ''}を、ChatGPTの内容に置き換えますか？\n原文メモは残ります。「キャンセル」を選ぶと両方残ります。`);
          await save(...r.insights.map((i) => make('insight', i)), ...r.questions.map((q) => make('question', q)), ...memos.filter((m) => used.has(m.id)).map((m) => edited(m, { sorted: true })));
          if (swap) await remove(...old.map((i) => i.id));
          if (r.skipped) nav.toast(`形式が合わない${r.skipped}件は取り込みませんでした`);
          finish({ type: 'review' });
        },
      };
    }
    case 'hypothesis': {
      const insights = job.insightIds.flatMap((i) => get('insight', i) ?? []);
      if (!insights.length) return null;
      return {
        finish, title: '仮説づくり', json: true, prompt: hypothesisPrompt(insights.map((i) => i.data), ctx, alias),
        apply: async (reply) => {
          const hs = parseHypotheses(reply, insights, alias);
          await save(...hs.map((h) => make('hypothesis', { text: h.text, status: 'ai', held: false, evidence: h.evidence })),
            ...hs.filter((h) => h.question).map((h) => make('question', { text: h.question, answer: '', memoIds: h.memoIds })));
          nav.toast(`仮説を${hs.length}件追加しました`);
          finish();
        },
      };
    }
    case 'report': {
      const rec = get('report', job.reportId);
      if (!rec) return null;
      const memos = list('memo'), insights = list('insight');
      return {
        finish, title: reportTitle(rec.data), json: false,
        prompt: reportPrompt(rec.data.period, reportTitle(rec.data), stats(memos, insights, rec.data), stats(memos, insights, prevRange(rec.data)), ctx, alias),
        apply: async (reply) => { await save(edited(rec, { aiText: unmask(reply.trim(), alias) })); finish({ type: 'report', id: rec.id }); },
      };
    }
    case 'coach': {
      const conv = get('conversation', job.conversationId);
      const msgs = thread(job.conversationId);
      if (!conv || msgs.at(-1)?.data.role !== 'me') return null;
      const hyp = conv.data.hypothesisId ? get('hypothesis', conv.data.hypothesisId) : undefined;
      const refs = hyp ? hyp.data.evidence.flatMap((e) => get('insight', e) ?? []) : list('insight').filter((i) => i.data.confirmed).slice(0, 15);
      return {
        finish, title: 'コーチへの質問', json: false, prompt: coachPrompt(msgs.map((m) => m.data), refs.map((r) => r.data), hyp?.data, ctx, alias),
        apply: async (reply) => {
          await save(make('message', { conversationId: conv.id, role: 'ai', text: unmask(reply.trim(), alias) }));
          finish({ type: 'chat', id: conv.id });
        },
      };
    }
  }
}

/** iPhoneの「ショートカット」に作ってもらう名前 */
const SHORTCUT = 'Reflect';

export function JobSheet() {
  useStore();
  const nav = useNav();
  const [alias] = useState(currentAlias);
  const [reply, setReply] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [run, busy] = useRun();
  const box = useRef<HTMLTextAreaElement>(null);
  const [setupOpen] = useState(() => !loadLS('shortcutUsed', false));
  useUnsaved(!!reply.trim());
  const p = nav.job && prepare(nav.job, alias, nav);
  if (!p) return <><Empty>対象の記録がないか、すでに取り込み済みです。</Empty><button className="main wide" onClick={() => { unsaved.current = false; nav.endJob(); nav.back(); }}>閉じる</button></>;
  const copy = async (): Promise<boolean> => {
    try { await navigator.clipboard.writeText(p.prompt); }
    catch {
      const t = box.current!;
      t.closest('details')!.open = true;
      t.focus(); t.setSelectionRange(0, t.value.length);
      if (!document.execCommand('copy')) { nav.toast('自動でコピーできませんでした。文章を長押しして全選択し、コピーしてください'); return false; }
    }
    setCopied(true);
    return true;
  };
  const viaShortcut = async () => {
    if (!(await copy())) return;
    saveLS('shortcutUsed', true);
    location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT)}&input=clipboard`;
  };
  const take = (text: string) => run(async () => {
    try {
      if (norm(text) === norm(p.prompt)) throw new Error('コピーされているのは送る文章です。ChatGPTの返答がコピーされてから、もう一度押してください。');
      await p.apply(text);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  });
  const paste = async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); }
    catch { setError('貼り付けが許可されませんでした。下の欄を長押しして貼り付けてください。'); return; }
    if (!text.trim()) { setError('コピーされた文章がありません。'); return; }
    setReply(text); setError('');
    await take(text);
  };
  return (
    <>
      <p className="lead"><b>{p.title}</b></p>
      <Section title="ChatGPTに頼む">
        {nav.job!.type === 'organize' && <p className="hint">ChatGPTの返答が「気づき」になります。価値観の仮説や、考えを深める質問もつきます。</p>}
        <ol className="steps">
          <li>
            <b>送る内容を確かめる</b>
            <p>登録した人物名は仮名に置き換え済みです。未登録の名前や、送りたくない内容が残っていないか確認してください。</p>
            <details><summary>送る文章を確認する</summary><textarea ref={box} readOnly rows={12} value={p.prompt} aria-label="ChatGPTに送る文章" /></details>
          </li>
          <li>
            <b>ChatGPTに送る</b>
            <button className="main wide" onClick={viaShortcut}>ショートカットで送る</button>
            <details open={setupOpen}><summary>ショートカットの初回設定（1回だけ）</summary>
              <ol className="setup">
                <li>iPhoneの「設定」→「Apple IntelligenceとSiri」で、Apple IntelligenceとChatGPTをオンにする</li>
                <li>「ショートカット」アプリで「＋」を押し、名前を <b>{SHORTCUT}</b> にする</li>
                <li>アクション「モデルを使用」を追加し、モデルにChatGPTを選ぶ。入力欄には変数の「クリップボード」を入れる</li>
                <li>その下にアクション「クリップボードにコピー」を追加し、直前の結果（応答）をコピーする設定にする</li>
              </ol>
              <p className="hint">項目名はiOSの版によって少し違うことがあります。</p>
            </details>
            <details><summary>ショートカットを使わずに送る</summary>
              <button className="sub wide" onClick={() => void copy()}>{copied ? 'コピーしました（もう一度コピー）' : 'コピーする'}</button>
              <a className="sub wide" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">ChatGPTを開く</a>
            </details>
          </li>
          <li>
            <b>この画面に戻って、返答を取り込む</b>
            <button className="main wide" disabled={busy} onClick={() => void paste()}>コピーされた返答を取り込む</button>
            {error && <p className="warn" role="alert">{error}</p>}
            <textarea rows={4} value={reply} onChange={(e) => { setReply(e.target.value); setError(''); }} placeholder={p.json ? '自分で貼り付ける場合はここへ（{ から } まで）' : '自分で貼り付ける場合はここへ'} aria-label="ChatGPTの返答" />
            {reply.trim() && <button className="sub wide" disabled={busy} onClick={() => void take(reply)}>取り込む</button>}
          </li>
        </ol>
      </Section>
      {nav.job!.type === 'organize' && <DeviceAI memoIds={nav.job!.memoIds} finish={p.finish} />}
      <p className="hint">途中で閉じても、ホームの「途中のAI作業があります」から続けられます。</p>
      <button className="link" onClick={() => { if (confirm('このやり取りを取りやめますか？\n元の記録は残ります。')) { unsaved.current = false; nav.endJob(); nav.back(); } }}>取りやめる</button>
    </>
  );
}

/** 端末の中だけで動くAIによる整理 */
function DeviceAI({ memoIds, finish }: { memoIds: string[]; finish: (next?: SheetState) => void }) {
  const nav = useNav();
  const [ready, setReady] = useState<boolean | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [run, busy] = useRun();
  const abort = useRef<AbortController | null>(null);
  useEffect(() => { void modelReady().then(setReady, () => setReady(false)); return () => abort.current?.abort(); }, []);
  if (!supported()) return null;
  const start = () => run(async () => {
    setError(''); setRatio(null);
    const ctrl = abort.current = new AbortController();
    try {
      const r = await organize(memosOf(memoIds), setRatio, ctrl.signal);
      // 同じメモをもう一度整理しても、同じ文を重ねて作らない
      const had = new Set(list('insight').flatMap((i) => i.data.memoIds.map((m) => m + i.data.text)));
      const fresh = r.insights.filter((i) => !had.has(i.memoIds[0] + i.text));
      if (!fresh.length) {
        setReady(true);
        setError(r.insights.length ? 'このメモの文は、すでに気づきになっています。' : '気づきにあたる文が見つかりませんでした。ChatGPTに頼むか、メモの画面から自分で書けます。');
        return;
      }
      // 一覧は新しい順なので、原文の順に並ぶよう作成時刻を少しずつずらす
      const now = Date.now();
      await save(...fresh.map((i, n) => ({ ...make('insight', i), createdAt: new Date(now - n).toISOString() })), ...memosOf(r.used).map((m) => edited(m, { sorted: true })));
      nav.toast(`気づきの下書きを${fresh.length}件作りました${r.left.length ? `（状況の説明などの${r.left.length}文は除きました）` : ''}`);
      finish({ type: 'review' });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(e instanceof Error ? e.message : String(e));
    } finally { setRatio(null); }
  });
  return (
    <Section title="ChatGPTを使わずに分類だけする">
      <p className="hint">この端末のAIが、原文の文をそのまま「他人の良さ・自分の改善点・自分の良さ」に分けます。要約はしません。メモは外に送られません。</p>
      <button className="sub wide" disabled={busy || ready === null} onClick={start}>
        {!busy ? 'この端末のAIで整理する' : ratio !== null && ratio < 1 ? `AIを取得中… ${Math.floor(ratio * 100)}%` : '整理中…'}
      </button>
      {ready === false && <p className="hint">初回だけ約{DOWNLOAD_MB}MBを取得します。Wi-Fiをおすすめします。2回目以降は通信なしで使えます。</p>}
      {error && <p className="warn" role="alert">{error}</p>}
    </Section>
  );
}