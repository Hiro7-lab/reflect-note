import type { Memo } from '../types';
import { classify, splitSentences, toInsights } from './classify';
import { CACHE, files, MODEL_BYTES } from './files';
import type { Reply, Request_ } from './worker';

export { DOWNLOAD_MB } from './files';
export const supported = () => 'caches' in globalThis && 'Worker' in globalThis && 'WebAssembly' in globalThis;

/** 必要なファイルがすべて端末に保存済みか */
export async function modelReady(): Promise<boolean> {
  if (!supported() || !(await caches.has(CACHE))) return false;
  const c = await caches.open(CACHE);
  return (await Promise.all(Object.values(files()).map((u) => c.match(u)))).every(Boolean);
}
export async function deleteModel() {
  for (const k of await caches.keys()) if (k.startsWith('ai-')) await caches.delete(k);
}

/** 毎回Workerを終了し、使い終わったメモリをiPhoneに返す */
function embed(texts: string[], onProgress: (ratio: number) => void, signal: AbortSignal): Promise<Float32Array[]> {
  return new Promise((ok, ng) => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    const end = (f: () => void) => { w.terminate(); f(); };
    signal.addEventListener('abort', () => end(() => ng(new DOMException('中止しました', 'AbortError'))));
    w.onmessage = (e: MessageEvent<Reply>) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.ratio);
      else if (m.type === 'done') end(() => ok(m.vectors));
      else end(() => ng(new Error(m.message)));
    };
    w.onerror = () => end(() => ng(new Error('端末内のAIを動かせませんでした。アプリを開き直すか、ChatGPTの方法を使ってください。')));
    w.postMessage({ files: files(), cache: CACHE, modelBytes: MODEL_BYTES, texts } satisfies Request_);
  });
}

export async function organize(memos: { id: string; data: Memo }[], onProgress: (ratio: number) => void, signal: AbortSignal) {
  const parts = memos.map((m) => splitSentences(m.data.text));
  const guesses = (await embed(parts.flat(), onProgress, signal)).map(classify);
  let i = 0;
  const r = memos.map((m, n) => ({ memoId: m.id, ...toInsights(m.id, m.data, parts[n], guesses.slice(i, (i += parts[n].length))) }));
  return { insights: r.flatMap((x) => x.insights), left: r.flatMap((x) => x.left), used: r.filter((x) => x.insights.length).map((x) => x.memoId) };
}