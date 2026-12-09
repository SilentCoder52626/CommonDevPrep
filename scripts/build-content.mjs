#!/usr/bin/env node
/**
 * Build-time content processor for DevPrep.
 *
 * Reads the original interview-preparation guide and the generated "Part_N_..._Answers.md"
 * files (READ-ONLY — the Markdown files remain the single source of truth) and produces a
 * structured JSON index at public/content/content.json.
 *
 * Strategy
 * 1. Parse the original guide into an ordered list of "source items" per Part
 *    (numbered questions, **Practical scenario/challenge** lines, Part 10 table rows,
 *    Part 11 "## Exercise N:" blocks). These give the official numbering and wording.
 * 2. Parse each answer file into ordered "answer items" using fence-aware heading rules:
 *      ### N. Title           → question            (Parts 1–9)
 *      ### Challenge N. Title → coding challenge    (Part 10)
 *      ## Exercise N: Title   → design exercise     (Part 11)
 *      ## Practical ...       → practical item      (e.g. Part 3 SQL challenge)
 *    Other `##` headings are topic/section boundaries; "Interview delivery tips" is kept as
 *    Part-level notes; coverage checklists are skipped (they duplicate the question list).
 * 3. Align answer items to source items by order (counts must match). Numbering differences
 *    are reported as warnings — the source files are never modified.
 * 4. Attach hand-written interview MCQs from Part_N_..._MCQ.md files (see parseMcqFile).
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The Markdown sources live in ./content (override with DEVPREP_CONTENT_DIR).
const contentDir = path.resolve(projectRoot, process.env.DEVPREP_CONTENT_DIR ?? 'content');
const outFile = path.join(projectRoot, 'public', 'content', 'content.json');

const warnings = [];
const warn = (message) => warnings.push(message);

const PART_HEADING = /^# Part (\d+)\s*[–—-]\s*(.+?)\s*$/;
const FENCE = /^\s*(```|~~~)/;

/** Iterate lines while tracking fenced code blocks so `#` comments in code are never treated as headings. */
function* linesWithFence(text) {
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    const isFence = FENCE.test(line);
    yield { line, inFence: inFence || isFence };
    if (isFence) inFence = !inFence;
  }
}

const cleanSection = (heading) => heading.replace(/^\d+\.\s*/, '').trim();

const trimBlock = (lines) => {
  const out = [...lines];
  const isNoise = (l) => l.trim() === '' || /^-{3,}\s*$/.test(l.trim());
  while (out.length && isNoise(out[0])) out.shift();
  while (out.length && isNoise(out[out.length - 1])) out.pop();
  return out.join('\n');
};

