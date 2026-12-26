/** 端末内AIの整理。文の分割・引用・タグは規則で行い、AIには1文ごとの分類だけを任せる */
import type { Category, Insight, Memo } from '../types';
import weights from './weights.json';

type Label = Category | 'none';
export interface Guess { label: Label; sure: number; second: Label }
/** これより自信が低い分類は、確認画面で目印を付ける */
const SURE = 0.6;

/** 「」の中の句点では区切らない。文は原文から一字も変えない */
export function splitSentences(text: string): string[] {
  const out: string[] = [];
  let cur = '', depth = 0;
  const push = () => { const t = cur.trim(); if (/[\p{L}\p{N}]/u.test(t)) out.push(t); cur = ''; };
  for (const c of text) {
    if (c === '\n') { depth = 0; push(); continue; }
    if ('「『（('.includes(c)) depth++;
    else if ('」』）)'.includes(c)) depth = Math.max(0, depth - 1);
    cur += c;
    if (!depth && '。！？!?'.includes(c)) push();
  }
  push();
  return out;
}

export function classify(vec: ArrayLike<number>): Guess {
  const x = weights.mean.map((m, i) => (vec[i] - m) / weights.scale);
  const z = weights.w.map((w) => x.reduce((s, v, i) => s + v * w[i], w[x.length]));
  const max = Math.max(...z), e = z.map((v) => Math.exp(v - max)), sum = e.reduce((a, b) => a + b, 0);
  const rank = e.map((v, k) => ({ label: weights.labels[k] as Label, p: v / sum })).sort((a, b) => b.p - a.p);
  return { label: rank[0].label, sure: rank[0].p, second: rank[1].label };
}

const TAG_RULES: [string, RegExp][] = [
  ['緊張・焦り', /緊張|焦|不安|慌て|あせ[っりる]/],
  ['質問力', /質問|たずね|尋ね|問いかけ|話を振/],
  ['傾聴', /(話|意見|相談|悩み|理由).{0,8}(聞[いけくか]|受け止め)|聞き役|聞き方|さえぎ|遮[っり]|うなず/],
  ['非言語表現', /笑顔|表情|目を見|うなず|声が小|早口|態度/],
  ['気遣い', /気遣|気づか|気配り|気を配|手伝|助け|かば[っう]|励ま|思いやり|話を振/],
  ['表現力', /説明|伝え|伝わ|言い方|話し方|発表|言葉/],
  ['積極性', /自分から|勇気|話しかけ|声をかけ|積極|意見を言/],
  ['関係構築', /仲直り|仲良|打ち解け|お礼|感謝|謝[るりっ]|あいさつ|挨拶|名前を/],
  ['集団での会話', /会議|ゼミ|グループ|みんな|全員|飲み会|集団|の輪|輪に/],
];
export function guessTags(sentence: string, scenes: string[]): string[] {
  const tags = TAG_RULES.filter(([, re]) => re.test(sentence)).map(([t]) => t);
  if (scenes.includes('5人以上')) tags.push('集団での会話');
  return [...new Set(tags)].slice(0, 3);
}

/** 気づきの下書きを作る。left は状況の説明などと判断して入れなかった文 */
export function toInsights(memoId: string, memo: Memo, sentences: string[], guesses: Guess[]): { insights: Insight[]; left: string[] } {
  const insights: Insight[] = [], left: string[] = [];
  sentences.forEach((s, i) => {
    const g = guesses[i];
    // 「どれでもない」に自信がないときは、取りこぼさず次の候補で出して本人に確かめてもらう
    const label = g.label === 'none' && g.sure < SURE ? g.second : g.label;
    if (label === 'none') { left.push(s); return; }
    insights.push({
      memoIds: [memoId], category: label, text: s.replace(/。$/, ''), date: memo.date, tags: guessTags(s, memo.scenes),
      event: '', emotion: '', thought: '', valueHypothesis: '', practice: '',
      confirmed: false, source: 'ai', unsure: g.label === 'none' || g.sure < SURE,
    });
  });
  return { insights, left };
}