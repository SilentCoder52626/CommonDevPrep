import { storage } from '@/services/storage/storage';
import { createPersistentStore } from '@/services/storage/createPersistentStore';
import type {
  ActivityEntry,
  PracticeSession,
  PracticeSummary,
  ProgressState,
  QuestionProgress,
  QuestionStatus,
  QuizAnswer,
  QuizSession,
  QuizSummary,
  Rating,
} from '@/types/progress';

const MAX_ACTIVITY = 60;
const MAX_REVIEWS = 20;
const MAX_SESSIONS = 30;

export const emptyQuestionProgress: QuestionProgress = Object.freeze({
  status: 'new',
  bookmarked: false,
  note: '',
  viewCount: 0,
  reviews: [],
}) as QuestionProgress;

const initialState = (): ProgressState => ({ version: 1, questions: {}, activity: [], sessionHistory: [], quizHistory: [], quizStats: {} });

function normalize(raw: unknown): ProgressState {
  if (!raw || typeof raw !== 'object') return initialState();
  const value = raw as Partial<ProgressState>;
  if (value.version !== 1) return initialState();
  return {
    version: 1,
    questions: value.questions && typeof value.questions === 'object' ? value.questions : {},
    lastVisited: value.lastVisited,
    activity: Array.isArray(value.activity) ? value.activity : [],
    activeSession: value.activeSession,
    sessionHistory: Array.isArray(value.sessionHistory) ? value.sessionHistory : [],
    activeQuiz: value.activeQuiz && Array.isArray(value.activeQuiz.items) ? value.activeQuiz : undefined,
    quizHistory: Array.isArray(value.quizHistory) ? value.quizHistory : [],
    quizStats: value.quizStats && typeof value.quizStats === 'object' ? value.quizStats : {},
  };
}

export const progressStore = createPersistentStore<ProgressState>(storage, 'progress', initialState, normalize);

const now = (): string => new Date().toISOString();

export function getQuestionProgress(state: ProgressState, id: string): QuestionProgress {
  return state.questions[id] ?? emptyQuestionProgress;
}

function updateQuestion(
  state: ProgressState,
  id: string,
  patch: (current: QuestionProgress) => Partial<QuestionProgress>,
  activity?: ActivityEntry,
): ProgressState {
  const current = getQuestionProgress(state, id);
  const next: QuestionProgress = { ...current, ...patch(current), updatedAt: now() };
  return {
    ...state,
    questions: { ...state.questions, [id]: next },
    activity: activity ? pushActivity(state.activity, activity) : state.activity,
  };
}

function pushActivity(list: ActivityEntry[], entry: ActivityEntry): ActivityEntry[] {
  const head = list[0];
  // Collapse repeated views of the same question into one entry.
  if (head && entry.type === 'viewed' && head.type === 'viewed' && head.questionId === entry.questionId) {
    return [entry, ...list.slice(1)];
  }
  return [entry, ...list].slice(0, MAX_ACTIVITY);
}

const addReview = (reviews: ReviewList, rating: Rating, source: 'practice' | 'reading'): ReviewList =>
  [{ rating, at: now(), source }, ...reviews].slice(0, MAX_REVIEWS);
type ReviewList = QuestionProgress['reviews'];

