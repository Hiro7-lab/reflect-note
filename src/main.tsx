import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BackupTab } from './backup';
import { ChatSheet, JobSheet } from './coach';
import { dueReports, reportId, reportTitle } from './logic';
import { SettingsSheet } from './settings';
import { EvidenceSheet, InsightSheet, MemoSheet, MergeSheet, NewInsightSheet, ReportSheet, ReportsSheet, ReviewSheet } from './sheets';
import { get, getRaw, list, make, openStore, save } from './store';
import { startSync } from './sync';
import './style.css';
import { Analysis, Coach, Home, Notes, RecordTab } from './tabs';
import type { Job } from './types';
import { loadLS, NavContext, saveLS, Sheet, unsaved, type Nav, type SheetState, type Tab } from './ui';

const TABS: { id: Tab; label: string; icon: string; view: () => ReactNode }[] = [
  { id: 'notes', label: 'ノート', icon: 'M5 3h14v18H5zM9 3v18M12 8h4M12 12h4', view: Notes },
  { id: 'analysis', label: '分析', icon: 'M4 20h16M7 20v-7M12 20V5M17 20v-10', view: Analysis },
  { id: 'home', label: 'ホーム', icon: 'M3 11l9-7 9 7v9h-6v-6H9v6H3z', view: Home },
  { id: 'coach', label: 'コーチ', icon: 'M4 5h16v11H11l-5 4v-4H4z', view: Coach },
  { id: 'backup', label: 'バックアップ', icon: 'M12 4v11M7 10l5 5 5-5M4 20h16', view: BackupTab },
];

function sheetView(s: SheetState): [string, ReactNode] {
  switch (s.type) {
    case 'memo': return ['原文メモ', <MemoSheet id={s.id} />];
    case 'insight': return ['気づき', <InsightSheet id={s.id} />];
    case 'newInsight': return ['気づきを書く', <NewInsightSheet memoId={s.memoId} />];
    case 'review': return ['確認待ち', <ReviewSheet />];
    case 'merge': return ['似ている気づき', <MergeSheet />];
    case 'evidence': return [s.title, <EvidenceSheet ids={s.ids} />];
    case 'report': { const r = get('report', s.id); return [r ? reportTitle(r.data) : 'レポート', <ReportSheet id={s.id} />]; }
    case 'reports': return ['レポート一覧', <ReportsSheet />];
    case 'chat': return ['対話', <ChatSheet id={s.id} />];
    case 'job': return ['AIに頼む', <JobSheet />];
    case 'settings': return ['設定', <SettingsSheet />];
  }
}

/** 予定日を過ぎた週次・月次レポートを補完する */
async function fillReports() {
  const due = dueReports(list('memo').map((m) => m.data.date), (id) => !!getRaw(id));
  // 更新時刻を期間の終わりにしておき、別の端末で書いた本文を空のレポートで上書きしないようにする
  await save(...due.map((r) => ({ ...make('report', r, reportId(r.period, r.start)), updatedAt: `${r.end}T15:00:00.000Z` })));
}

const canLeave = () => {
  if (unsaved.current && !confirm('入力中の内容は保存されていません。閉じますか？')) return false;
  unsaved.current = false;
  return true;
};

function App() {
  const [tab, setTab] = useState<Tab>('home');
  const [stack, setStack] = useState<SheetState[]>([]);
  const [job, setJob] = useState<Job | null>(() => loadLS<Job | null>('job', null));
  const [msg, setMsg] = useState('');
  const timer = useRef(0);
  const jobRef = useRef(job);

  const nav = useMemo<Omit<Nav, 'job'>>(() => {
    const putJob = (j: Job | null) => { jobRef.current = j; setJob(j); saveLS('job', j); };
    const open = (s: SheetState) => {
      if (!canLeave()) return;
      // すでに直前に開いている画面なら重ねない
      setStack((st) => (JSON.stringify(st.at(-1)) === JSON.stringify(s) ? st : [...st, s]));
    };
    return {
      tab: (t) => { setTab(t); scrollTo(0, 0); },
      open,
      back: () => { if (canLeave()) setStack((st) => st.slice(0, -1)); },
      startJob: (j) => {
        const cur = jobRef.current;
        if (cur && JSON.stringify(cur) !== JSON.stringify(j) && !confirm('返答待ちのやり取りが別にあります。そちらを取りやめて、新しく始めますか？')) return;
        putJob(j);
        open({ type: 'job' });
      },
      endJob: () => putJob(null),
      toast: (m) => { setMsg(m); clearTimeout(timer.current); timer.current = window.setTimeout(() => setMsg(''), 6000); },
    };
  }, []);

  useEffect(() => {
    const refresh = () => { if (!document.hidden) fillReports().catch((e) => nav.toast('エラー: ' + String(e))); };
    // 先に同期し、別の端末で作成済みのレポートを受け取ってから補完する
    void startSync().finally(refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [nav]);

  // 記録画面はホームの「気づきを記録する」から開く（下のメニューには出さない）
  const View = tab === 'record' ? RecordTab : TABS.find((t) => t.id === tab)!.view;
  const current = tab === 'record' ? 'home' : tab;
  const top = stack.at(-1);
  const [title, body] = top ? sheetView(top) : ['', null];
  return (
    <NavContext.Provider value={{ ...nav, job }}>
      <div className="app" inert={!!top}>
        <View key={tab} />
        <nav className="tabs" aria-label="メニュー">
          {TABS.map((t) => (
            <button key={t.id} className={`tab-${t.id}`} aria-current={current === t.id ? 'page' : undefined} onClick={() => nav.tab(t.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.icon} /></svg>{t.label}
            </button>
          ))}
        </nav>
      </div>
      {top && <Sheet key={stack.length + JSON.stringify(top)} title={title} onBack={nav.back}>{body}</Sheet>}
      <div className="toast-area" role="status">{msg && <button className="toast" onClick={() => setMsg('')}>{msg}</button>}</div>
    </NavContext.Provider>
  );
}

const root = createRoot(document.getElementById('root')!);
openStore().then(
  () => root.render(<App />),
  (e) => root.render(<main><h1>保存領域を開けませんでした</h1><p>プライベートブラウズを解除するか、空き容量を確認して開き直してください。</p><p className="hint">{String(e)}</p></main>),
);
void navigator.storage?.persist?.();
if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js');
