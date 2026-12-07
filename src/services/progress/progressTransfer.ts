/**
 * Export / import of learning progress.
 *
 * Pure functions (no DOM, no store access) so the rules are easy to reason about and test:
 * - createExportFile: snapshot → versioned JSON document
 * - parseImportFile:   untrusted text → validated, sanitized progress + a summary for preview
 * - mergeProgress:     combine two progress states without losing data
 */
import type {
  ActivityEntry,
  PracticeSummary,
  ProgressState,
  QuestionProgress,
  QuestionStatus,
  QuizMode,
  QuizStat,
  QuizSummary,
  Rating,
  ReviewEntry,
  Settings,
} from '@/types/progress';

export const EXPORT_APP_ID = 'devprep';
export const EXPORT_FORMAT = 1;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_NOTE_LENGTH = 8000;
const MAX_REVIEWS = 20;
const MAX_ACTIVITY = 60;
const MAX_SESSIONS = 30;

export interface ExportFile {
  app: typeof EXPORT_APP_ID;
  format: typeof EXPORT_FORMAT;
  exportedAt: string;
  summary: ProgressSummary;
  progress: ProgressState;
  settings: Settings;
}

export interface ProgressSummary {
  records: number;
  completed: number;
  revision: number;
  difficult: number;
  bookmarks: number;
  notes: number;
  sessions: number;
  quizzes: number;
}

export interface ParsedImport {
  progress: ProgressState;
  /** Raw settings object if the file contained one (validated later by the settings store). */
  settings: unknown;
  exportedAt?: string;
  summary: ProgressSummary;
  /** Records whose question id is not in the current content (kept, but not shown). */
  unknownQuestionIds: number;
  /** Entries dropped because they were malformed. */
  skippedEntries: number;
}

export type ParseResult = { ok: true; value: ParsedImport } | { ok: false; error: string };

// ---------------------------------------------------------------------------------------------
// Summary + export
// ---------------------------------------------------------------------------------------------
export function summarize(state: ProgressState): ProgressSummary {
  const records = Object.values(state.questions);
  return {
    records: records.length,
    completed: records.filter((q) => q.status === 'confident').length,
    revision: records.filter((q) => q.status === 'revision').length,
    difficult: records.filter((q) => q.status === 'difficult').length,
    bookmarks: records.filter((q) => q.bookmarked).length,
    notes: records.filter((q) => q.note.trim()).length,
    sessions: state.sessionHistory.length,
    quizzes: state.quizHistory.length,
  };
}

export function createExportFile(progress: ProgressState, settings: Settings, now = new Date()): ExportFile {
  return {
    app: EXPORT_APP_ID,
    format: EXPORT_FORMAT,
    exportedAt: now.toISOString(),
    summary: summarize(progress),
    progress,
    settings,
  };
}

