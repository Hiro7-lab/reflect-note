import { useEffect, useState } from 'react';
import { todayJST } from './logic';
import { list, makeBackup } from './store';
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
const CHANGED = 'reflect-backup';

/** 前回からの日数。日付が変わった回数で数える */
export const daysSince = (last: string, today: string) => Math.round((Date.parse(today) - Date.parse(last)) / 86400000);

export function BackupCard({ settings = false }: { settings?: boolean }) {
  const nav = useNav();
  const [run, busy] = useRun();
  // ホームと設定の両方に出るので、片方の変更をもう片方にも伝える
  const [, redraw] = useState(0);
  useEffect(() => { const f = () => redraw((n) => n + 1); addEventListener(CHANGED, f); return () => removeEventListener(CHANGED, f); }, []);
  const put = (key: string, v: unknown) => { saveLS(key, v); dispatchEvent(new Event(CHANGED)); };
  const last = loadLS<string>('backupAt', ''), mode = loadLS<Mode>('backupMode', 'share');
  // ショートカットの結果はアプリから確かめられないので、戻ってきた本人に聞く
  const asking = loadLS('backupAsking', false);
  if (!settings && !list('memo').length) return null;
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
    <div className={settings ? 'backup' : `notice backup${late ? '' : ' plain'}`}>
      <b>{days === null ? 'まだバックアップしていません' : days <= 0 ? 'バックアップ：今日' : `前回のバックアップ：${days}日前`}</b>
      {asking ? (
        <>
          <span>ショートカットで保存できましたか？</span>
          <div className="row">
            <button className="main" disabled={busy} onClick={() => void answer(true)}>保存できた</button>
            <button className="sub" disabled={busy} onClick={() => void answer(false)}>できなかった</button>
          </div>
        </>
      ) : <button className={late || settings ? 'main wide' : 'sub wide'} disabled={busy} onClick={() => void start()}>バックアップする</button>}
      {settings && (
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