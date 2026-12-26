import { useRef, useState } from 'react';
import { todayJST, toCsv } from './logic';
import { list, makeBackup, parseBackup, restore, useStore } from './store';
import { Chips, loadLS, saveLS, useNav, useRun } from './ui';

/** 書き出せたら true、共有メニューを閉じて取りやめたら false */
export async function exportFile(name: string, type: string, body: string): Promise<boolean> {
  const file = new File([body], name, { type });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file] }); return true; }
    catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

const SHORTCUT = 'Reflectバックアップ';
const MODES = { share: '毎回保存先を選ぶ', shortcut: 'ショートカットで直接保存' } as const;
type Mode = keyof typeof MODES;
const REMIND_DAYS = 7;

/** 前回からの日数。日付が変わった回数で数える */
export const daysSince = (last: string, today: string) => Math.round((Date.parse(today) - Date.parse(last)) / 86400000);

/** ホームでは要点だけ、バックアップページ（page）では保存のしかたも出す */
export function BackupCard({ page = false }: { page?: boolean }) {
  const nav = useNav();
  const [run, busy] = useRun();
  const [, redraw] = useState(0);
  const put = (key: string, v: unknown) => { saveLS(key, v); redraw((n) => n + 1); };
  const last = loadLS<string>('backupAt', ''), mode = loadLS<Mode>('backupMode', 'share');
  // ショートカットの結果はアプリから確かめられないので、戻ってきた本人に聞く
  const asking = loadLS('backupAsking', false);
  if (!page && !list('memo').length) return null;
  const ask = (v: boolean) => put('backupAsking', v || null);
  const done = () => put('backupAt', todayJST());
  const start = () => run(async () => {
    const body = JSON.stringify(makeBackup());
    if (mode === 'shortcut') {
      await navigator.clipboard.writeText(body);
      ask(true);
      location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT)}&input=clipboard`;
    } else if (await exportFile(`reflect-backup-${todayJST()}.json`, 'application/json', body)) {
      done();
      nav.toast('バックアップを書き出しました');
    }
  });
  const answer = (ok: boolean) => run(async () => {
    ask(false);
    if (ok) done();
    // 日記の全文をクリップボードに残さない
    await navigator.clipboard.writeText('').catch(() => {});
  });
  const days = last ? daysSince(last, todayJST()) : null;
  const late = days === null || days >= REMIND_DAYS;
  return (
    <div className={page ? 'backup' : `notice backup${late ? '' : ' plain'}`}>
      <b>{days === null ? 'まだバックアップしていません' : days <= 0 ? 'バックアップ：今日' : `前回のバックアップ：${days}日前`}</b>
      {asking ? (
        <>
          <span>ショートカットで保存できましたか？</span>
          <div className="row">
            <button className="main" disabled={busy} onClick={() => void answer(true)}>保存できた</button>
            <button className="sub" disabled={busy} onClick={() => void answer(false)}>できなかった</button>
          </div>
        </>
      ) : <button className={late || page ? 'main wide' : 'sub wide'} disabled={busy} onClick={() => void start()}>バックアップする</button>}
      {page && (
        <>
          <div className="field"><span className="label">保存のしかた</span>
            <Chips label="保存のしかた" options={Object.values(MODES)} value={[MODES[mode]]} onToggle={(l) => put('backupMode', l === MODES.share ? 'share' : 'shortcut')} /></div>
          {mode === 'share'
            ? <p className="hint">共有メニューが開きます。OneDriveやGoogleドライブ、「“ファイル”に保存」を選んでください。</p>
            : (
              <details open={!last}><summary>ショートカットの初回設定（1回だけ）</summary>
                <ol className="setup">
                  <li>「ショートカット」アプリで「＋」を押し、名前を <b>{SHORTCUT}</b> にする</li>
                  <li>アクション「ファイルを保存」を追加し、保存するものに変数の「クリップボード」を入れる</li>
                  <li>アクションの詳細を開き、「保存先を尋ねる」をオフにして、保存先のフォルダを選ぶ</li>
                </ol>
                <p className="hint">保存中だけ、記録の全文がクリップボードに入ります。項目名はiOSの版によって少し違うことがあります。</p>
              </details>
            )}
        </>
      )}
    </div>
  );
}

/* ================= バックアップ ================= */
export function BackupTab() {
  useStore();
  const nav = useNav();
  const [run, busy] = useRun();
  const file = useRef<HTMLInputElement>(null);
  return (
    <main>
      <h1>バックアップ</h1>
      <div className="panel">
        <BackupCard page />
        <div className="row wrap">
          <button className="sub" onClick={() => run(async () => { await exportFile(`reflect-${todayJST()}.csv`, 'text/csv', toCsv(list('memo'), list('insight'))); })}>表で書き出す（CSV）</button>
          <button className="sub" disabled={busy} onClick={() => file.current!.click()}>バックアップから復元</button>
        </div>
        <input ref={file} type="file" accept=".json,application/json,.txt,text/plain" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void run(async () => {
            const recs = parseBackup(await f.text());
            if (!confirm(`${recs.length}件のバックアップを読み込みます。\n消した記録は戻り、この端末の新しい記録はそのまま残ります。`)) return;
            nav.toast(`${await restore(recs)}件を復元しました`);
          });
        }} />
        <p className="hint">書き出したファイルには日記の内容と人物名がそのまま入っています。保管場所に注意してください。</p>
      </div>
    </main>
  );
}
