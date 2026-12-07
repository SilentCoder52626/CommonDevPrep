/**
 * Builds interactive quizzes from the Markdown content. Every correct answer comes from the
 * user's own answer files: options are excerpts/titles of real questions, blanks are real key terms.
 */
import type { ContentIndex, Question } from '@/types/content';
import type { QuizAnswer, QuizItem, QuizMode, QuizSession, QuizSummary } from '@/types/progress';
import { createId, shuffle } from '@/utils/random';

export type McqDirection = 'mixed' | 'excerpt' | 'question';

export interface QuizConfig {
  mode: QuizMode;
  questionIds: string[];
  count: number;
  order: 'random' | 'sequential';
  label: string;
  direction?: McqDirection;
  secondsPerQuestion?: number;
}

export const quizModeLabels: Record<QuizMode, string> = {
  mcq: 'Multiple choice',
  cloze: 'Fill in the blanks',
  match: 'Match pairs',
  timed: 'Timed mock interview',
};

// ---------------------------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------------------------
const plain = (md: string): string => md.replace(/`([^`]*)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\s+/g, ' ').trim();

/** First one or two sentences of the summary, ≤ ~260 chars. */
export function excerptOf(q: Question, maxLength = 260): string {
  if (!q.summary) return '';
  const text = plain(q.summary);
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [text];
  let out = '';
  for (const s of sentences) {
    if (out && (out + s).length > maxLength) break;
    out += s;
  }
  out = out.trim() || text;
  return out.length > maxLength ? `${out.slice(0, maxLength - 1).trimEnd()}…` : out;
}

const STOP_WORDS = new Set(
  'what which when where while explain difference between would should could does their there with from into your about using used implement implemented handle handling work works mean means have this that these those them they then than versus other another without within across after before make makes made like also more most much many some such only very each every give example examples define describe important application applications approach'.split(
    ' ',
  ),
);

