# DevPrep – Senior .NET Interview Preparation

A React + TypeScript + Tailwind CSS study platform built **directly from the Markdown answer files** in the `content/` folder. Read answers, practise them like a real interview, track progress, bookmark, take notes, and search everything.

The Markdown files remain the single source of truth. The app never modifies them.

## Run it

```bash
npm install
npm run dev        # regenerates the content index, then starts Vite on http://localhost:5173
npm run build      # regenerates the content index, type-checks, and builds to dist/
npm run preview    # serves the production build
npm run content    # only regenerate public/content/content.json
```

The Markdown sources live in `content/` (the original guide `Senior_DotNet_Developer_Interview_Preparation.md` plus `Part_N_..._Answers.md`). Add or edit files there and restart `npm run dev`. To read from another folder instead:

```bash
DEVPREP_CONTENT_DIR=/path/to/markdown npm run content
```

Requires Node 20.19+ (Vite 8).

## How the content is processed

`scripts/build-content.mjs` runs at build/dev time and writes `public/content/content.json`:

1. **Original guide** (`Senior_DotNet_Developer_Interview_Preparation.md`) → ordered "source items" per Part: numbered questions, `**Practical scenario/SQL challenge:**` lines, the Part 10 challenge table, and Part 11 `## Exercise N:` blocks. These supply the **official numbering and wording**.
2. **Answer files** (`Part_N_..._Answers.md`) → ordered answer items, using fence-aware heading rules (`#` comments inside code blocks are ignored):
   - `### N. Title` → question (Parts 1–9)
   - `### Challenge N. Title` → coding challenge (Part 10)
   - `## Exercise N: Title` → design exercise (Part 11; its `###` sub-sections stay inside the answer)
   - `## Practical …` → practical item (Part 3 SQL challenge)
   - other `##` headings → topic sections; "Interview delivery tips" → Part notes; coverage checklists are skipped.
3. Answer items are **aligned to source items by order**. Any numbering difference is reported as a warning (shown on the Settings page), never silently "fixed".

**Known source inconsistency (reported, handled):** in `Part_1_…_Answers.md`, the practical scenario after Q36 is numbered `37`, so answers `38–49` correspond to guide questions `37–48`. The app uses the guide's numbering (e.g. `part-1-q37` = "What is deferred execution in LINQ?").

Question IDs are stable and based on Part + official number: `part-3-q85`, `part-10-c9`, `part-11-e2`, `part-1-practical-1`.

Markdown is rendered with `react-markdown` + `remark-gfm` + `rehype-highlight` (highlight.js grammars for C#, SQL, JS/TS, JSON, Bash, XML/HTML, YAML, HTTP, PowerShell, Dockerfile, Batch). Raw HTML in Markdown is **not** rendered.

## Architecture

```
content/                         Markdown sources (single source of truth, never modified by the app)
scripts/build-content.mjs        Markdown → JSON index (build time)
src/
  app/                           App, routes, ContentProvider, ThemeController
  components/
    common/                      Button, Status, Progress, Feedback (dialog, empty state, skeleton), Toast, PageHeader, Segmented
    layout/                      AppShell, Sidebar (+ mobile drawer), TopBar (search), ShortcutsDialog
    markdown/                    MarkdownView, CodeBlock (copy, collapse), rehype plugins
    questions/                   QuestionRow, QuestionNavigator, NotesEditor, RatingButtons
    reading/                     ReadingPreferences, TableOfContents
  pages/                         Dashboard, Parts, Reading, Practice (setup + session), Bookmarks, Review, Search, Progress, Settings
  services/
    content/                     load + index content.json
    storage/                     StorageAdapter (localStorage today; swap for an API later) + persistent store
    progress/                    progress store/actions, statistics (dashboard, weak areas)
    practice/                    session building, daily set
    search/                      full-text search with scoring and snippets
    settings/                    reading & practice preferences
  hooks/                         store hooks (useSyncExternalStore), hotkeys, debounce, scroll progress
  types/                         content and progress models
```

## Practice modes

All modes are built from your own Markdown, so every correct answer comes from the answer files. Nothing is invented.

| Mode | How it works | Effect on progress |
|---|---|---|
| Flashcards | Answer out loud, reveal the model answer, rate yourself | Rating sets the question's status |
| Multiple choice | Question → pick the excerpt from its answer, or excerpt → pick its question. 3 distractors from the same topic first. Give-away title words are masked as `•••` | Score and per-question quiz stats only |
| Fill in the blanks | Key terms (**bold** / `code`) are blanked out of an answer paragraph; type or use the word bank (with distractors). Case-insensitive | Score and quiz stats only |
| Match pairs | Boards of up to 5 questions; match each to an excerpt of its answer. Score = pairs minus mistakes | Score and quiz stats only |
| Timed mock interview | Countdown (1–3 min) while you answer out loud; model answer at the end; self-rate | Rating sets the question's status |

Excerpts and blank paragraphs are derived at build time (`summary` / `cloze` in `content.json`) from prose paragraphs only; answers made entirely of tables, lists, or code are skipped by those modes and reported by `npm run content`. Quizzes resume after a refresh, and results appear on the Progress page. Missed questions can be retried or added to "Needs revision" from the results screen.

## Progress model

Stored under `localStorage` keys `devprep:v1:progress` and `devprep:v1:settings`.

- Each question has a status: `new` (not attempted), `confident` (= completed), `revision`, or `difficult`, plus bookmark, private note, view history, and the last 20 ratings.
- **Viewing an answer never counts as completion.** Only "Got it" / "Mark completed" does.
- Practice sessions, their summaries, recent activity, and the last visited question are persisted, so everything survives a refresh.
- **Export / import** (Settings → Your data, or the Progress page): export downloads `devprep-progress-YYYY-MM-DD-HHmm.json` with your progress and preferences. Import validates and sanitizes the file, shows a preview (file vs this browser), and only changes anything after you choose:
  - **Merge**: keeps everything here and adds the file's records; when both edited the same question, the more recently updated one wins (ratings history is combined).
  - **Replace**: uses the file exactly as it is.
  Reading preferences are imported only if you tick the option. Logic lives in `src/services/progress/progressTransfer.ts`.
- Reset (with confirmation) is available in Settings and on the Progress page.

## Keyboard shortcuts

| Where | Keys |
|---|---|
| Everywhere | `⌘/Ctrl K` or `/` search, `?` shortcut list, `Esc` close dialog/drawer |
| Reading | `←` `→` previous/next, `B` bookmark, `C` completed, `D` difficult, `N` note |
| Practice | `Space` reveal/hide, `1` `2` `3` rate, `←` `→` navigate, `R` random, `B` bookmark |

Shortcuts are ignored while typing in a field.
