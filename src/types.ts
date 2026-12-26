export type Category = 'other_good' | 'self_improve' | 'self_good';
export const CATEGORIES: Category[] = ['other_good', 'self_improve', 'self_good'];
export const CATEGORY_LABEL: Record<Category, string> = {
  other_good: '他人の良さ',
  self_improve: '自分の改善点',
  self_good: '自分の良さ',
};

export const DEFAULT_TAGS = ['傾聴', '質問力', '表現力', '気遣い', '非言語表現', '積極性', '集団での会話', '関係構築', '緊張・焦り'];
export const SIZE_SCENES = ['1対1', '3〜4人', '5人以上'];
export const RELATION_SCENES = ['初対面', '親しい友達', '知人・同級生', '職場・バイト', '家族'];

export interface Memo {
  text: string;
  /** 出来事の日付 YYYY-MM-DD（日本時間） */
  date: string;
  people: string[];
  scenes: string[];
  /** 気づきに整理済みか */
  sorted: boolean;
}

export interface Insight {
  memoIds: string[];
  category: Category;
  text: string;
  tags: string[];
  date: string;
  event: string;
  emotion: string;
  thought: string;
  valueHypothesis: string;
  practice: string;
  /** 本人が確認・確定したか。false はAIの下書き */
  confirmed: boolean;
  source: 'ai' | 'me';
  /** AIが示した根拠の引用が原文に見つからなかった */
  quoteMissing?: boolean;
  /** 端末内AIが分類に迷った */
  unsure?: boolean;
}

export type HypothesisStatus = 'ai' | 'exploring' | 'confirmed' | 'denied';
export const STATUS_LABEL: Record<HypothesisStatus, string> = {
  ai: 'AIの仮説',
  exploring: '深掘り中',
  confirmed: '本人確認済み',
  denied: '否定',
};
export interface Hypothesis {
  text: string;
  status: HypothesisStatus;
  held: boolean;
  /** 根拠となる気づきのID */
  evidence: string[];
  /** 本人確認した日 */
  confirmedDate?: string;
}

export interface Question { text: string; answer: string; memoIds: string[] }
export interface Action { text: string; insightId: string; done: boolean; result: string; doneDate?: string }
export interface Conversation { title: string; hypothesisId?: string }
export interface Message { conversationId: string; role: 'me' | 'ai'; text: string }
export interface Report { period: 'week' | 'month'; start: string; end: string; aiText: string }

export interface KindMap {
  memo: Memo;
  insight: Insight;
  hypothesis: Hypothesis;
  question: Question;
  action: Action;
  conversation: Conversation;
  message: Message;
  report: Report;
}
export type Kind = keyof KindMap;
export const KINDS: Kind[] = ['memo', 'insight', 'hypothesis', 'question', 'action', 'conversation', 'message', 'report'];

export interface Rec<K extends Kind = Kind> {
  id: string;
  kind: K;
  data: KindMap[K];
  createdAt: string;
  updatedAt: string;
  /** 削除済み。data は空にして中身を残さない */
  deleted: boolean;
  /** クラウドへ未送信 */
  dirty: boolean;
}

/** ChatGPTへのコピー依頼。アプリが再読み込みされても続きから貼り付けられるよう保存する */
export type Job =
  | { type: 'organize'; memoIds: string[] }
  | { type: 'hypothesis'; insightIds: string[] }
  | { type: 'report'; reportId: string }
  | { type: 'coach'; conversationId: string };
