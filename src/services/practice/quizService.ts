/**
 * Builds interactive quizzes from the Markdown content. Every correct answer comes from the
 * user's own answer files: options are excerpts/titles of real questions, blanks are real key terms.
 * Distractors are chosen by content similarity so wrong options are plausible, not random.
 */
import type { ContentIndex, Question } from '@/types/content';
import type { QuizAnswer, QuizItem, QuizMode, QuizSession, QuizSummary } from '@/types/progress';
import { createId, shuffle } from '@/utils/random';

/** mixed: all styles; interview: hand-written MCQs only; excerpt / question: generated from the answers. */
export type McqDirection = 'mixed' | 'interview' | 'excerpt' | 'question';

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

/** First sentences of `text` that fit in `maxLength` characters (cut with "…" if one sentence is longer). */
function clip(text: string, maxLength: number): string {
  // Split only where punctuation is followed by whitespace, so "r.IsReversed" or "GC.Collect()" stay intact.
  const sentences = text.split(/(?<=[.!?])\s+/);
  let out = '';
  for (const s of sentences) {
    if (out && `${out} ${s}`.length > maxLength) break;
    out = out ? `${out} ${s}` : s;
  }
  out = out.trim() || text;
  return out.length > maxLength ? `${out.slice(0, maxLength - 1).trimEnd()}…` : out;
}

/** First one or two sentences of the summary, ≤ ~260 chars. */
export function excerptOf(q: Question, maxLength = 260): string {
  return q.summary ? clip(plain(q.summary), maxLength) : '';
}

const STOP_WORDS = new Set(
  'what which when where while explain difference between would should could does their there with from into your about using used implement implemented handle handling work works mean means have this that these those them they then than versus other another without within across after before make makes made like also more most much many some such only very each every give example examples define describe important application applications approach'.split(
    ' ',
  ),
);

/** A word to hide in an excerpt. `exact` terms are code identifiers and are matched case-sensitively. */
export interface MaskTerm {
  word: string;
  exact: boolean;
}

/**
 * Give-away terms of a question title: code identifiers (`ToList()`, `Task.WhenAll()`) are masked
 * exactly as written, so "Count() may count all rows" keeps its prose verb; other significant
 * words are masked case-insensitively.
 */
