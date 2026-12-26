import { describe, expect, it } from 'vitest';
import { classify, guessTags, splitSentences, toInsights, type Guess } from '../src/device/classify';
import weights from '../src/device/weights.json';
import type { Memo } from '../src/types';

const memo: Memo = { text: '', date: '2026-12-21', people: [], scenes: [], sorted: false };
const g = (label: Guess['label'], sure = 0.9, second: Guess['second'] = 'none'): Guess => ({ label, sure, second });

describe('端末内AIの整理', () => {
  it('文に分ける。かぎかっこの中では区切らず、原文を変えない', () => {
    expect(splitSentences('先輩が「どう思う？話して。」と聞いていた。うれしかった！\n\n次は私も')).toEqual(['先輩が「どう思う？話して。」と聞いていた。', 'うれしかった！', '次は私も']);
    expect(splitSentences('。。。\n！？')).toEqual([]);
  });
  it('閉じ忘れたかっこは改行までにとどめる', () => {
    expect(splitSentences('「あ。い\nう。え。')).toEqual(['「あ。い', 'う。', 'え。']);
  });
  it('重みの形がそろい、確率の高い順に分類する', () => {
    expect(weights.w.every((w) => w.length === weights.mean.length + 1)).toBe(true);
    const r = classify(weights.mean);
    expect(r.sure).toBeGreaterThan(0.25);
    expect(r.second).not.toBe(r.label);
  });
  it('気づきは原文の文そのもの。説明の文は除き、迷った文には印を付ける', () => {
    const r = toInsights('m1', memo, ['話を最後まで聞けた。', '雨だった。', '迷う文。', '説明かもしれない文。'], [g('self_good'), g('none'), g('other_good', 0.4), g('none', 0.4, 'self_improve')]);
    expect(r.insights.map((i) => [i.text, i.category, i.unsure, i.confirmed])).toEqual([
      ['話を最後まで聞けた', 'self_good', false, false], ['迷う文', 'other_good', true, false], ['説明かもしれない文', 'self_improve', true, false]]);
    expect(r.left).toEqual(['雨だった。']);
  });
  it('タグは3つまで', () => {
    expect(guessTags('緊張して質問できなかった', [])).toEqual(['緊張・焦り', '質問力']);
    expect(guessTags('昼はパスタを食べた', ['5人以上'])).toEqual(['集団での会話']);
    expect(guessTags('会議で緊張し、質問も説明もできず笑顔も消えた', []).length).toBe(3);
  });
});