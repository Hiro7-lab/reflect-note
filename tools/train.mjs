// 分類器の学習と評価。実行: npm run train
// ブラウザと同じ onnxruntime-web(WASM) で意味ベクトルを作り、多クラスのロジスティック回帰を学習する。
import fs from 'node:fs';
import * as ort from 'onnxruntime-web/wasm';
import { Tokenizer } from '@huggingface/tokenizers';
import { lines, test, train } from './sentences.mjs';

const at = (p) => new URL(p, import.meta.url);
const json = (p) => JSON.parse(fs.readFileSync(at(p), 'utf8'));
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmBinary = fs.readFileSync(at('../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'));
const tok = new Tokenizer(json('../public/ai/tokenizer.json'), json('../public/ai/tokenizer_config.json'));
const session = await ort.InferenceSession.create(fs.readFileSync(at('../public/ai/model_int8.onnx')));

async function embed(text) {
  const ids = tok.encode(text).ids;
  const t = (v) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [1, ids.length]);
  const out = (await session.run({ input_ids: t(ids), attention_mask: t(ids.map(() => 1)) }))[session.outputNames[0]];
  const d = out.dims[2], v = new Array(d).fill(0);
  out.data.forEach((x, i) => { v[i % d] += x; });
  const len = Math.hypot(...v);
  return v.map((x) => x / len);
}
const all = async (xs) => { const o = []; for (const x of xs) o.push(await embed(x.t)); return o; };

const LABELS = ['other_good', 'self_improve', 'self_good', 'none'];
const tr = lines(train), te = lines(test);
const seen = new Set(tr.map((r) => r.t));
if (te.some((r) => seen.has(r.t))) throw new Error('評価用の文が学習用に混ざっています');
const t0 = Date.now(), A = await all(tr);
console.log('dim', A[0].length, ((Date.now() - t0) / tr.length).toFixed(0) + 'ms/文');
const B = await all(te), d = A[0].length;
const mean = A[0].map((_, j) => A.reduce((s, r) => s + r[j], 0) / A.length);
const scale = Math.sqrt(A.reduce((s, r) => s + r.reduce((q, v, j) => q + (v - mean[j]) ** 2, 0), 0) / A.length);
const X = A.map((r) => r.map((v, j) => (v - mean[j]) / scale)), ys = tr.map((r) => r.y);
function prob(W, x) {
  const z = W.map((w) => w[d] + x.reduce((s, v, j) => s + v * w[j], 0)), m = Math.max(...z), e = z.map((v) => Math.exp(v - m)), S = e.reduce((a, b) => a + b);
  return e.map((v) => v / S);
}
function fit(X, ys, l2) {
  const W = LABELS.map(() => new Float64Array(d + 1));
  for (let e = 0; e < 400; e++) {
    const G = LABELS.map(() => new Float64Array(d + 1));
    X.forEach((x, n) => prob(W, x).forEach((p, k) => { const g = p - (LABELS[k] === ys[n] ? 1 : 0); for (let j = 0; j < d; j++) G[k][j] += g * x[j]; G[k][d] += g; }));
    W.forEach((w, k) => { for (let j = 0; j <= d; j++) w[j] -= 2 * (G[k][j] / X.length + (j < d ? l2 * w[j] : 0)); });
  }
  return W;
}
const top = (W, x) => { const p = prob(W, x), k = p.indexOf(Math.max(...p)); return [LABELS[k], p[k]]; };
// 正則化の強さは、学習用の文の5分割検証だけで決める
let best = { hit: -1, l2: 0 };
for (const l2 of [0.003, 0.01, 0.03]) {
  let hit = 0;
  for (let c = 0; c < 5; c++) {
    const W = fit(X.filter((_, i) => i % 5 !== c), ys.filter((_, i) => i % 5 !== c), l2);
    X.forEach((x, i) => { if (i % 5 === c && top(W, x)[0] === ys[i]) hit++; });
  }
  console.log('5分割検証 l2=' + l2, `${hit}/${X.length}`);
  if (hit >= best.hit) best = { hit, l2 };
}
const W = fit(X, ys, best.l2);
let hit = 0;
te.forEach((r, i) => {
  const [p, c] = top(W, B[i].map((v, j) => (v - mean[j]) / scale));
  if (p === r.y) hit++; else console.log('誤り', r.y, '→', p, c.toFixed(2), r.t);
});
console.log(`評価用の文 ${hit}/${te.length}`);
const r5 = (v) => Number(v.toFixed(5));
fs.writeFileSync(at('../src/device/weights.json'), JSON.stringify({ labels: LABELS, mean: mean.map(r5), scale: r5(scale), w: W.map((w) => [...w].map(r5)) }) + '\n');
