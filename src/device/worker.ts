/// <reference lib="webworker" />
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';
import type { Files } from './files';

export type Request_ = { files: Files; cache: string; modelBytes: number; texts: string[] };
export type Reply = { type: 'progress'; ratio: number } | { type: 'done'; vectors: Float32Array[] } | { type: 'error'; message: string };
const send = (r: Reply) => self.postMessage(r);
const MAX_TOKENS = 512;

/** 保存済みならそれを使い、なければ取得して保存する */
async function load(cache: Cache, url: string, bytes = 0): Promise<ArrayBuffer> {
  const hit = await cache.match(url);
  if (hit) return hit.arrayBuffer();
  let res: Response;
  try { res = await fetch(url, { cache: 'no-store' }); }
  catch { throw new Error('AIのファイルを取得できませんでした。通信できる場所でもう一度お試しください。'); }
  if (!res.ok || !res.body) throw new Error(`AIのファイルを取得できませんでした（${res.status}）。`);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (bytes) send({ type: 'progress', ratio: got / bytes });
  }
  if (bytes && got !== bytes) throw new Error('AIのファイルの取得が途中で切れました。もう一度お試しください。');
  const blob = new Blob(parts);
  parts.length = 0;
  await cache.put(url, new Response(blob));
  return blob.arrayBuffer();
}

async function embed({ files, cache: name, modelBytes, texts }: Request_): Promise<Float32Array[]> {
  for (const k of await caches.keys()) if (k.startsWith('ai-') && k !== name) await caches.delete(k);
  const cache = await caches.open(name);
  const text = async (url: string) => JSON.parse(new TextDecoder().decode(await load(cache, url)));
  const tok = new Tokenizer(await text(files.tokenizer), await text(files.config));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = await load(cache, files.wasm);
  const session = await ort.InferenceSession.create(new Uint8Array(await load(cache, files.model, modelBytes)));
  const out: Float32Array[] = [];
  for (const t of texts) {
    const ids = tok.encode(t).ids.slice(0, MAX_TOKENS);
    const tensor = (v: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [1, ids.length]);
    const r = (await session.run({ input_ids: tensor(ids), attention_mask: tensor(ids.map(() => 1)) }))[session.outputNames[0]];
    const d = r.dims[2], v = new Float32Array(d);
    (r.data as Float32Array).forEach((x, i) => { v[i % d] += x; });
    const len = Math.hypot(...v);
    out.push(v.map((x) => x / len));
  }
  return out;
}

self.onmessage = (e: MessageEvent<Request_>) => {
  embed(e.data).then((vectors) => send({ type: 'done', vectors }), (err) => send({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
};