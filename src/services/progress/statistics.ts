import type { ContentIndex, Part } from '@/types/content';
import type { ProgressState, QuestionStatus } from '@/types/progress';
import { getQuestionProgress } from './progressStore';
import { topicKey } from '@/services/content/contentService';

export interface StatusCounts {
  total: number;
  confident: number;
  revision: number;
  difficult: number;
  new: number;
}

export interface PartStats extends StatusCounts {
  part: Part;
  percent: number;
  /** First question in the Part that is not completed (for "Continue"). */
  nextQuestionId: string | undefined;
}

export interface WeakArea {
  key: string;
  partId: string;
  partNumber: number;
  topic: string;
  total: number;
  attempted: number;
  difficult: number;
  revision: number;
  /** Non-confident ratings recorded in review history for this topic. */
  struggles: number;
  score: number;
}

const emptyCounts = (): StatusCounts => ({ total: 0, confident: 0, revision: 0, difficult: 0, new: 0 });

export function statusOf(state: ProgressState, id: string): QuestionStatus {
  return getQuestionProgress(state, id).status;
}

export function countStatuses(state: ProgressState, ids: readonly string[]): StatusCounts {
  const counts = emptyCounts();
  for (const id of ids) {
    counts.total++;
    counts[statusOf(state, id)]++;
  }
  return counts;
}

export function partStats(index: ContentIndex, state: ProgressState): PartStats[] {
  return index.parts.map((part) => {
    const counts = countStatuses(state, part.questionIds);
    return {
      ...counts,
      part,
      percent: counts.total ? Math.round((counts.confident / counts.total) * 100) : 0,
      nextQuestionId: part.questionIds.find((id) => statusOf(state, id) !== 'confident'),
    };
  });
}

export function overview(index: ContentIndex, state: ProgressState) {
  const counts = countStatuses(state, index.questions.map((q) => q.id));
  let bookmarked = 0;
  let notes = 0;
  for (const q of index.questions) {
    const p = getQuestionProgress(state, q.id);
    if (p.bookmarked) bookmarked++;
    if (p.note.trim()) notes++;
  }
  return {
    ...counts,
    parts: index.parts.length,
    completed: counts.confident,
    remaining: counts.total - counts.confident,
    bookmarked,
    notes,
    percent: counts.total ? Math.round((counts.confident / counts.total) * 100) : 0,
  };
}

/** Topics where the user most often struggles (Difficult / Needs revision now or in history). */
export function weakAreas(index: ContentIndex, state: ProgressState, limit = 6): WeakArea[] {
  const map = new Map<string, WeakArea>();
  for (const q of index.questions) {
    const key = topicKey(q.partId, q.topic);
    const area =
      map.get(key) ??
      ({ key, partId: q.partId, partNumber: q.partNumber, topic: q.topic, total: 0, attempted: 0, difficult: 0, revision: 0, struggles: 0, score: 0 } as WeakArea);
    const p = getQuestionProgress(state, q.id);
    area.total++;
    if (p.status !== 'new') area.attempted++;
    if (p.status === 'difficult') area.difficult++;
    if (p.status === 'revision') area.revision++;
    area.struggles += p.reviews.filter((r) => r.rating !== 'confident').length;
    map.set(key, area);
  }
  return [...map.values()]
    .map((a) => ({ ...a, score: a.difficult * 3 + a.revision * 2 + a.struggles }))
    .filter((a) => a.difficult + a.revision > 0)
    .sort((a, b) => b.score - a.score || b.difficult - a.difficult)
    .slice(0, limit);
}
