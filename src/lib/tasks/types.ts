// The ways a card can be asked beyond "question and answer". A note keeps its
// question and answer as readable text (so it still works in Anki and in older
// versions); `task` says how to ask it. The core carries it untouched.

export const SUBJECTS = ['languages', 'maths', 'sciences', 'history', 'programming', 'music', 'humanities', 'general'] as const;
export type SubjectId = (typeof SUBJECTS)[number];

/** What a subject profile sets for a deck. Everything can be changed by hand. */
export interface StudyOptions {
  /** Nouns carry a colour and a mark for their gender. */
  genders?: boolean;
  /** Pinyin is coloured by tone; it fades as words are learned. */
  tones?: boolean;
  /** A new word is heard before it is seen. */
  listenFirst?: boolean;
  /** The deck's level, for stories, conversations and the reader. */
  level?: string;
  /** The worked example comes before the first question of its kind. */
  worked?: boolean;
  /** Names of notes: C D E or do re mi. */
  noteNames?: 'letters' | 'solfege';
}

export type Task =
  | { kind: 'value'; value: string; unit?: string; /** Share allowed either side: 0.01 is 1%. */ tolerance?: number; vars?: Record<string, { from: number; to: number; step?: number }>; steps?: string[] }
  | { kind: 'order'; items: string[] }
  | { kind: 'sort'; groups: { name: string; items: string[] }[] }
  | { kind: 'match'; pairs: [string, string][] }
  | { kind: 'equation'; equation: string }
  | { kind: 'spot'; image: string; x: number; y: number; r: number }
  | { kind: 'timeline'; year: number; near?: number; events?: { name: string; year: number }[] }
  | { kind: 'map'; country?: string; lat?: number; lon?: number }
  | { kind: 'table'; cols: string[]; rows: { name: string; cells: string[] }[] }
  | { kind: 'pair'; words: [string, string] }
  | { kind: 'strokes'; text: string }
  | { kind: 'code'; lang: string; code: string; ask: 'output' | 'line' | 'write'; line?: number; output?: string }
  | { kind: 'notes'; abc: string; ask: 'note' | 'interval' }
  | { kind: 'points'; points: string[]; need?: number }
  | { kind: 'quote'; text: string }
  | { kind: 'compare'; a: string; b: string; aspects: { aspect: string; a: string; b: string }[] };
export type TaskKind = Task['kind'];
export type TaskOf<K extends TaskKind> = Extract<Task, { kind: K }>;

export interface Mark {
  verdict: 'right' | 'nearly' | 'wrong';
  /** One short sentence, already in the app's language. */
  note?: string;
}

/** The exercises each subject offers first; every card can use any of them. */
export const OFFERS: Record<SubjectId, TaskKind[]> = {
  languages: ['table', 'pair', 'strokes', 'order', 'sort'],
  maths: ['value', 'order', 'sort'],
  sciences: ['spot', 'equation', 'order', 'sort', 'value'],
  history: ['timeline', 'map', 'match', 'order'],
  programming: ['code', 'order', 'match'],
  music: ['notes', 'sort', 'order'],
  humanities: ['points', 'quote', 'compare', 'match'],
  general: ['order', 'sort', 'match', 'points', 'value'],
};
export const ALL_KINDS: TaskKind[] = ['value', 'order', 'sort', 'match', 'equation', 'spot', 'timeline', 'map', 'table', 'pair', 'strokes', 'code', 'notes', 'points', 'quote', 'compare'];
