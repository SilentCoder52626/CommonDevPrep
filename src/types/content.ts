/** Shape of public/content/content.json, produced by scripts/build-content.mjs. */

export type QuestionKind = 'question' | 'practical' | 'challenge' | 'exercise';

export interface Question {
  /** Stable identifier derived from Part + official number, e.g. "part-3-q85". */
  id: string;
  partId: string;
  partNumber: number;
  partTitle: string;
  kind: QuestionKind;
  /** Official number from the original guide (null for practical scenarios). */
  number: number | null;
  /** Display label, e.g. "Q85", "Challenge 3", "Exercise 2", "Practical SQL challenge". */
  label: string;
  /** Original question wording. */
  title: string;
  /** Heading used in the answer file (may be a shortened form of the title). */
  answerHeading: string;
  /** Additional task description from the guide (design exercises). */
  prompt: string | null;
  difficulty: string | null;
  topic: string;
  answerMarkdown: string;
  /** Opening prose paragraph of the answer (Markdown), used by multiple choice and match pairs. */
  summary: string | null;
  /** Prose paragraph with ≥ 2 key terms (**bold** / `code`), used by fill in the blanks. */
  cloze: string | null;
  /** Hand-written interview multiple-choice questions from Part_N_..._MCQ.md (may be empty). */
  mcqs: AuthoredMcq[];
  sourceFile: string;
  order: number;
}

export interface AuthoredMcq {
  /** Question stem (Markdown; may contain a code block). */
  prompt: string;
  /** Options as inline Markdown, in file order. */
  options: string[];
  /** Index of the correct option in `options`. */
  answer: number;
  /** Why the answer is right and the distractors are wrong (Markdown). */
  explanation: string;
}

export interface Topic {
  name: string;
  count: number;
}

export interface SectionIntro {
  name: string;
  markdown: string;
}

export interface Part {
  id: string;
  number: number;
  title: string;
  sourceFile: string;
  intro: string;
  tips: string;
  sectionIntros: SectionIntro[];
  topics: Topic[];
  questionIds: string[];
}

export interface SourceFileInfo {
  file: string;
  bytes: number;
  sha1: string;
}

export interface ContentDocument {
  version: number;
  generatedAt: string;
  sourceFiles: SourceFileInfo[];
  warnings: string[];
  parts: Part[];
  questions: Question[];
}

/** In-memory index built once after loading the content document. */
export interface ContentIndex {
  document: ContentDocument;
  parts: Part[];
  questions: Question[];
  byId: Map<string, Question>;
  partById: Map<string, Part>;
  /** Unique topic keys ("partId::topic") in content order. */
  topics: Array<{ key: string; partId: string; name: string; count: number }>;
}
