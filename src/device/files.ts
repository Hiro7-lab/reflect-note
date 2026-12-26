import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

/** モデルを差し替えるときは番号を上げる。古い保存分は次の利用時に消える */
export const CACHE = 'ai-ruri-v3-70m-1';
const at = (p: string) => new URL(p, new URL(import.meta.env.BASE_URL, self.location.href)).href;
/** 開いているページ（Workerではない側）で絶対URLにする */
export const files = () => ({ model: at('ai/model_int8.onnx'), tokenizer: at('ai/tokenizer.json'), config: at('ai/tokenizer_config.json'), wasm: new URL(wasm, document.baseURI).href });
export type Files = ReturnType<typeof files>;
/** 途中で切れたファイルを保存しないための確認用 */
export const MODEL_BYTES = 70684662;
export const DOWNLOAD_MB = 92;