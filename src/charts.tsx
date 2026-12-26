import { CATEGORIES, CATEGORY_LABEL, type Category } from './types';
import { monthLabel, type Counts, type Stats } from './logic';

export const COLOR: Record<Category, string> = { other_good: '#176f48', self_improve: '#dc7f6e', self_good: '#8a6bb8' };

/** 主分類は排他的なので円グラフにできる */
export function CategoryDonut({ counts, onPick }: { counts: Counts; onPick: (c: Category) => void }) {
  const total = CATEGORIES.reduce((s, c) => s + counts[c], 0);
  const R = 42, L = 2 * Math.PI * R;
  const shown = CATEGORIES.filter((c) => counts[c] > 0);
  let at = 0;
  return (
    <div className="donut">
      <svg viewBox="0 0 120 120" role="img" aria-label={`気づき${total}件の内訳`}>
        {shown.map((c) => {
          const len = (counts[c] / total) * L, gap = shown.length > 1 ? 2 : 0, start = at;
          at += len;
          return <circle key={c} cx="60" cy="60" r={R} fill="none" stroke={COLOR[c]} strokeWidth="18"
            strokeDasharray={`${Math.max(len - gap, 0.5)} ${L}`} strokeDashoffset={-start} transform="rotate(-90 60 60)" />;
        })}
        <text x="60" y="60" textAnchor="middle" className="donut-n">{total}</text>
        <text x="60" y="76" textAnchor="middle" className="donut-l">気づき（件）</text>
      </svg>
      <ul className="legend">
        {CATEGORIES.map((c) => (
          <li key={c}><button disabled={!counts[c]} onClick={() => onPick(c)}>
            <i style={{ background: COLOR[c] }} />{CATEGORY_LABEL[c]}
            <b>{counts[c]}件</b><small>{Math.round((counts[c] / total) * 100)}%</small>
          </button></li>
        ))}
      </ul>
    </div>
  );
}

export function TagCompare({ tags, onPick }: { tags: Stats['tags']; onPick: (tag: string) => void }) {
  const series = ['other_good', 'self_improve'] as const;
  const max = Math.max(1, ...tags.flatMap((t) => series.map((s) => t[s])));
  return (
    <div className="bars">
      <div className="bar-legend">{series.map((s) => <span key={s}><i style={{ background: COLOR[s] }} />{CATEGORY_LABEL[s]}</span>)}</div>
      {tags.map((t) => (
        <button key={t.tag} className="bar-row" onClick={() => onPick(t.tag)}
          aria-label={`${t.tag} 他人の良さ${t.other_good}件 自分の改善点${t.self_improve}件 根拠を見る`}>
          <span className="bar-name">{t.tag}</span>
          <span className="bar-pair">
            {series.map((s) => (
              <span key={s} className="bar-line"><i style={{ width: `${(t[s] / max) * 85}%`, background: COLOR[s] }} /><em>{t[s]}</em></span>
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}

export function SceneBars({ scenes, onPick }: { scenes: Stats['scenes']; onPick: (scene: string) => void }) {
  const max = Math.max(1, ...scenes.map((s) => s.count));
  return (
    <div className="bars">
      {scenes.map((s) => (
        <button key={s.scene} className="bar-row" onClick={() => onPick(s.scene)} aria-label={`${s.scene} ${s.count}件 メモを見る`}>
          <span className="bar-name">{s.scene}</span>
          <span className="bar-pair"><span className="bar-line"><i style={{ width: `${(s.count / max) * 85}%`, background: '#5f7f67' }} /><em>{s.count}</em></span></span>
        </button>
      ))}
    </div>
  );
}

export function MonthColumns({ data }: { data: { month: string; count: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <ol className="columns" aria-label="月別のメモ件数">
      {data.map((d) => (
        <li key={d.month} aria-label={`${monthLabel(d.month)} ${d.count}件`}>
          <em>{d.count}</em>
          <i style={{ height: `${(d.count / max) * 84}px` }} />
          <span>{Number(d.month.slice(5, 7))}月</span>
        </li>
      ))}
    </ol>
  );
}