export function titleTerms(title: string): MaskTerm[] {
  const terms = new Map<string, MaskTerm>();
  for (const [, code] of title.matchAll(/`([^`]+)`/g)) {
    for (const id of code.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []) {
      if (id.length >= 2) terms.set(`=${id}`, { word: id, exact: true });
    }
  }
  const prose = plain(title.replace(/`[^`]*`/g, ' '))
    .toLowerCase()
    .split(/[^a-z0-9#+]+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  for (const w of prose) terms.set(`~${w}`, { word: w, exact: false });
  return [...terms.values()];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replaces each listed term (whole word, simple plural) with "•••". */
export function maskTerms(text: string, terms: MaskTerm[]): string {
  let out = text;
  const exact = terms.filter((t) => t.exact).map((t) => escapeRe(t.word));
  const loose = terms.filter((t) => !t.exact).map((t) => escapeRe(t.word));
  if (exact.length) out = out.replace(new RegExp(`\\b(${exact.join('|')})(e?s)?\\b`, 'g'), '•••');
  if (loose.length) out = out.replace(new RegExp(`\\b(${loose.join('|')})(e?s)?\\b`, 'gi'), '•••');
  // A masked multi-word term ("INNER JOIN", "Unit of Work") reads as one gap, not a row of them.
  return out.replace(/•••(?:[\s/-]+•••)+/g, '•••');
}

// ---------------------------------------------------------------------------------------------
// Practice excerpts: a passage of the answer that stays readable once its give-away terms are masked
// ---------------------------------------------------------------------------------------------
/** Share of words hidden by masking (0–1). */
const maskedShare = (masked: string): number => {
  const words = masked.split(/\s+/).filter(Boolean);
  return words.length ? words.filter((w) => w.includes('•••')).length / words.length : 1;
};

/** Above this share an excerpt stops reading as prose, so another passage of the answer is preferred. */
const READABLE_SHARE = 0.12;

/** Prose passages of an answer in document order: paragraphs and list items, without code, tables or headings. */
function answerPassages(markdown: string): string[] {
  const out: string[] = [];
  let fence = false;
  let block: string[] = [];
  const flush = () => {
    const text = block.join(' ').trim();
    block = [];
    if (text) out.push(text);
  };
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      flush();
      fence = !fence;
      continue;
    }
    if (fence) continue;
    if (!line.trim() || /^\s*(#|\||>)/.test(line)) {
      flush();
      continue;
    }
    const item = line.match(/^\s*(?:[-*+]|\d+\.)\s+(.*)$/);
    if (item) {
      flush();
      block.push(item[1]);
    } else block.push(line.trim());
  }
  flush();
  return out
    // drop a leading label ("**Pitfalls:**", "**Note**:") but keep bold lead sentences
    .map((p) => plain(p.replace(/^\*\*[^*]{1,40}?:\*\*\s*|^\*\*[^*]{1,40}?\*\*:\s*/, '')))
    .filter((p) => p.length >= 60 && !/:$/.test(p));
}

export interface PracticeExcerpt {
  /** The passage as written. */
  text: string;
  /** The same passage with the question's give-away terms masked. */
  masked: string;
}

const excerptCache = new WeakMap<Question, Map<number, PracticeExcerpt>>();

/**
 * The excerpt shown in multiple choice and match pairs. It is the opening summary when that stays readable
 * after masking; when the title's terms *are* the content (e.g. "Explain INNER JOIN, LEFT JOIN…"), masking
 * would leave mostly "•••", so the first passage of the answer that reads cleanly is used instead (or the
 * least-masked one if none does).
 */
export function practiceExcerpt(q: Question, maxLength = 260): PracticeExcerpt {
  let byLength = excerptCache.get(q);
  if (!byLength) excerptCache.set(q, (byLength = new Map()));
  const cached = byLength.get(maxLength);
  if (cached) return cached;

  const terms = titleTerms(q.title);
  const candidates = [excerptOf(q, maxLength), ...answerPassages(q.answerMarkdown).slice(0, 12).map((p) => clip(p, maxLength))]
    .filter((t, i, all) => t && all.indexOf(t) === i)
    .map((text) => ({ text, masked: maskTerms(text, terms) }));
  const result =
    candidates.find((c) => maskedShare(c.masked) <= READABLE_SHARE) ??
    candidates.reduce<PracticeExcerpt | undefined>((best, c) => (!best || maskedShare(c.masked) < maskedShare(best.masked) ? c : best), undefined) ??
    { text: '', masked: '' };
  byLength.set(maxLength, result);
  return result;
}

// ---------------------------------------------------------------------------------------------
// Similarity: picks distractors that are about the same thing as the question
// ---------------------------------------------------------------------------------------------
const SIMILARITY_STOP = new Set(
  'the and for are but not you can use how why who its it\'s was were been being has had did does any all one two into onto over under ensure should would could will just than then them when what which where how'.split(' '),
);

const tokens = (text: string): string[] =>
  plain(text)
    .toLowerCase()
    .split(/[^a-z0-9#+]+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w) && !SIMILARITY_STOP.has(w));

type Vector = Map<string, number>;

interface SimilarityModel {
  /** Title + summary, title weighted double. */
  full: Map<string, Vector>;
  /** Title only: detects questions that ask the same thing. */
  title: Map<string, Vector>;
}

const models = new WeakMap<ContentIndex, SimilarityModel>();

function similarityModel(index: ContentIndex): SimilarityModel {
  const cached = models.get(index);
  if (cached) return cached;
  const docs = index.questions.map((q) => ({ id: q.id, title: tokens(q.title), summary: tokens(q.summary ?? '') }));
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set([...d.title, ...d.summary])) df.set(w, (df.get(w) ?? 0) + 1);
  const idf = (w: string) => Math.log((docs.length + 1) / ((df.get(w) ?? 0) + 1)) + 1;
  const vectorize = (weighted: Array<[string[], number]>): Vector => {
    const v: Vector = new Map();
    for (const [words, weight] of weighted) for (const w of words) v.set(w, (v.get(w) ?? 0) + weight * idf(w));
    const norm = Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)) || 1;
    for (const [w, x] of v) v.set(w, x / norm);
    return v;
  };
  const model: SimilarityModel = {
    full: new Map(docs.map((d) => [d.id, vectorize([[d.title, 2], [d.summary, 1]])])),
    title: new Map(docs.map((d) => [d.id, vectorize([[d.title, 1]])])),
  };
  models.set(index, model);
  return model;
}

function cosine(a: Vector | undefined, b: Vector | undefined): number {
  if (!a || !b) return 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  let sum = 0;
  for (const [w, x] of small) sum += x * (large.get(w) ?? 0);
  return sum;
}

/**
 * Two questions ask the same thing (e.g. "How would you find duplicate records using LINQ?" and
 * "Find duplicate records in a collection using LINQ") when their titles are nearly identical and
 * their answers overlap too; a shared word alone ("pipeline" in middleware vs CI/CD) is not enough.
 * Putting such a pair in one item would make it ambiguous. Related-but-distinct questions
 * (DI vs Service Locator) stay apart, since they make the best distractors.
 */