/** Significant words of a question title (used to mask give-away terms in options). */
export function titleTerms(title: string): string[] {
  return [
    ...new Set(
      plain(title)
        .toLowerCase()
        .split(/[^a-z0-9#+]+/)
        .filter((w) => w.length >= 4 && !STOP_WORDS.has(w)),
    ),
  ];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replaces each listed word (whole-word, case-insensitive, simple plural) with "•••". */
export function maskTerms(text: string, words: string[]): string {
  if (words.length === 0) return text;
  const re = new RegExp(`\\b(${words.map(escapeRe).join('|')})(e?s)?\\b`, 'gi');
  return text.replace(re, '•••');
}

// ---------------------------------------------------------------------------------------------
// Fill in the blanks: tokenizing the cloze paragraph
// ---------------------------------------------------------------------------------------------
export type ClozePart = { type: 'text'; value: string } | { type: 'term'; value: string; code: boolean; index: number };

export function clozeParts(markdown: string): ClozePart[] {
  const parts: ClozePart[] = [];
  const re = /\*\*([^*\n]{2,40})\*\*|`([^`\n]{2,40})`/g;
  let last = 0;
  let index = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markdown)) !== null) {
    if (m.index > last) parts.push({ type: 'text', value: markdown.slice(last, m.index) });
    parts.push({ type: 'term', value: m[1] ?? m[2], code: m[2] !== undefined, index: index++ });
    last = m.index + m[0].length;
  }
  if (last < markdown.length) parts.push({ type: 'text', value: markdown.slice(last) });
  return parts;
}

/** A term is a fair blank if it is short, not a label ("Principle:"), and not a numbered heading. */
export function isBlankable(term: string): boolean {
  const t = term.trim();
  return t.length >= 2 && t.length <= 32 && t.split(/\s+/).length <= 4 && !/[:.]$/.test(t) && !/^\d+[.)]/.test(t);
}

const blankableTerms = (q: Question): string[] =>
  q.cloze ? clozeParts(q.cloze).flatMap((p) => (p.type === 'term' && isBlankable(p.value) ? [p.value] : [])) : [];

export const normalizeAnswer = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s,;:.!?]+$/, '')
    .trim();

export const isEligible = (mode: QuizMode, q: Question): boolean =>
  mode === 'timed' ? true : mode === 'cloze' ? blankableTerms(q).length >= 2 : !!q.summary;

// ---------------------------------------------------------------------------------------------
// Building quizzes
// ---------------------------------------------------------------------------------------------
/** Picks `n` distractors, preferring the same topic, then the same Part, then anything. */
function distractors(index: ContentIndex, target: Question, n: number, accept: (q: Question) => boolean): string[] {
  const pool = index.questions.filter((q) => q.id !== target.id && accept(q));
  const tiers = [
    pool.filter((q) => q.partId === target.partId && q.topic === target.topic),
    pool.filter((q) => q.partId === target.partId && q.topic !== target.topic),
    pool.filter((q) => q.partId !== target.partId),
  ];
  const chosen: string[] = [];
  const seenExcerpts = new Set([excerptOf(target)]);
  for (const tier of tiers) {
    for (const q of shuffle(tier)) {
      if (chosen.length >= n) break;
      const ex = excerptOf(q);
      if (seenExcerpts.has(ex)) continue;
      seenExcerpts.add(ex);
      chosen.push(q.id);
    }
  }
  return chosen;
}

function buildItems(index: ContentIndex, config: QuizConfig, targets: Question[]): QuizItem[] {
  switch (config.mode) {
    case 'mcq':
      return targets.map((q, i) => {
        const direction = config.direction ?? 'mixed';
        const kind = direction === 'excerpt' ? 'mcq-excerpt' : direction === 'question' ? 'mcq-question' : i % 2 === 0 ? 'mcq-excerpt' : 'mcq-question';
        const optionIds = shuffle([q.id, ...distractors(index, q, 3, (x) => !!x.summary)]);
        return { kind, questionId: q.id, optionIds };
      });
    case 'cloze':
      return targets.map((q) => {
        const parts = clozeParts(q.cloze ?? '');
        const candidates = parts.flatMap((p) => (p.type === 'term' && isBlankable(p.value) ? [p.index] : []));
        const blanks = shuffle(candidates).slice(0, Math.min(4, candidates.length)).sort((a, b) => a - b);
        const answers = blanks.map((b) => (parts.find((p) => p.type === 'term' && p.index === b) as { value: string }).value);
        const extra = shuffle(
          index.questions
            .filter((x) => x.id !== q.id && x.partId === q.partId)
            .flatMap(blankableTerms)
            .filter((t) => !answers.some((a) => normalizeAnswer(a) === normalizeAnswer(t))),
        );
        const bank: string[] = [...answers];
        for (const t of extra) {
          if (bank.length >= answers.length + 3) break;
          if (!bank.some((b) => normalizeAnswer(b) === normalizeAnswer(t))) bank.push(t);
        }
        return { kind: 'cloze', questionId: q.id, blanks, bank: shuffle(bank) };
      });
    case 'match': {
      const rounds: string[][] = [];
      // Group by topic so each board is coherent; fall back to mixed boards for small topics.
      const ids = targets.map((q) => q.id);
      for (let i = 0; i < ids.length; i += 5) rounds.push(ids.slice(i, i + 5));
      if (rounds.length > 1 && rounds[rounds.length - 1].length < 3) {
        const tail = rounds.pop()!;
        rounds[rounds.length - 1].push(...tail);
      }
      return rounds.filter((r) => r.length >= 2).map((questionIds) => ({ kind: 'match', questionIds, rightOrder: shuffle(questionIds) }));
    }
    case 'timed':
      return targets.map((q) => ({ kind: 'timed', questionId: q.id }));
  }
}

export function eligibleCount(index: ContentIndex, mode: QuizMode, questionIds: string[]): number {
  return questionIds.filter((id) => {
    const q = index.byId.get(id);
    return q ? isEligible(mode, q) : false;
  }).length;
}

export function createQuiz(index: ContentIndex, config: QuizConfig): QuizSession | null {
  const eligible = config.questionIds.map((id) => index.byId.get(id)).filter((q): q is Question => !!q && isEligible(config.mode, q));
  const minimum = config.mode === 'match' ? 2 : 1;
  if (eligible.length < minimum) return null;
  const ordered = config.order === 'random' ? shuffle(eligible) : eligible;
  // Match pairs keeps topics together so boards are coherent.
  const targets =
    config.mode === 'match'
      ? ordered.slice(0, config.count).sort((a, b) => (a.partId + a.topic).localeCompare(b.partId + b.topic))
      : ordered.slice(0, config.count);
  const items = buildItems(index, config, targets);
  if (items.length === 0) return null;
  return {
    id: createId(),
    mode: config.mode,
    label: config.label,
    items,
    index: 0,
    answers: {},
    secondsPerQuestion: config.secondsPerQuestion,
    startedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------------------------
export function itemMaxScore(item: QuizItem): number {
  switch (item.kind) {
    case 'cloze':
      return item.blanks.length;
    case 'match':
      return item.questionIds.length;
    default:
      return 1;
  }
}

export function answerScore(answer: QuizAnswer): number {
  switch (answer.kind) {
    case 'mcq':
      return answer.correct ? 1 : 0;
    case 'cloze':
      return answer.correct;
    case 'match':
      return Math.max(0, answer.pairs - answer.mistakes);
    case 'timed':
      return answer.rating === 'confident' ? 1 : 0;
  }
}

export function summarizeQuiz(quiz: QuizSession): QuizSummary {
  let score = 0;
  let maxScore = 0;
  quiz.items.forEach((item, i) => {
    maxScore += itemMaxScore(item);
    const a = quiz.answers[i];
    if (a) score += answerScore(a);
  });
  return {
    id: quiz.id,
    mode: quiz.mode,
    label: quiz.label,
    finishedAt: quiz.finishedAt ?? new Date().toISOString(),
    items: quiz.items.length,
    score,
    maxScore,
  };
}

/** Question ids answered incorrectly (or rated below "Got it") — offered for another round. */
export function missedQuestionIds(quiz: QuizSession): string[] {
  const missed: string[] = [];
  quiz.items.forEach((item, i) => {
    const a = quiz.answers[i];
    if (!a) return;
    if (item.kind === 'match') {
      if (a.kind === 'match' && a.mistakes > 0) missed.push(...item.questionIds);
    } else if (answerScore(a) < itemMaxScore(item)) missed.push(item.questionId);
  });
  return [...new Set(missed)];
}