export function exportFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `devprep-progress-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

// ---------------------------------------------------------------------------------------------
// Parsing + sanitizing untrusted input
// ---------------------------------------------------------------------------------------------
const STATUSES: readonly QuestionStatus[] = ['new', 'confident', 'revision', 'difficult'];
const RATINGS: readonly Rating[] = ['confident', 'revision', 'difficult'];
const ACTIVITY_TYPES: readonly ActivityEntry['type'][] = ['viewed', 'rated', 'completed', 'bookmarked', 'noted'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIsoDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const optionalDate = (v: unknown): string | undefined => (isIsoDate(v) ? v : undefined);
const QUESTION_ID = /^part-\d+-[a-z0-9-]+$/;

function sanitizeReview(raw: unknown): ReviewEntry | null {
  if (!isObject(raw) || !RATINGS.includes(raw.rating as Rating) || !isIsoDate(raw.at)) return null;
  return { rating: raw.rating as Rating, at: raw.at, source: raw.source === 'reading' ? 'reading' : 'practice' };
}

function sanitizeQuestion(raw: unknown): QuestionProgress | null {
  if (!isObject(raw)) return null;
  const reviews = Array.isArray(raw.reviews) ? raw.reviews.map(sanitizeReview).filter((r): r is ReviewEntry => r !== null) : [];
  return {
    status: STATUSES.includes(raw.status as QuestionStatus) ? (raw.status as QuestionStatus) : 'new',
    bookmarked: raw.bookmarked === true,
    note: typeof raw.note === 'string' ? raw.note.slice(0, MAX_NOTE_LENGTH) : '',
    noteUpdatedAt: optionalDate(raw.noteUpdatedAt),
    lastViewedAt: optionalDate(raw.lastViewedAt),
    viewCount: typeof raw.viewCount === 'number' && raw.viewCount >= 0 ? Math.floor(raw.viewCount) : 0,
    reviews: reviews.slice(0, MAX_REVIEWS),
    updatedAt: optionalDate(raw.updatedAt),
  };
}

function sanitizeActivity(raw: unknown): ActivityEntry | null {
  if (!isObject(raw) || !ACTIVITY_TYPES.includes(raw.type as ActivityEntry['type'])) return null;
  if (typeof raw.questionId !== 'string' || !isIsoDate(raw.at)) return null;
  return {
    type: raw.type as ActivityEntry['type'],
    questionId: raw.questionId,
    at: raw.at,
    rating: RATINGS.includes(raw.rating as Rating) ? (raw.rating as Rating) : undefined,
  };
}

function sanitizeSummary(raw: unknown): PracticeSummary | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || !isIsoDate(raw.startedAt) || !isIsoDate(raw.finishedAt)) return null;
  const n = (v: unknown) => (typeof v === 'number' && v >= 0 ? Math.floor(v) : 0);
  return {
    id: raw.id,
    label: typeof raw.label === 'string' ? raw.label.slice(0, 200) : 'Practice session',
    startedAt: raw.startedAt,
    finishedAt: raw.finishedAt,
    total: n(raw.total),
    attempted: n(raw.attempted),
    confident: n(raw.confident),
    revision: n(raw.revision),
    difficult: n(raw.difficult),
  };
}

const QUIZ_MODES: readonly QuizMode[] = ['mcq', 'cloze', 'match', 'timed'];

function sanitizeQuizSummary(raw: unknown): QuizSummary | null {
  if (!isObject(raw) || typeof raw.id !== 'string' || !QUIZ_MODES.includes(raw.mode as QuizMode) || !isIsoDate(raw.finishedAt)) return null;
  const n = (v: unknown) => (typeof v === 'number' && v >= 0 ? Math.floor(v) : 0);
  return {
    id: raw.id,
    mode: raw.mode as QuizMode,
    label: typeof raw.label === 'string' ? raw.label.slice(0, 200) : 'Quiz',
    finishedAt: raw.finishedAt,
    items: n(raw.items),
    score: n(raw.score),
    maxScore: n(raw.maxScore),
  };
}

function sanitizeQuizStat(raw: unknown): QuizStat | null {
  if (!isObject(raw) || !isIsoDate(raw.lastAt)) return null;
  const attempts = typeof raw.attempts === 'number' && raw.attempts >= 0 ? Math.floor(raw.attempts) : 0;
  const correct = typeof raw.correct === 'number' && raw.correct >= 0 ? Math.min(Math.floor(raw.correct), attempts) : 0;
  return { attempts, correct, lastAt: raw.lastAt, lastCorrect: raw.lastCorrect === true };
}

/**
 * Accepts the current export format ({ app, format, progress, settings }), the earlier
 * format ({ exportedAt, progress, settings }), or a bare progress object.
 */
export function parseImportFile(text: string, knownQuestionIds: ReadonlySet<string>): ParseResult {
  if (text.length > MAX_FILE_BYTES) return { ok: false, error: 'The file is larger than 5 MB, so it is not a DevPrep progress export.' };

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not valid JSON. Choose a file created with “Export progress”.' };
  }
  if (!isObject(json)) return { ok: false, error: 'The file does not contain DevPrep progress.' };

  if (json.app !== undefined && json.app !== EXPORT_APP_ID) return { ok: false, error: 'This JSON file was not created by DevPrep.' };
  if (typeof json.format === 'number' && json.format > EXPORT_FORMAT)
    return { ok: false, error: 'This export comes from a newer version of DevPrep and cannot be read here.' };

  const rawProgress = isObject(json.progress) ? json.progress : json;
  if (rawProgress.version !== 1 || !isObject(rawProgress.questions))
    return { ok: false, error: 'The file does not contain DevPrep progress (missing version or question records).' };

  let skipped = 0;
  const questions: Record<string, QuestionProgress> = {};
  for (const [id, raw] of Object.entries(rawProgress.questions)) {
    const record = QUESTION_ID.test(id) ? sanitizeQuestion(raw) : null;
    if (record) questions[id] = record;
    else skipped++;
  }

  const listOf = <T,>(raw: unknown, sanitize: (v: unknown) => T | null): T[] => {
    if (!Array.isArray(raw)) return [];
    const out: T[] = [];
    for (const item of raw) {
      const value = sanitize(item);
      if (value) out.push(value);
      else skipped++;
    }
    return out;
  };

  const lastVisited =
    isObject(rawProgress.lastVisited) &&
    typeof rawProgress.lastVisited.questionId === 'string' &&
    typeof rawProgress.lastVisited.partId === 'string' &&
    isIsoDate(rawProgress.lastVisited.at)
      ? { questionId: rawProgress.lastVisited.questionId, partId: rawProgress.lastVisited.partId, at: rawProgress.lastVisited.at }
      : undefined;

  const quizStats: Record<string, QuizStat> = {};
  if (isObject(rawProgress.quizStats)) {
    for (const [id, raw] of Object.entries(rawProgress.quizStats)) {
      const stat = QUESTION_ID.test(id) ? sanitizeQuizStat(raw) : null;
      if (stat) quizStats[id] = stat;
      else skipped++;
    }
  }

  // Active (unfinished) sessions and quizzes are device-specific and are not imported.
  const progress: ProgressState = {
    version: 1,
    questions,
    lastVisited,
    activity: listOf(rawProgress.activity, sanitizeActivity).slice(0, MAX_ACTIVITY),
    sessionHistory: listOf(rawProgress.sessionHistory, sanitizeSummary).slice(0, MAX_SESSIONS),
    quizHistory: listOf(rawProgress.quizHistory, sanitizeQuizSummary).slice(0, MAX_SESSIONS),
    quizStats,
  };

  return {
    ok: true,
    value: {
      progress,
      settings: json.settings,
      exportedAt: optionalDate(json.exportedAt),
      summary: summarize(progress),
      unknownQuestionIds: Object.keys(questions).filter((id) => !knownQuestionIds.has(id)).length,
      skippedEntries: skipped,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Merge
// ---------------------------------------------------------------------------------------------
const time = (iso?: string): number => (iso ? Date.parse(iso) || 0 : 0);
const latest = (a?: string, b?: string): string | undefined => (time(a) >= time(b) ? a ?? b : b);

function mergeQuestion(current: QuestionProgress, incoming: QuestionProgress): QuestionProgress {
  // The more recently updated record decides status and bookmark; notes are compared on their own timestamp.
  const newer = time(incoming.updatedAt) > time(current.updatedAt) ? incoming : current;
  const noteFromIncoming = time(incoming.noteUpdatedAt) > time(current.noteUpdatedAt);

  const seen = new Set<string>();
  const reviews = [...current.reviews, ...incoming.reviews]
    .filter((r) => {
      const key = `${r.at}|${r.rating}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => time(b.at) - time(a.at))
    .slice(0, MAX_REVIEWS);

  return {
    status: newer.status,
    bookmarked: newer.bookmarked,
    note: noteFromIncoming ? incoming.note : current.note,
    noteUpdatedAt: noteFromIncoming ? incoming.noteUpdatedAt : current.noteUpdatedAt,
    lastViewedAt: latest(current.lastViewedAt, incoming.lastViewedAt),
    viewCount: Math.max(current.viewCount, incoming.viewCount),
    reviews,
    updatedAt: latest(current.updatedAt, incoming.updatedAt),
  };
}