export function areNearDuplicates(index: ContentIndex, a: Question, b: Question): boolean {
  const m = similarityModel(index);
  const title = cosine(m.title.get(a.id), m.title.get(b.id));
  const content = cosine(m.full.get(a.id), m.full.get(b.id));
  return title >= 0.95 || (title >= 0.72 && content >= 0.25) || (!!a.summary && (excerptOf(a) === excerptOf(b) || practiceExcerpt(a).text === practiceExcerpt(b).text));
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

const hasMcqs = (q: Question): boolean => (q.mcqs?.length ?? 0) > 0;

export const isEligible = (mode: QuizMode, q: Question, direction: McqDirection = 'mixed'): boolean => {
  switch (mode) {
    case 'timed':
      return true;
    case 'cloze':
      return blankableTerms(q).length >= 2;
    case 'match':
      return !!q.summary;
    case 'mcq':
      return direction === 'interview' ? hasMcqs(q) : direction === 'mixed' ? !!q.summary || hasMcqs(q) : !!q.summary;
  }
};

// ---------------------------------------------------------------------------------------------
// Building quizzes
// ---------------------------------------------------------------------------------------------
/**
 * Picks `n` distractors that are plausibly about the same subject: ranked by content similarity
 * with a bonus for the same topic and Part, never a question that asks the same thing as the
 * target (or as another chosen distractor). A little shuffling among the closest keeps repeats fresh.
 */
function distractors(index: ContentIndex, target: Question, n: number, accept: (q: Question) => boolean): string[] {
  const m = similarityModel(index);
  const targetVector = m.full.get(target.id);
  const ranked = index.questions
    .filter((q) => q.id !== target.id && accept(q) && !areNearDuplicates(index, q, target))
    .map((q) => ({
      q,
      score:
        cosine(targetVector, m.full.get(q.id)) +
        (q.partId === target.partId && q.topic === target.topic ? 0.3 : q.partId === target.partId ? 0.1 : 0),
    }))
    .sort((a, b) => b.score - a.score);

  const shortlist = shuffle(ranked.slice(0, n + 2)).concat(ranked.slice(n + 2));
  const chosen: Question[] = [];
  for (const { q } of shortlist) {
    if (chosen.length >= n) break;
    if (chosen.some((c) => areNearDuplicates(index, c, q))) continue;
    chosen.push(q);
  }
  return chosen.map((q) => q.id);
}

function buildItems(index: ContentIndex, config: QuizConfig, targets: Question[]): QuizItem[] {
  switch (config.mode) {
    case 'mcq':
      return targets.map((q, i): QuizItem => {
        const direction = config.direction ?? 'mixed';
        // Mixed rotates interview → excerpt → question, falling back to what the question supports.
        const wanted =
          direction === 'mixed' ? (['mcq-interview', 'mcq-excerpt', 'mcq-question'] as const)[i % 3] : direction === 'interview' ? 'mcq-interview' : direction === 'excerpt' ? 'mcq-excerpt' : 'mcq-question';
        const kind = wanted === 'mcq-interview' && !hasMcqs(q) ? 'mcq-excerpt' : wanted !== 'mcq-interview' && !q.summary ? 'mcq-interview' : wanted;
        if (kind === 'mcq-interview') {
          const mcqIndex = Math.floor(Math.random() * q.mcqs.length);
          return { kind, questionId: q.id, mcqIndex, optionOrder: shuffle(q.mcqs[mcqIndex].options.map((_, k) => k)) };
        }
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
      // Targets arrive grouped by topic so each board is coherent. A question is never put on a
      // board with one that asks the same thing, since their excerpts would be interchangeable.
      const rounds: Question[][] = [];
      const fits = (round: Question[], q: Question) => round.length < 5 && !round.some((r) => areNearDuplicates(index, r, q));
      for (const q of targets) {
        const open = rounds.find((r) => fits(r, q));
        if (open) open.push(q);
        else rounds.push([q]);
      }
      const last = rounds[rounds.length - 1];
      if (rounds.length > 1 && last.length < 3) {
        const host = rounds[rounds.length - 2];
        if (last.every((q) => !host.some((h) => areNearDuplicates(index, h, q)))) host.push(...rounds.pop()!);
      }
      return rounds
        .filter((r) => r.length >= 2)
        .map((r) => {
          const questionIds = r.map((q) => q.id);
          return { kind: 'match', questionIds, rightOrder: shuffle(questionIds) };
        });
    }
    case 'timed':
      return targets.map((q) => ({ kind: 'timed', questionId: q.id }));
  }
}

export function eligibleCount(index: ContentIndex, mode: QuizMode, questionIds: string[], direction?: McqDirection): number {
  return questionIds.filter((id) => {
    const q = index.byId.get(id);
    return q ? isEligible(mode, q, direction) : false;
  }).length;
}

export function createQuiz(index: ContentIndex, config: QuizConfig): QuizSession | null {
  const eligible = config.questionIds
    .map((id) => index.byId.get(id))
    .filter((q): q is Question => !!q && isEligible(config.mode, q, config.direction));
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
