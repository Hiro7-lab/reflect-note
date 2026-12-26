import { useEffect, useRef, useState } from 'react';
import type { Alias } from './ai';
import { deleteModel, DOWNLOAD_MB, modelReady } from './device';
import { todayJST, toCsv } from './logic';
import { list, makeBackup, parseBackup, restore, useStore, wipe } from './store';
import { cloudConfig, cloudEmail, signedIn, signIn, signOut, syncNow, useSync } from './sync';
import { loadLS, saveLS, Section, useNav, useRun } from './ui';

async function exportFile(name: string, type: string, body: string) {
  const file = new File([body], name, { type });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function SettingsSheet() {
  useStore();
  const nav = useNav();
  const sync = useSync();
  const cfg = cloudConfig();
  const [url, setUrl] = useState(cfg?.url ?? '');
  const [key, setKey] = useState(cfg?.key ?? '');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [run, busy] = useRun();
  const file = useRef<HTMLInputElement>(null);
  const [model, setModel] = useState(false);
  useEffect(() => { void modelReady().then(setModel); }, []);
  const alias = Object.entries(loadLS<Alias>('alias', {}));
  const n = list('memo').length + list('insight').length;
  const when = sync.lastAt && new Date(sync.lastAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', dateStyle: 'short', timeStyle: 'short' });
  const eraseAll = () => {
    if (!confirm(`メモ・気づき${n}件と、仮説・対話・レポートをすべて削除します。\n元に戻せません。先にバックアップしましたか？`)) return;
    if (prompt('削除するには「削除」と入力してください') !== '削除') return;
    void run(async () => {
      const cloud = signedIn();
      await wipe(cloud);
      ['draft', 'alias'].forEach((k) => saveLS(k, null));
      nav.endJob();
      if (cloud) await syncNow();
      nav.toast(cloud ? '削除しました。クラウドへの反映は同期の表示で確認してください' : '端末内の全データを削除しました');
    });
  };
  return (
    <>
      <Section title="クラウド保存（Supabase）">
        {signedIn() ? (
          <div className="panel">
            <p>{cloudEmail()} でログイン中</p>
            <p className="meta">{when ? `最終同期 ${when}` : 'まだ同期していません'}</p>
            {sync.error && <p className="warn" role="alert">{sync.error}</p>}
            <div className="row">
              <button className="main" disabled={sync.status === 'syncing'} onClick={() => void syncNow()}>{sync.status === 'syncing' ? '同期中…' : '今すぐ同期'}</button>
              <button className="sub" onClick={signOut}>ログアウト</button>
            </div>
          </div>
        ) : (
          <div className="panel">
            <p className="hint">未設定の間は、記録はこの端末の中だけにあります。機種変更や故障に備えて、クラウドの設定か下のバックアップをおすすめします。</p>
            {sync.error && <p className="warn" role="alert">{sync.error}</p>}
            <label className="field"><span className="label">Project URL</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" autoCapitalize="none" autoCorrect="off" inputMode="url" /></label>
            <label className="field"><span className="label">Publishable key</span><input value={key} onChange={(e) => setKey(e.target.value)} placeholder="sb_publishable_…" autoCapitalize="none" autoCorrect="off" /></label>
            <label className="field"><span className="label">メールアドレス</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></label>
            <label className="field"><span className="label">パスワード</span><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
            <button className="main wide" disabled={busy || !url || !key || !email || !pw} onClick={() => run(async () => { await signIn(url, key, email, pw); setPw(''); })}>{busy ? '接続中…' : 'ログインして同期する'}</button>
          </div>
        )}
      </Section>

      <Section title="バックアップ">
        <div className="panel">
          <div className="row wrap">
            <button className="sub" onClick={() => run(() => exportFile(`reflect-backup-${todayJST()}.json`, 'application/json', JSON.stringify(makeBackup())))}>すべて書き出す（JSON）</button>
            <button className="sub" onClick={() => run(() => exportFile(`reflect-${todayJST()}.csv`, 'text/csv', toCsv(list('memo'), list('insight'))))}>表で書き出す（CSV）</button>
            <button className="sub" disabled={busy} onClick={() => file.current!.click()}>JSONから復元</button>
          </div>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => {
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
      </Section>

      <Section title="AIの使い方">
        <div className="panel">
          <p><b>メモの整理</b>：端末内のAIが文を分類します。メモは外に送られません。</p>
          <p><b>仮説・レポート・コーチ</b>：ChatGPTを使います。ボタンを押したときだけ、iPhoneのショートカットかコピーで渡します。</p>
          <p className="hint">APIキーは使わず、このアプリによる追加料金は発生しません。</p>
          {model
            ? <button className="link" disabled={busy} onClick={() => { if (confirm('端末内AIのファイルを消しますか？\n記録は残り、次に使うときに再び取得します。')) void run(async () => { await deleteModel(); setModel(false); }); }}>端末内AIのファイルを消す（約{DOWNLOAD_MB}MB）</button>
            : <p className="hint">端末内AIは未取得です。初めて使うときに約{DOWNLOAD_MB}MBを取得します。</p>}
          {alias.length > 0 && <details><summary>人物の仮名（{alias.length}）</summary><ul>{alias.map(([a, b]) => <li key={a}>{a} → {b}</li>)}</ul></details>}
        </div>
      </Section>

      <Section title="全データの削除">
        <div className="panel">
          <button className="danger wide" disabled={busy} onClick={eraseAll}>すべて削除する</button>
          <p className="hint">{signedIn() ? 'クラウドの記録も中身を消します。' : 'クラウドに未ログインのため、消えるのはこの端末の記録だけです。'}ChatGPTに送った内容と書き出したファイルは、ここからは消せません。</p>
        </div>
      </Section>
    </>
  );
}