export const progressActions = {
  recordView(questionId: string, partId: string): void {
    progressStore.setState((state) => {
      const at = now();
      const next = updateQuestion(
        state,
        questionId,
        (q) => ({ lastViewedAt: at, viewCount: q.viewCount + 1 }),
        { type: 'viewed', questionId, at },
      );
      return { ...next, lastVisited: { questionId, partId, at } };
    });
  },

  /** Rate a question (practice or reading). "confident" marks it completed. */
  rate(questionId: string, rating: Rating, source: 'practice' | 'reading' = 'practice'): void {
    progressStore.setState((state) =>
      updateQuestion(
        state,
        questionId,
        (q) => ({ status: rating, reviews: addReview(q.reviews, rating, source) }),
        { type: rating === 'confident' ? 'completed' : 'rated', questionId, at: now(), rating },
      ),
    );
  },

  /** Explicit status change from reading mode toggles ("Mark completed", "Mark difficult"). */
  setStatus(questionId: string, status: QuestionStatus): void {
    if (status === 'new') {
      progressStore.setState((state) => updateQuestion(state, questionId, () => ({ status: 'new' })));
      return;
    }
    progressActions.rate(questionId, status, 'reading');
  },

  toggleBookmark(questionId: string): boolean {
    let bookmarked = false;
    progressStore.setState((state) => {
      bookmarked = !getQuestionProgress(state, questionId).bookmarked;
      return updateQuestion(
        state,
        questionId,
        () => ({ bookmarked }),
        bookmarked ? { type: 'bookmarked', questionId, at: now() } : undefined,
      );
    });
    return bookmarked;
  },

  setNote(questionId: string, note: string): void {
    const trimmed = note.replace(/\s+$/, '');
    progressStore.setState((state) =>
      updateQuestion(
        state,
        questionId,
        () => ({ note: trimmed, noteUpdatedAt: now() }),
        trimmed ? { type: 'noted', questionId, at: now() } : undefined,
      ),
    );
  },

  startSession(session: PracticeSession): void {
    progressStore.setState((state) => ({ ...state, activeSession: session }));
  },

  updateSession(patch: Partial<PracticeSession>): void {
    progressStore.setState((state) =>
      state.activeSession ? { ...state, activeSession: { ...state.activeSession, ...patch } } : state,
    );
  },

  recordSessionResult(questionId: string, rating: Rating): void {
    progressStore.setState((state) => {
      if (!state.activeSession) return state;
      return {
        ...state,
        activeSession: { ...state.activeSession, results: { ...state.activeSession.results, [questionId]: rating } },
      };
    });
    progressActions.rate(questionId, rating, 'practice');
  },

  /** Ends the active session, stores its summary in history, and returns the summary. */
  finishSession(): PracticeSummary | null {
    let summary: PracticeSummary | null = null;
    progressStore.setState((state) => {
      const session = state.activeSession;
      if (!session) return state;
      summary = summarizeSession(session);
      return {
        ...state,
        activeSession: { ...session, finishedAt: summary.finishedAt },
        sessionHistory: summary.attempted > 0 ? [summary, ...state.sessionHistory].slice(0, MAX_SESSIONS) : state.sessionHistory,
      };
    });
    return summary;
  },

  discardSession(): void {
    progressStore.setState((state) => ({ ...state, activeSession: undefined }));
  },

  resetAll(): void {
    progressStore.replace(initialState());
  },

  exportState(): ProgressState {
    return progressStore.getState();
  },

  // ----- Interactive quizzes -----
  startQuiz(quiz: QuizSession): void {
    progressStore.setState((state) => ({ ...state, activeQuiz: quiz }));
  },

  setQuizIndex(index: number): void {
    progressStore.setState((state) =>
      state.activeQuiz ? { ...state, activeQuiz: { ...state.activeQuiz, index: Math.max(0, Math.min(state.activeQuiz.items.length - 1, index)) } } : state,
    );
  },

  /**
   * Records the answer to one quiz item and the objective result per question.
   * Quiz results never change a question's self-rated status (only timed mode's explicit rating does).
   */
  answerQuizItem(itemIndex: number, answer: QuizAnswer, results: Array<{ questionId: string; correct: boolean }>): void {
    progressStore.setState((state) => {
      if (!state.activeQuiz || state.activeQuiz.answers[itemIndex]) return state;
      const at = now();
      const quizStats = { ...state.quizStats };
      for (const r of results) {
        const prev = quizStats[r.questionId] ?? { attempts: 0, correct: 0, lastAt: at, lastCorrect: false };
        quizStats[r.questionId] = { attempts: prev.attempts + 1, correct: prev.correct + (r.correct ? 1 : 0), lastAt: at, lastCorrect: r.correct };
      }
      return { ...state, quizStats, activeQuiz: { ...state.activeQuiz, answers: { ...state.activeQuiz.answers, [itemIndex]: answer } } };
    });
    if (answer.kind === 'timed') {
      const item = progressStore.getState().activeQuiz?.items[itemIndex];
      if (item?.kind === 'timed') progressActions.rate(item.questionId, answer.rating, 'practice');
    }
  },

  finishQuiz(summary: QuizSummary): void {
    progressStore.setState((state) => {
      if (!state.activeQuiz) return state;
      const history = Object.keys(state.activeQuiz.answers).length > 0 ? [summary, ...state.quizHistory].slice(0, MAX_SESSIONS) : state.quizHistory;
      return { ...state, quizHistory: history, activeQuiz: { ...state.activeQuiz, finishedAt: summary.finishedAt } };
    });
  },

  discardQuiz(): void {
    progressStore.setState((state) => ({ ...state, activeQuiz: undefined }));
  },

  /** Replaces all progress with an already validated state (see progressTransfer.ts). */
  replaceState(next: ProgressState): void {
    progressStore.replace(next);
  },
};

export function summarizeSession(session: PracticeSession): PracticeSummary {
  const ratings = Object.values(session.results);
  return {
    id: session.id,
    label: session.config.label ?? 'Practice session',
    startedAt: session.startedAt,
    finishedAt: session.finishedAt ?? now(),
    total: session.questionIds.length,
    attempted: ratings.length,
    confident: ratings.filter((r) => r === 'confident').length,
    revision: ratings.filter((r) => r === 'revision').length,
    difficult: ratings.filter((r) => r === 'difficult').length,
  };
}