/** Combines two progress states. Nothing from either side is lost except where both edited the same question (newer wins). */
export function mergeProgress(current: ProgressState, incoming: ProgressState): ProgressState {
  const questions: Record<string, QuestionProgress> = { ...current.questions };
  for (const [id, record] of Object.entries(incoming.questions)) {
    questions[id] = questions[id] ? mergeQuestion(questions[id], record) : record;
  }

  const activityKeys = new Set<string>();
  const activity = [...current.activity, ...incoming.activity]
    .filter((a) => {
      const key = `${a.type}|${a.questionId}|${a.at}`;
      if (activityKeys.has(key)) return false;
      activityKeys.add(key);
      return true;
    })
    .sort((a, b) => time(b.at) - time(a.at))
    .slice(0, MAX_ACTIVITY);

  const sessionIds = new Set(current.sessionHistory.map((s) => s.id));
  const sessionHistory = [...current.sessionHistory, ...incoming.sessionHistory.filter((s) => !sessionIds.has(s.id))]
    .sort((a, b) => time(b.finishedAt) - time(a.finishedAt))
    .slice(0, MAX_SESSIONS);

  const lastVisited =
    current.lastVisited && incoming.lastVisited
      ? time(incoming.lastVisited.at) > time(current.lastVisited.at)
        ? incoming.lastVisited
        : current.lastVisited
      : (current.lastVisited ?? incoming.lastVisited);

  const quizIds = new Set(current.quizHistory.map((q) => q.id));
  const quizHistory = [...current.quizHistory, ...incoming.quizHistory.filter((q) => !quizIds.has(q.id))]
    .sort((a, b) => time(b.finishedAt) - time(a.finishedAt))
    .slice(0, MAX_SESSIONS);

  // Quiz stats: keep the record with more attempts (attempt counts only grow on one device).
  const quizStats: Record<string, QuizStat> = { ...current.quizStats };
  for (const [id, stat] of Object.entries(incoming.quizStats)) {
    const mine = quizStats[id];
    if (!mine || stat.attempts > mine.attempts || (stat.attempts === mine.attempts && time(stat.lastAt) > time(mine.lastAt))) quizStats[id] = stat;
  }

  return {
    version: 1,
    questions,
    activity,
    sessionHistory,
    lastVisited,
    activeSession: current.activeSession,
    activeQuiz: current.activeQuiz,
    quizHistory,
    quizStats,
  };
}
