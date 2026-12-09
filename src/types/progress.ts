export type Rating = 'confident' | 'revision' | 'difficult';

/** "new" = not attempted. "confident" counts as completed. */
export type QuestionStatus = 'new' | Rating;

export interface ReviewEntry {
  rating: Rating;
  at: string;
  source: 'practice' | 'reading';
}

export interface QuestionProgress {
  status: QuestionStatus;
  bookmarked: boolean;
  note: string;
  noteUpdatedAt?: string;
  lastViewedAt?: string;
  viewCount: number;
  /** Most recent ratings first (capped). */
  reviews: ReviewEntry[];
  updatedAt?: string;
}

export type ActivityType = 'viewed' | 'rated' | 'completed' | 'bookmarked' | 'noted';

export interface ActivityEntry {
  type: ActivityType;
  questionId: string;
  at: string;
  rating?: Rating;
}

export type PracticeSource = 'all' | 'part' | 'topic' | 'incomplete' | 'difficult' | 'bookmarked' | 'revision' | 'custom';

export interface PracticeConfig {
  source: PracticeSource;
  partId?: string;
  /** "partId::topic" key */
  topicKey?: string;
  count: number;
  order: 'random' | 'sequential';
  hideContext: boolean;
  /** Explicit list (daily practice, "practise these again"). */
  questionIds?: string[];
  label?: string;
}

export interface PracticeSession {
  id: string;
  config: PracticeConfig;
  questionIds: string[];
  index: number;
  results: Record<string, Rating>;
  startedAt: string;
  finishedAt?: string;
}

export interface PracticeSummary {
  id: string;
  label: string;
  startedAt: string;
  finishedAt: string;
  total: number;
  attempted: number;
  confident: number;
  revision: number;
  difficult: number;
}

// ---------------------------------------------------------------------------------------------
// Interactive quiz modes (generated from the Markdown content)
// ---------------------------------------------------------------------------------------------
export type QuizMode = 'mcq' | 'cloze' | 'match' | 'timed';

export type QuizItem =
  /** Show a question; choose which excerpt comes from its answer. Options are question ids. */
  | { kind: 'mcq-excerpt'; questionId: string; optionIds: string[] }
  /** Show an excerpt; choose the question it answers. Options are question ids. */
  | { kind: 'mcq-question'; questionId: string; optionIds: string[] }
  /** Hand-written interview MCQ `mcqIndex` of the question; `optionOrder` lists its option indexes in display order. */
  | { kind: 'mcq-interview'; questionId: string; mcqIndex: number; optionOrder: number[] }
  /** Fill blanked key terms; `blanks` are token indexes in the cloze paragraph, `bank` the word chips. */
  | { kind: 'cloze'; questionId: string; blanks: number[]; bank: string[] }
  /** Match questions (left) to excerpts (right, shuffled order). */
  | { kind: 'match'; questionIds: string[]; rightOrder: string[] }
  /** Answer out loud against a countdown, then self-rate. */
  | { kind: 'timed'; questionId: string };

export type QuizAnswer =
  | { kind: 'mcq'; choiceId: string; correct: boolean }
  | { kind: 'cloze'; values: string[]; correct: number; total: number }
  | { kind: 'match'; mistakes: number; pairs: number }
  | { kind: 'timed'; rating: Rating; elapsedSeconds: number };

export interface QuizSession {
  id: string;
  mode: QuizMode;
  label: string;
  items: QuizItem[];
  index: number;
  /** Keyed by item index. */
  answers: Record<number, QuizAnswer>;
  secondsPerQuestion?: number;
  startedAt: string;
  finishedAt?: string;
}

export interface QuizSummary {
  id: string;
  mode: QuizMode;
  label: string;
  finishedAt: string;
  items: number;
  /** Points scored / available (mcq: correct answers, cloze: blanks, match: pairs without mistakes, timed: "Got it"). */
  score: number;
  maxScore: number;
}

/** Per-question record of objective quiz results (independent of the self-rated status). */
export interface QuizStat {
  attempts: number;
  correct: number;
  lastAt: string;
  lastCorrect: boolean;
}

export interface ProgressState {
  version: 1;
  questions: Record<string, QuestionProgress>;
  lastVisited?: { questionId: string; partId: string; at: string };
  activity: ActivityEntry[];
  activeSession?: PracticeSession;
  sessionHistory: PracticeSummary[];
  activeQuiz?: QuizSession;
  quizHistory: QuizSummary[];
  quizStats: Record<string, QuizStat>;
}

export type FontSize = 'sm' | 'md' | 'lg' | 'xl';
export type ReadingWidth = 'narrow' | 'comfortable' | 'wide';
export type ThemePreference = 'light' | 'dark' | 'system';
export type CodeTheme = 'midnight' | 'daylight';

export interface Settings {
  fontSize: FontSize;
  readingWidth: ReadingWidth;
  theme: ThemePreference;
  codeTheme: CodeTheme;
  collapseLongCode: boolean;
  hideContextInPractice: boolean;
  defaultSessionSize: number;
  /** Desktop only: hide the navigation sidebar to give the reading area the full width. */
  sidebarHidden: boolean;
}
