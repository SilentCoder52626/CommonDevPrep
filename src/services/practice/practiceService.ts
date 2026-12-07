import type { ContentIndex } from '@/types/content';
import type { PracticeConfig, PracticeSession, PracticeSource, ProgressState } from '@/types/progress';
import { getQuestionProgress } from '@/services/progress/progressStore';
import { topicKey } from '@/services/content/contentService';
import { createId, hashString, seededRandom, shuffle } from '@/utils/random';
import { dayKey } from '@/utils/date';

export const sourceLabels: Record<PracticeSource, string> = {
  all: 'All questions',
  part: 'One Part',
  topic: 'One topic',
  incomplete: 'Not yet completed',
  difficult: 'Difficult',
  bookmarked: 'Bookmarked',
  revision: 'Needs revision',
  custom: 'Selected questions',
};

/** All question ids matching a practice source (before limiting/shuffling). */
export function questionPool(index: ContentIndex, state: ProgressState, config: Pick<PracticeConfig, 'source' | 'partId' | 'topicKey' | 'questionIds'>): string[] {
  const status = (id: string) => getQuestionProgress(state, id);
  const all = index.questions;
  switch (config.source) {
    case 'all':
      return all.map((q) => q.id);
    case 'part':
      return all.filter((q) => q.partId === config.partId).map((q) => q.id);
    case 'topic':
      return all.filter((q) => topicKey(q.partId, q.topic) === config.topicKey).map((q) => q.id);
    case 'incomplete':
      return all.filter((q) => status(q.id).status !== 'confident').map((q) => q.id);
    case 'difficult':
      return all.filter((q) => status(q.id).status === 'difficult').map((q) => q.id);
    case 'revision':
      return all.filter((q) => status(q.id).status === 'revision').map((q) => q.id);
    case 'bookmarked':
      return all.filter((q) => status(q.id).bookmarked).map((q) => q.id);
    case 'custom':
      return (config.questionIds ?? []).filter((id) => index.byId.has(id));
  }
}

export function createSession(index: ContentIndex, state: ProgressState, config: PracticeConfig): PracticeSession | null {
  const pool = questionPool(index, state, config);
  if (pool.length === 0) return null;
  const ordered = config.order === 'random' ? shuffle(pool) : pool;
  const count = Math.max(1, Math.min(config.count || pool.length, pool.length));
  return {
    id: createId(),
    config: { ...config, label: config.label ?? describeConfig(index, config) },
    questionIds: ordered.slice(0, count),
    index: 0,
    results: {},
    startedAt: new Date().toISOString(),
  };
}

export function describeConfig(index: ContentIndex, config: PracticeConfig): string {
  if (config.source === 'part' && config.partId) {
    const part = index.partById.get(config.partId);
    return part ? `Part ${part.number}: ${part.title}` : sourceLabels.part;
  }
  if (config.source === 'topic' && config.topicKey) {
    return index.topics.find((t) => t.key === config.topicKey)?.name ?? sourceLabels.topic;
  }
  return sourceLabels[config.source];
}

/**
 * Daily practice: a stable set for today — revision and difficult questions first,
 * then questions not attempted yet, shuffled deterministically by date.
 */
export function dailySet(index: ContentIndex, state: ProgressState, size = 5, date = new Date()): string[] {
  const random = seededRandom(hashString(dayKey(date)));
  const byStatus = (s: string) => index.questions.filter((q) => getQuestionProgress(state, q.id).status === s).map((q) => q.id);
  const prioritized = [...shuffle(byStatus('difficult'), random), ...shuffle(byStatus('revision'), random)];
  const fresh = shuffle(byStatus('new'), random);
  return [...prioritized.slice(0, Math.ceil(size / 2)), ...fresh, ...prioritized.slice(Math.ceil(size / 2))].slice(0, size);
}

export function randomQuestionId(index: ContentIndex, exclude?: string): string | undefined {
  const candidates = index.questions.filter((q) => q.id !== exclude);
  return candidates[Math.floor(Math.random() * candidates.length)]?.id;
}