// ---------------------------------------------------------------------------------------------
// 1. Original guide → source items per Part
// ---------------------------------------------------------------------------------------------
function parseSourceGuide(text) {
  /** @type {Map<number, {title: string, items: Array<object>}>} */
  const parts = new Map();
  let part = null;
  let section = null;
  let exercise = null;

  const closeExercise = () => {
    if (exercise) {
      exercise.prompt = trimBlock(exercise.promptLines);
      delete exercise.promptLines;
      exercise = null;
    }
  };

  for (const { line, inFence } of linesWithFence(text)) {
    if (inFence) continue;
    const partMatch = line.match(PART_HEADING);
    if (partMatch) {
      closeExercise();
      part = { title: partMatch[2], items: [] };
      parts.set(Number(partMatch[1]), part);
      section = null;
      continue;
    }
    if (!part) continue;

    const h2 = line.match(/^##\s+(.+?)\s*$/);
    if (h2) {
      closeExercise();
      const ex = h2[1].match(/^Exercise (\d+):\s*(.+)$/);
      if (ex) {
        exercise = { kind: 'exercise', number: Number(ex[1]), text: ex[2].trim(), section: null, promptLines: [] };
        part.items.push(exercise);
      } else {
        section = cleanSection(h2[1]);
      }
      continue;
    }
    if (exercise) {
      if (/^#\s/.test(line)) closeExercise();
      else {
        exercise.promptLines.push(line);
        continue;
      }
    }

    const q = line.match(/^(\d+)\.\s+(.+?)\s*$/);
    if (q) {
      part.items.push({ kind: 'question', number: Number(q[1]), text: q[2], section });
      continue;
    }
    const practical = line.match(/^\*\*(Practical [^:*]+):\*\*\s*(.+?)\s*$/);
    if (practical) {
      part.items.push({ kind: 'practical', number: null, label: practical[1], text: practical[2], section });
      continue;
    }
    const row = line.match(/^\|\s*(\d+)\s*\|\s*(.+?)\s*\|\s*(Easy|Medium|Hard)\s*\|\s*$/);
    if (row) {
      part.items.push({ kind: 'challenge', number: Number(row[1]), text: row[2], difficulty: row[3], section });
    }
  }
  closeExercise();
  return parts;
}

// ---------------------------------------------------------------------------------------------
// 2. Answer file → part metadata + ordered answer items
// ---------------------------------------------------------------------------------------------
function parseAnswerFile(text, fileName) {
  let partNumber = null;
  let partTitle = null;
  let section = null;
  /** 'intro' | 'section' | 'item' | 'tips' | 'skip' */
  let mode = 'intro';
  const intro = [];
  const tips = [];
  const sectionIntros = new Map();
  const items = [];
  let current = null;

  const startItem = (item) => {
    current = { ...item, topic: section, lines: [] };
    items.push(current);
    mode = 'item';
  };

  for (const { line, inFence } of linesWithFence(text)) {
    if (!inFence) {
      const partMatch = line.match(PART_HEADING);
      if (partMatch && partNumber === null) {
        partNumber = Number(partMatch[1]);
        partTitle = partMatch[2];
        continue;
      }
      const h2 = line.match(/^##\s+(.+?)\s*$/);
      if (h2) {
        const heading = h2[1];
        const ex = heading.match(/^Exercise (\d+):\s*(.+)$/);
        if (ex) {
          startItem({ kind: 'exercise', number: Number(ex[1]), heading: ex[2].trim() });
          continue;
        }
        if (/^Practical\b/i.test(heading)) {
          startItem({ kind: 'practical', number: null, heading });
          continue;
        }
        current = null;
        if (/^Senior \.NET Developer Interview Answers$/i.test(heading)) mode = 'intro';
        else if (/interview delivery tips/i.test(heading)) mode = 'tips';
        else if (/coverage checklist/i.test(heading)) mode = 'skip';
        else {
          section = cleanSection(heading);
          mode = 'section';
        }
        continue;
      }
      // `###` headings inside an h2-level item (exercise / practical) are sub-sections, not questions
      const insideH2Item = mode === 'item' && (current?.kind === 'exercise' || current?.kind === 'practical');
      const q = insideH2Item ? null : line.match(/^###\s+(\d+)\.\s+(.+?)\s*$/);
      if (q) {
        startItem({ kind: 'question', number: Number(q[1]), heading: q[2] });
        continue;
      }
      const ch = insideH2Item ? null : line.match(/^###\s+Challenge\s+(\d+)\.\s+(.+?)\s*$/);
      if (ch) {
        startItem({ kind: 'challenge', number: Number(ch[1]), heading: ch[2] });
        continue;
      }
    }
    switch (mode) {
      case 'item':
        current.lines.push(line);
        break;
      case 'intro':
        intro.push(line);
        break;
      case 'tips':
        tips.push(line);
        break;
      case 'section': {
        const list = sectionIntros.get(section) ?? [];
        list.push(line);
        sectionIntros.set(section, list);
        break;
      }
      default:
        break;
    }
  }

  if (partNumber === null) throw new Error(`${fileName}: missing "# Part N – Title" heading`);
  return {
    partNumber,
    partTitle,
    intro: trimBlock(intro),
    tips: trimBlock(tips),
    sectionIntros: [...sectionIntros].map(([name, lines]) => ({ name, markdown: trimBlock(lines) })).filter((s) => s.markdown),
    items: items.map(({ lines, ...rest }) => ({ ...rest, answerMarkdown: trimBlock(lines) })),
  };
}

// ---------------------------------------------------------------------------------------------
// 2b. Derived practice material (summaries + fill-in-the-blank paragraphs)
// ---------------------------------------------------------------------------------------------
/** Splits Markdown into blank-line separated blocks without breaking fenced code. */
function markdownBlocks(md) {
  const out = [];
  let current = [];
  let fence = false;
  for (const line of md.split('\n')) {
    if (FENCE.test(line)) fence = !fence;
    if (!fence && line.trim() === '') {
      if (current.length) out.push(current.join('\n'));
      current = [];
    } else current.push(line);
  }
  if (current.length) out.push(current.join('\n'));
  return out;
}

const plainInline = (s) => s.replace(/`([^`]*)`/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\s+/g, ' ').trim();
const CLOZE_TOKEN = /\*\*[^*\n]{2,40}\*\*|`[^`\n]{2,40}`/g;
const SKIP_LABEL = /^\*\*(Difficulty|Clarify first|Scenario|Assessing|Example|Goal|Requirements?)\b/i;

/** Plain prose paragraphs (no headings, tables, code, lists, quotes) long enough to stand alone. */
function proseParagraphs(md) {
  return markdownBlocks(md)
    .map((b) => b.trim())
    // every line must be prose: blocks that mix a label with a table, list, or code fence are rejected
    .filter((b) => b.split('\n').every((l) => !/^\s*(#|\||```|~~~|>|[-*+]\s|\d+\.\s)/.test(l)))
    .filter((b) => plainInline(b).length >= 60 && !SKIP_LABEL.test(b));
}

/**
 * Fallback summary for answers that open with a list or a labelled block instead of prose:
 * the first bullet list (joined into one paragraph), else the "**Goal:**" statement of a challenge.
 */
function fallbackSummary(md, title) {
  const blocks = markdownBlocks(md).map((b) => b.trim());
  for (const block of blocks) {
    const goal = block.match(/^\*\*Goal:?\*\*:?\s*([\s\S]+)$/i);
    if (goal && !/\n\s*([-*+]\s|```|\|)/.test(goal[1]) && plainInline(goal[1]).length >= 40) {
      const g = goal[1].replace(/\s+/g, ' ').trim();
      return g.charAt(0).toUpperCase() + g.slice(1);
    }
  }
  // the first list or table in the answer, whichever comes first
  for (const block of blocks) {
    const lines = block.split('\n');
    const items = lines.filter((l) => /^([-*+]|\d+\.)\s/.test(l)).map((l) => l.replace(/^([-*+]|\d+\.)\s+/, '').trim());
    // a list (optionally under a one-line label such as "**Concepts**"); its first items carry the idea
    if (items.length >= 2 && lines.length - items.length <= 1) {
      const text = items
        .slice(0, 3)
        .map((i) => i.replace(/\s*\((?:Part \d+, )?Q\d+[^)]*\)/g, ''))
        .map((i) => i.replace(/^\*\*([^*]+?):?\*\*[:.]?\s*/, (_, label) => `${label.replace(/:$/, '')}: `))
        .map((i) => (/[.!?]$/.test(i) ? i : `${i}.`))
        .join(' ');
      if (plainInline(text).length >= 60) return text;
    }
    const fromTable = tableSummary(block, title);
    if (fromTable) return fromTable;
  }
  // a bold lead sentence introducing code ("**Model ownership as a many-to-many relationship…:**")
  const lead = blocks[0]?.match(/^\*\*([^*\n]{40,}?)[:.]?\*\*/);
  if (lead) return `${lead[1].trim()}.`;
  return null;
}

/**
 * Summary from a comparison table. Columns named in the title ("EF6 | EF Core") are compared on
 * the first two rows ("Platform: EF6 …; EF Core …"); otherwise the first rows read as "Label: text".
 */
function tableSummary(block, title) {
  const rows = block.split('\n').filter((l) => /^\s*\|/.test(l));
  if (rows.length < 3 || rows.length !== block.split('\n').length) return null;
  const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const header = cells(rows[0]);
  const body = rows.slice(2).map(cells).filter((r) => r.length === header.length);
  if (body.length === 0 || header.length < 2) return null;
  const titleText = plainInline(title).toLowerCase();
  const compared = header.slice(1).every((h) => h && titleText.includes(plainInline(h).toLowerCase().replace(/ table$/, '')));
  const sentences = compared
    ? body.slice(0, 2).map((r) => `${r[0]}: ${r.slice(1).map((c, i) => `${header[i + 1]} ${c}`).join('; ')}.`)
    : body.slice(0, 3).map((r) => `${r[0]}: ${r[1]}.`);
  const text = sentences.join(' ').replace(/\.\.$/, '.');
  return plainInline(text).length >= 60 ? text : null;
}

/** A leading bold label ("**Complexity:** ...", "**Concepts**") is not part of the idea itself. */
const stripLeadLabel = (p) => p.replace(/^\*\*[^*\n]{1,30}:\*\*\s*|^\*\*[^*\n]{1,30}\*\*:\s*/, '');

const CLOZE_STOP = new Set(
  'what which when where while explain difference between would should could does their there with from into your about using used implement handle work works mean means have this that these those them they then than versus other another without within across after before make like also more most much many some such only very each every give example examples define describe important application applications approach types type keyword keywords parameters programming method methods record records collection collections internally useful enterprise limitations'.split(' '),
);

/**
 * Plain-prose answers (most of Part 1) carry no **bold** / `code` key terms, so fill in the blanks
 * would skip them. Marks the terms that matter instead: identifiers named in the question title,
 * CamelCase identifiers and upper-case keywords in the text, and significant title words.
 */
function autoMarkTerms(paragraph, title) {
  if (/\*\*|`/.test(paragraph)) return null;
  const codeTerms = new Set();
  for (const [, code] of title.matchAll(/`([^`]+)`/g)) for (const id of code.match(/[A-Za-z_][A-Za-z0-9_.]*[A-Za-z0-9_]/g) ?? []) codeTerms.add(id);
  for (const id of paragraph.match(/\b(?:[A-Z][a-z0-9]+){2,}\w*\b|\b[A-Z]{2,}\b/g) ?? []) codeTerms.add(id);
  const words = new Set(
    plainInline(title.replace(/`[^`]*`/g, ' '))
      .toLowerCase()
      .split(/[^a-z0-9-]+/)
      .filter((w) => w.length >= 5 && !CLOZE_STOP.has(w)),
  );
  const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const present = [...codeTerms].filter((t) => new RegExp(`(?<![\\w.])${escape(t)}(?![\\w]|\\.\\w)`).test(paragraph));
  const prose = [...words].filter((w) => new RegExp(`\\b${escape(w)}\\b`, 'i').test(paragraph));
  if (present.length + prose.length < 2) return null;
  // longest first so "FirstOrDefault" is marked before "First"
  const alternatives = [...present.map((t) => ({ t, code: true })), ...prose.map((t) => ({ t, code: false }))].sort((a, b) => b.t.length - a.t.length);
  // identifiers match exactly ("Count" but not the verb "count"); title words match in any case
  const anyCase = (w) => [...w].map((c) => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : escape(c))).join('');
  const re = new RegExp(alternatives.map(({ t, code }) => (code ? `(?<![\\w.])${escape(t)}(?![\\w]|\\.\\w)` : `\\b${anyCase(t)}\\b`)).join('|'), 'g');
  const codeSet = new Set(present);
  return paragraph.replace(re, (m) => (codeSet.has(m) ? `\`${m}\`` : `**${m}**`));
}

/**
 * summary: the answer's opening idea (prefers a paragraph that does not start with a bold label;
 * falls back to the opening list or the challenge goal), used for multiple choice and match pairs.
 * cloze: a paragraph with at least two key terms (**bold** or `code`) for fill-in-the-blanks; for
 * plain-prose answers the key terms are marked automatically.
 */
function deriveMaterial(answerMarkdown, title) {
  const paragraphs = proseParagraphs(answerMarkdown);
  const opening = paragraphs.find((p) => !p.startsWith('**')) ?? paragraphs[0] ?? null;
  const summary = opening ? stripLeadLabel(opening) : fallbackSummary(answerMarkdown, title);
  const fits = (p) => (p.match(CLOZE_TOKEN) ?? []).length >= 2 && plainInline(p).length <= 700;
  let cloze = paragraphs.find(fits) ?? null;
  if (!cloze) {
    for (const p of paragraphs) {
      const marked = autoMarkTerms(p, title);
      if (marked && fits(marked)) {
        cloze = marked;
        break;
      }
    }
  }
  return { summary, cloze };
}

// ---------------------------------------------------------------------------------------------
// 2c. Hand-written interview multiple-choice questions (Part_N_..._MCQ.md)
// ---------------------------------------------------------------------------------------------
/**
 * Format, per question (several `**Question:**` blocks may follow one heading):
 *
 *   ### Q38                         (or "### Challenge 3", "### Exercise 2", "### Practical")
 *   **Question:** stem in Markdown, optionally followed by a fenced code block
 *   - [ ] wrong option
 *   - [x] correct option
 *   - [ ] wrong option
 *   **Explanation:** why the answer is right and the others are wrong
 */
const MCQ_HEADING = /^###\s+(Q(\d+)|Challenge\s+(\d+)|Exercise\s+(\d+)|Practical)\s*$/i;
const MCQ_OPTION = /^\s*[-*]\s+\[( |x|X)\]\s+(.+?)\s*$/;

function mcqKeyToId(partNumber, heading) {
  const m = heading.match(MCQ_HEADING);
  if (!m) return null;
  if (m[2]) return `part-${partNumber}-q${m[2]}`;
  if (m[3]) return `part-${partNumber}-c${m[3]}`;
  if (m[4]) return `part-${partNumber}-e${m[4]}`;
  return `part-${partNumber}-practical-1`;
}

function parseMcqFile(text, file, partNumber) {
  /** @type {Map<string, Array<{prompt: string, options: string[], answer: number, explanation: string}>>} */
  const byId = new Map();
  let id = null;
  let heading = null;
  let current = null; // { promptLines, options, answers, explanationLines, stage }
  const problems = [];

  const close = () => {
    if (!current || !id) return;
    const prompt = trimBlock(current.promptLines);
    const explanation = trimBlock(current.explanationLines);
    const where = `${file} ${heading}`;
    if (!prompt) problems.push(`${where}: question text is empty`);
    else if (current.options.length < 3 || current.options.length > 5) problems.push(`${where}: ${current.options.length} options (expected 3–5)`);
    else if (current.answers.length !== 1) problems.push(`${where}: ${current.answers.length} options marked [x] (expected exactly 1)`);
    else if (!explanation) problems.push(`${where}: missing **Explanation:**`);
    else {
      if (!byId.has(id)) byId.set(id, []);
      byId.get(id).push({ prompt, options: current.options, answer: current.answers[0], explanation });
    }
    current = null;
  };

  for (const { line, inFence } of linesWithFence(text)) {
    const h = !inFence && line.match(MCQ_HEADING);
    if (h) {
      close();
      heading = line.replace(/^###\s+/, '').trim();
      id = mcqKeyToId(partNumber, line);
      continue;
    }
    if (!inFence && /^#{1,3}\s/.test(line)) {
      close();
      id = null;
      continue;
    }
    if (!id) continue;
    const q = !inFence && line.match(/^\*\*Question:\*\*\s*(.*)$/);
    if (q) {
      close();
      current = { promptLines: [q[1]], options: [], answers: [], explanationLines: [], stage: 'prompt' };
      continue;
    }
    if (!current) continue;
    const ex = !inFence && line.match(/^\*\*Explanation:\*\*\s*(.*)$/);
    if (ex) {
      current.stage = 'explanation';
      current.explanationLines.push(ex[1]);
      continue;
    }
    const opt = !inFence && current.stage !== 'explanation' && line.match(MCQ_OPTION);
    if (opt) {
      current.stage = 'options';
      if (opt[1].toLowerCase() === 'x') current.answers.push(current.options.length);
      current.options.push(opt[2]);
      continue;
    }
    if (current.stage === 'prompt') current.promptLines.push(line);
    else if (current.stage === 'explanation') current.explanationLines.push(line);
    else if (line.trim()) problems.push(`${file} ${heading}: unexpected line between options: ${line.trim().slice(0, 60)}`);
  }
  close();
  return { byId, problems };
}

// ---------------------------------------------------------------------------------------------
// 3. Alignment and output
// ---------------------------------------------------------------------------------------------
const idFor = (partNumber, kind, number, practicalIndex) => {
  switch (kind) {
    case 'question':
      return `part-${partNumber}-q${number}`;
    case 'challenge':
      return `part-${partNumber}-c${number}`;
    case 'exercise':
      return `part-${partNumber}-e${number}`;
    default:
      return `part-${partNumber}-practical-${practicalIndex}`;
  }
};

const labelFor = (kind, number, practicalLabel) => {
  switch (kind) {
    case 'question':
      return `Q${number}`;
    case 'challenge':
      return `Challenge ${number}`;
    case 'exercise':
      return `Exercise ${number}`;
    default:
      return practicalLabel ?? 'Practical';
  }
};

function describeRanges(pairs) {
  // pairs: [answerNumber, sourceNumber][] → "answer 37→source scenario, 38–49→37–48"
  return pairs.map(([a, s]) => `${a}→${s}`).join(', ');
}

async function main() {
  const entries = await readdir(contentDir);
  const answerFiles = entries
    .filter((f) => /^Part_\d+_.+_Answers\.md$/.test(f))
    .sort((a, b) => Number(a.match(/^Part_(\d+)/)[1]) - Number(b.match(/^Part_(\d+)/)[1]));
  const guideFile = entries.find((f) => /Interview_Preparation\.md$/i.test(f));

  if (answerFiles.length === 0) {
    console.error(`[content] No Part_*_Answers.md files found in ${contentDir}`);
    process.exit(1);
  }
  if (!guideFile) warn('Original preparation guide not found — using answer-file headings as question titles.');

  const sourceFiles = [];
  const readTracked = async (file) => {
    const text = await readFile(path.join(contentDir, file), 'utf8');
    sourceFiles.push({ file, bytes: Buffer.byteLength(text), sha1: createHash('sha1').update(text).digest('hex').slice(0, 12) });
    return text;
  };

  const sourceParts = guideFile ? parseSourceGuide(await readTracked(guideFile)) : new Map();

  const parts = [];
  const questions = [];
  let order = 0;

  for (const file of answerFiles) {
    const parsed = parseAnswerFile(await readTracked(file), file);
    const partId = `part-${parsed.partNumber}`;
    const source = sourceParts.get(parsed.partNumber);
    const sourceItems = source?.items ?? [];
    const aligned = sourceItems.length === parsed.items.length && sourceItems.length > 0;

    if (!source) warn(`${file}: Part ${parsed.partNumber} not found in the original guide — titles taken from answer headings.`);
    else if (!aligned)
      warn(`${file}: ${parsed.items.length} answers vs ${sourceItems.length} source items — titles taken from answer headings.`);
    if (source && source.title !== parsed.partTitle)
      warn(`${file}: Part title differs from guide ("${parsed.partTitle}" vs "${source.title}").`);

    const renumbered = [];
    let practicalIndex = 0;
    const partQuestionIds = [];

    parsed.items.forEach((item, i) => {
      const src = aligned ? sourceItems[i] : null;
      if (src && src.kind !== item.kind && !(src.kind === 'practical' || item.kind === 'practical'))
        warn(`${file}: item ${i + 1} kind mismatch (${item.kind} vs source ${src.kind}).`);

      const kind = src?.kind ?? item.kind;
      const number = src ? src.number : item.number;
      if (kind === 'practical') practicalIndex += 1;
      if (src && item.number !== null && src.number !== item.number)
        renumbered.push([item.number, src.number ?? (src.label ?? 'practical').toLowerCase()]);

      const id = idFor(parsed.partNumber, kind, number, practicalIndex);
      const topic = src?.section ?? item.topic ?? parsed.partTitle;   // the guide's section is authoritative
      questions.push({
        id,
        partId,
        partNumber: parsed.partNumber,
        partTitle: parsed.partTitle,
        kind,
        number,
        label: labelFor(kind, number, src?.label),
        title: src?.text ?? item.heading,
        answerHeading: item.heading,
        prompt: src?.prompt || null,
        difficulty: src?.difficulty ?? null,
        topic,
        answerMarkdown: item.answerMarkdown,
        ...deriveMaterial(item.answerMarkdown, src?.text ?? item.heading),
        sourceFile: file,
        order: order++,
      });
      partQuestionIds.push(id);
      if (!item.answerMarkdown) warn(`${file}: "${item.heading}" has an empty answer.`);
    });

    if (renumbered.length)
      warn(
        `${file}: answer-file numbering differs from the original guide for ${renumbered.length} item(s) ` +
          `(answer→guide: ${describeRanges(renumbered)}). Items were aligned by order; the guide's numbering is used.`,
      );

    const topicCounts = new Map();
    for (const q of questions.filter((x) => x.partId === partId)) topicCounts.set(q.topic, (topicCounts.get(q.topic) ?? 0) + 1);

    parts.push({
      id: partId,
      number: parsed.partNumber,
      title: parsed.partTitle,
      sourceFile: file,
      intro: parsed.intro,
      tips: parsed.tips,
      sectionIntros: parsed.sectionIntros,
      topics: [...topicCounts].map(([name, count]) => ({ name, count })),
      questionIds: partQuestionIds,
    });
  }

  const ids = new Set();
  const withoutSummary = questions.filter((q) => !q.summary).map((q) => q.id);
  if (withoutSummary.length) warn(`No prose summary for ${withoutSummary.length} item(s) (${withoutSummary.join(', ')}) — they are skipped by multiple choice and match pairs.`);

  for (const q of questions) {
    if (ids.has(q.id)) warn(`Duplicate question id ${q.id} — check source numbering.`);
    ids.add(q.id);
  }

  // Hand-written interview MCQs, one file per Part.
  const mcqFiles = entries
    .filter((f) => /^Part_\d+_.+_MCQ\.md$/.test(f))
    .sort((a, b) => Number(a.match(/^Part_(\d+)/)[1]) - Number(b.match(/^Part_(\d+)/)[1]));
  const byQuestionId = new Map(questions.map((q) => [q.id, q]));
  for (const q of questions) q.mcqs = [];
  for (const file of mcqFiles) {
    const partNumber = Number(file.match(/^Part_(\d+)/)[1]);
    const { byId, problems } = parseMcqFile(await readTracked(file), file, partNumber);
    for (const p of problems) warn(`MCQ ${p}`);
    for (const [id, mcqs] of byId) {
      const q = byQuestionId.get(id);
      if (q) q.mcqs.push(...mcqs);
      else warn(`MCQ ${file}: no question with id ${id} — check the heading.`);
    }
  }

  const output = { version: 1, generatedAt: new Date().toISOString(), sourceFiles, warnings, parts, questions };
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, JSON.stringify(output));

  console.log(`[content] ${parts.length} parts, ${questions.length} items → ${path.relative(projectRoot, outFile)}`);
  for (const p of parts) console.log(`  Part ${String(p.number).padStart(2)}  ${String(p.questionIds.length).padStart(3)} items  ${p.title}`);
  console.log(`  practice material: ${questions.filter((q) => q.summary).length} summaries, ${questions.filter((q) => q.cloze).length} fill-in-the-blank paragraphs, ${questions.reduce((n, q) => n + q.mcqs.length, 0)} interview MCQs (${questions.filter((q) => q.mcqs.length).length} questions)`);
  for (const w of warnings) console.warn(`  ⚠ ${w}`);
}

main().catch((err) => {
  console.error('[content] Failed:', err);
  process.exit(1);
});
