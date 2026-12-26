import { useEffect, useState } from 'react';
import type { Alias } from './ai';
import { deleteModel, DOWNLOAD_MB, modelReady } from './device';
import { list, useStore, wipe } from './store';
import { signedIn, syncNow } from './sync';
import { loadLS, saveLS, Section, useNav, useRun } from './ui';

export function SettingsSheet() {
  useStore();
  const nav = useNav();
  const [run, busy] = useRun();
  const [model, setModel] = useState(false);
  useEffect(() => { void modelReady().then(setModel); }, []);
  const alias = Object.entries(loadLS<Alias>('alias', {}));
  const n = list('memo').length + list('insight').length;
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
          <p className="hint">{signedIn() ? 'クラウドの記録も中身を消します。' : 'この端末の記録を消します。'}ChatGPTに送った内容と書き出したファイルは、ここからは消せません。</p>
        </div>
      </Section>
    </>
  );
}
