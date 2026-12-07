import type { ContentIndex, Question } from '@/types/content';
import { markdownToPlainText, stripInlineMarkdown } from '@/utils/text';

interface SearchDoc {
  question: Question;
  title: string;
  topic: string;
  part: string;
  body: string;
  bodyLower: string;
}

export interface SearchResult {
  question: Question;
  score: number;
  /** Plain-text snippet around the first answer match (or the title). */
  snippet: string;
  matchedIn: 'title' | 'topic' | 'answer';
}

const cache = new WeakMap<ContentIndex, SearchDoc[]>();

function getDocs(index: ContentIndex): SearchDoc[] {
  let docs = cache.get(index);
  if (!docs) {
    docs = index.questions.map((q) => {
      const body = markdownToPlainText([q.prompt ?? '', q.answerMarkdown].join('\n'));
      return {
        question: q,
        title: `${q.label} ${stripInlineMarkdown(q.title)} ${q.answerHeading}`.toLowerCase(),
        topic: q.topic.toLowerCase(),
        part: `part ${q.partNumber} ${q.partTitle}`.toLowerCase(),
        body,
        bodyLower: body.toLowerCase(),
      };
    });
    cache.set(index, docs);
  }
  return docs;
}

/** Splits a query into terms; "quoted phrases" stay together. */
export function parseQuery(query: string): string[] {
  const terms: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(query.toLowerCase())) !== null) {
    const term = (m[1] ?? m[2]).trim();
    if (term.length > 0) terms.push(term);
  }
  return terms;
}

const countOccurrences = (haystack: string, needle: string, cap = 10): number => {
  let count = 0;
  let pos = haystack.indexOf(needle);
  while (pos !== -1 && count < cap) {
    count++;
    pos = haystack.indexOf(needle, pos + needle.length);
  }
  return count;
};

function makeSnippet(body: string, bodyLower: string, terms: string[], radius = 90): string {
  let first = -1;
  for (const t of terms) {
    const pos = bodyLower.indexOf(t);
    if (pos !== -1 && (first === -1 || pos < first)) first = pos;
  }
  if (first === -1) return body.slice(0, radius * 2) + (body.length > radius * 2 ? '…' : '');
  const start = Math.max(0, first - radius);
  const end = Math.min(body.length, first + radius);
  return `${start > 0 ? '…' : ''}${body.slice(start, end).trim()}${end < body.length ? '…' : ''}`;
}

export function search(index: ContentIndex, query: string, limit = 200): SearchResult[] {
  const terms = parseQuery(query);
  if (terms.length === 0) return [];
  const results: SearchResult[] = [];

  for (const doc of getDocs(index)) {
    let score = 0;
    let all = true;
    let titleHit = false;
    let topicHit = false;
    for (const term of terms) {
      const inTitle = countOccurrences(doc.title, term);
      const inTopic = doc.topic.includes(term) ? 1 : 0;
      const inPart = doc.part.includes(term) ? 1 : 0;
      const inBody = countOccurrences(doc.bodyLower, term);
      if (inTitle + inTopic + inPart + inBody === 0) {
        all = false;
        break;
      }
      titleHit ||= inTitle > 0;
      topicHit ||= inTopic > 0;
      score += inTitle * 12 + inTopic * 5 + inPart * 2 + Math.min(inBody, 6);
    }
    if (!all) continue;
    if (doc.title.includes(terms.join(' '))) score += 20; // whole query appears in the title
    results.push({
      question: doc.question,
      score,
      snippet: makeSnippet(doc.body, doc.bodyLower, terms),
      matchedIn: titleHit ? 'title' : topicHit ? 'topic' : 'answer',
    });
  }

  return results.sort((a, b) => b.score - a.score || a.question.order - b.question.order).slice(0, limit);
}
