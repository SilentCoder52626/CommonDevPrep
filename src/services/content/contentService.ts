import type { ContentDocument, ContentIndex } from '@/types/content';

const CONTENT_URL = `${import.meta.env.BASE_URL}content/content.json`;

export const topicKey = (partId: string, topic: string): string => `${partId}::${topic}`;

export function buildIndex(document: ContentDocument): ContentIndex {
  const questions = [...document.questions].sort((a, b) => a.order - b.order);
  const parts = [...document.parts].sort((a, b) => a.number - b.number);
  const topics: ContentIndex['topics'] = [];
  for (const part of parts) {
    for (const t of part.topics) topics.push({ key: topicKey(part.id, t.name), partId: part.id, name: t.name, count: t.count });
  }
  return {
    document,
    parts,
    questions,
    byId: new Map(questions.map((q) => [q.id, q])),
    partById: new Map(parts.map((p) => [p.id, p])),
    topics,
  };
}

function isContentDocument(value: unknown): value is ContentDocument {
  const doc = value as ContentDocument | null;
  return !!doc && Array.isArray(doc.parts) && Array.isArray(doc.questions);
}

export async function loadContent(signal?: AbortSignal): Promise<ContentIndex> {
  const response = await fetch(CONTENT_URL, { signal, cache: 'no-cache' });
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? 'The content index was not found. Run "npm run content" to generate it from the Markdown files.'
        : `Loading content failed (HTTP ${response.status}).`,
    );
  }
  const json: unknown = await response.json();
  if (!isContentDocument(json)) throw new Error('The content index has an unexpected format. Regenerate it with "npm run content".');
  if (json.questions.length === 0) throw new Error('No questions were found in the Markdown sources.');
  return buildIndex(json);
}

/** Questions of the same Part, in order — used for previous/next navigation. */
export function neighbours(index: ContentIndex, questionId: string): { previous?: string; next?: string } {
  const pos = index.questions.findIndex((q) => q.id === questionId);
  if (pos < 0) return {};
  return { previous: index.questions[pos - 1]?.id, next: index.questions[pos + 1]?.id };
}
