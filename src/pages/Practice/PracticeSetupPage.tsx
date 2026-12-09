import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CalendarDays, Clock, Layers, ListChecks, Play, Puzzle, TextCursorInput, Timer, X, type LucideIcon } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState, useSettings } from '@/hooks/useStores';
import { usePracticeLauncher, useQuizLauncher } from '@/hooks/usePracticeLauncher';
import { dailySet, describeConfig, questionPool, sourceLabels } from '@/services/practice/practiceService';
import { eligibleCount, quizModeLabels, type McqDirection } from '@/services/practice/quizService';
import { progressActions } from '@/services/progress/progressStore';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { Button, ButtonLink } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/Feedback';
import { Segmented } from '@/components/common/Segmented';
import { ProgressBar } from '@/components/common/Progress';
import { formatDateTime } from '@/utils/date';
import { cn } from '@/utils/cn';
import type { PracticeSource, QuizMode } from '@/types/progress';

const SOURCES: Array<{ value: PracticeSource; description: string }> = [
  { value: 'all', description: 'Every question across all Parts' },
  { value: 'incomplete', description: 'Anything not yet completed confidently' },
  { value: 'revision', description: 'Questions you rated “Needs revision”' },
  { value: 'difficult', description: 'Questions you marked difficult' },
  { value: 'bookmarked', description: 'Your bookmarked questions' },
  { value: 'part', description: 'All questions in one Part' },
  { value: 'topic', description: 'One topic section within a Part' },
];

const SIZES = ['5', '10', '20', '0'] as const;

type PracticeMode = 'flashcards' | QuizMode;

const MODES: Array<{ value: PracticeMode; label: string; description: string; icon: LucideIcon }> = [
  { value: 'flashcards', label: 'Flashcards', description: 'Answer out loud, reveal the model answer, rate yourself.', icon: Layers },
  { value: 'mcq', label: quizModeLabels.mcq, description: 'Interview-style questions and answer excerpts, four options each.', icon: ListChecks },
  { value: 'cloze', label: quizModeLabels.cloze, description: 'Put the key terms back into a paragraph from the answer.', icon: TextCursorInput },
  { value: 'match', label: quizModeLabels.match, description: 'Pair questions with excerpts of their answers, five at a time.', icon: Puzzle },
  { value: 'timed', label: quizModeLabels.timed, description: 'Answer against a countdown, then compare and rate yourself.', icon: Timer },
];
const isPracticeMode = (v: string | null): v is PracticeMode => MODES.some((m) => m.value === v);

export default function PracticeSetupPage() {
  const index = useContent();
  const progress = useProgressState();
  const settings = useSettings();
  const launch = usePracticeLauncher();
  const launchQuiz = useQuizLauncher();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const modeParam = params.get('mode');
  const mode: PracticeMode = isPracticeMode(modeParam) ? modeParam : 'flashcards';
  const setMode = (m: PracticeMode) => setParams(m === 'flashcards' ? {} : { mode: m }, { replace: true });
  const [direction, setDirection] = useState<McqDirection>('mixed');
  const [seconds, setSeconds] = useState('120');

  const [source, setSource] = useState<PracticeSource>('incomplete');
  const [partId, setPartId] = useState(index.parts[0]?.id ?? '');
  const [topicKey, setTopicKey] = useState(index.topics[0]?.key ?? '');
  const [size, setSize] = useState<string>(String([5, 10, 20].includes(settings.defaultSessionSize) ? settings.defaultSessionSize : 10));
  const [customSize, setCustomSize] = useState('');
  const [order, setOrder] = useState<'random' | 'sequential'>('random');
  const [hideContext, setHideContext] = useState(settings.hideContextInPractice);
  const [confirmDiscard, setConfirmDiscard] = useState<'session' | 'quiz' | null>(null);

  const pools = useMemo(() => {
    const result = {} as Record<PracticeSource, string[]>;
    for (const s of SOURCES) result[s.value] = questionPool(index, progress, { source: s.value, partId, topicKey });
    return result;
  }, [index, progress, partId, topicKey]);

  // Counts reflect only questions usable by the chosen mode (e.g. fill in the blanks needs key terms).
  const counts = useMemo(() => {
    const result = {} as Record<PracticeSource, number>;
    for (const s of SOURCES) result[s.value] = mode === 'flashcards' ? pools[s.value].length : eligibleCount(index, mode, pools[s.value], direction);
    return result;
  }, [pools, mode, index, direction]);

  const poolSize = counts[source] ?? 0;
  const requested = customSize ? Math.max(1, Number(customSize) || 1) : Number(size) || poolSize;
  const sessionSize = Math.min(requested, poolSize);
  const daily = useMemo(() => dailySet(index, progress, 5), [index, progress]);
  const active = progress.activeSession && !progress.activeSession.finishedAt ? progress.activeSession : undefined;
  const activeQuiz = progress.activeQuiz && !progress.activeQuiz.finishedAt ? progress.activeQuiz : undefined;

  const start = () => {
    const base = {
      source,
      partId: source === 'part' ? partId : undefined,
      topicKey: source === 'topic' ? topicKey : undefined,
      count: sessionSize,
      order,
      hideContext,
    };
    if (mode === 'flashcards') {
      launch(base);
      return;
    }
    launchQuiz({
      mode,
      questionIds: pools[source],
      count: sessionSize,
      order,
      label: `${quizModeLabels[mode]}: ${describeConfig(index, base)}`,
      direction,
      secondsPerQuestion: Number(seconds),
    });
  };

  return (
    <div>
      <PageHeader
        title="Practice mode"
        description="Choose how to practise. Every mode is built from your own answer files. Only “Got it” in flashcards or timed mode marks a question as completed; quiz scores are tracked separately."
        crumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Practice' }]}
      />

      {active && (
        <section className="mb-8 rounded-2xl border border-accent/40 bg-accent-tint p-5" aria-labelledby="resume-title">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <h2 id="resume-title" className="text-[15px] font-semibold">
                Session in progress: {active.config.label}
              </h2>
              <p className="mt-1 text-[13.5px] text-fg-muted">
                {Object.keys(active.results).length} of {active.questionIds.length} rated, started {formatDateTime(active.startedAt)}
              </p>
              <ProgressBar className="mt-3 max-w-sm" value={(Object.keys(active.results).length / active.questionIds.length) * 100} label="Session progress" />
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" icon={X} onClick={() => setConfirmDiscard('session')}>
                Discard
              </Button>
              <ButtonLink to="/practice/session" variant="primary" iconRight={ArrowRight}>
                Resume
              </ButtonLink>
            </div>
          </div>
        </section>
      )}

      {activeQuiz && (
        <section className="mb-8 rounded-2xl border border-accent/40 bg-accent-tint p-5" aria-labelledby="resume-quiz-title">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <h2 id="resume-quiz-title" className="text-[15px] font-semibold">
                Quiz in progress: {activeQuiz.label}
              </h2>
              <p className="mt-1 text-[13.5px] text-fg-muted">
                {Object.keys(activeQuiz.answers).length} of {activeQuiz.items.length} answered, started {formatDateTime(activeQuiz.startedAt)}
              </p>
              <ProgressBar className="mt-3 max-w-sm" value={(Object.keys(activeQuiz.answers).length / activeQuiz.items.length) * 100} label="Quiz progress" />
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" icon={X} onClick={() => setConfirmDiscard('quiz')}>
                Discard
              </Button>
              <ButtonLink to="/practice/quiz" variant="primary" iconRight={ArrowRight}>
                Resume
              </ButtonLink>
            </div>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="config-title" className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
          <h2 id="config-title" className="text-[17px] font-semibold title-snug">
            New session
          </h2>

          <fieldset className="mt-5">
            <legend className="mb-2 text-[13px] font-medium text-fg-muted">Practice mode</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 2xl:grid-cols-3">
              {MODES.map((m) => {
                const Icon = m.icon;
                const selected = mode === m.value;
                return (
                  <label
                    key={m.value}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
                      selected ? 'border-accent bg-accent-tint' : 'border-line hover:border-line-strong',
                    )}
                  >
                    <input type="radio" name="practice-mode" value={m.value} checked={selected} onChange={() => setMode(m.value)} className="sr-only" />
                    <Icon aria-hidden className={cn('mt-0.5 size-[18px] shrink-0', selected ? 'text-accent' : 'text-fg-subtle')} />
                    <span>
                      <span className="block text-[14.5px] font-medium">{m.label}</span>
                      <span className="mt-0.5 block text-[12.5px] leading-snug text-fg-muted">{m.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="mt-6">
            <legend className="mb-2 text-[13px] font-medium text-fg-muted">Questions from</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {SOURCES.map((s) => {
                const disabled = counts[s.value] === 0 && s.value !== 'part' && s.value !== 'topic';
                return (
                  <label
                    key={s.value}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors',
                      source === s.value ? 'border-accent bg-accent-tint' : 'border-line hover:border-line-strong',
                      disabled && 'cursor-not-allowed opacity-50',
                    )}
                  >
                    <input
                      type="radio"
                      name="source"
                      value={s.value}
                      checked={source === s.value}
                      disabled={disabled}
                      onChange={() => setSource(s.value)}
                      className="mt-1 size-4 accent-[var(--accent)]"
                    />
                    <span className="flex-1">
                      <span className="flex items-center justify-between gap-2 text-[14.5px] font-medium">
                        {sourceLabels[s.value]}
                        <span className="text-[12.5px] font-normal tabular-nums text-fg-muted">{counts[s.value]}</span>
                      </span>
                      <span className="mt-0.5 block text-[12.5px] text-fg-muted">{s.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {source === 'part' && (
            <div className="mt-4">
              <label htmlFor="part-select" className="mb-1.5 block text-[13px] font-medium text-fg-muted">
                Part
              </label>
              <select
                id="part-select"
                value={partId}
                onChange={(e) => setPartId(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-line-strong bg-surface px-3 text-[14px]"
              >
                {index.parts.map((p) => (
                  <option key={p.id} value={p.id}>
                    Part {p.number}: {p.title} ({p.questionIds.length})
                  </option>
                ))}
              </select>
            </div>
          )}
          {source === 'topic' && (
            <div className="mt-4">
              <label htmlFor="topic-select" className="mb-1.5 block text-[13px] font-medium text-fg-muted">
                Topic
              </label>
              <select
                id="topic-select"
                value={topicKey}
                onChange={(e) => setTopicKey(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-line-strong bg-surface px-3 text-[14px]"
              >
                {index.parts.map((p) => (
                  <optgroup key={p.id} label={`Part ${p.number}: ${p.title}`}>
                    {index.topics
                      .filter((t) => t.partId === p.id)
                      .map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.name} ({t.count})
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-fg-muted">Number of questions</span>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  label="Number of questions"
                  value={customSize ? '' : size}
                  onChange={(v) => {
                    setSize(v);
                    setCustomSize('');
                  }}
                  options={SIZES.map((s) => ({ value: s, label: s === '0' ? 'All' : s }))}
                />
                <label className="sr-only" htmlFor="custom-size">
                  Custom number of questions
                </label>
                <input
                  id="custom-size"
                  inputMode="numeric"
                  value={customSize}
                  onChange={(e) => setCustomSize(e.target.value.replace(/\D/g, '').slice(0, 3))}
                  placeholder="Custom"
                  className="h-9 w-24 rounded-lg border border-line-strong bg-surface px-3 text-[13px]"
                />
              </div>
            </div>
            <div>
              <span className="mb-1.5 block text-[13px] font-medium text-fg-muted">Order</span>
              <Segmented
                label="Order"
                value={order}
                onChange={setOrder}
                options={[
                  { value: 'random', label: 'Random' },
                  { value: 'sequential', label: 'In order' },
                ]}
              />
            </div>
          </div>

          {mode === 'flashcards' && (
            <label className="mt-5 flex items-start gap-3 text-[14px]">
              <input type="checkbox" checked={hideContext} onChange={(e) => setHideContext(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
              <span>
                <span className="font-medium">Interview mode</span>
                <span className="block text-[12.5px] text-fg-muted">Hide the Part, topic, and question number so you cannot lean on context.</span>
              </span>
            </label>
          )}
          {mode === 'mcq' && (
            <div className="mt-5">
              <span className="mb-1.5 block text-[13px] font-medium text-fg-muted">Question style</span>
              <Segmented<McqDirection>
                label="Question style"
                value={direction}
                onChange={setDirection}
                options={[
                  { value: 'mixed', label: 'Mixed' },
                  { value: 'interview', label: 'Interview questions' },
                  { value: 'excerpt', label: 'Question → answer' },
                  { value: 'question', label: 'Answer → question' },
                ]}
              />
            </div>
          )}
          {mode === 'timed' && (
            <div className="mt-5">
              <span className="mb-1.5 block text-[13px] font-medium text-fg-muted">Time per question</span>
              <Segmented
                label="Time per question"
                value={seconds}
                onChange={setSeconds}
                options={[
                  { value: '60', label: '1 min' },
                  { value: '90', label: '1.5 min' },
                  { value: '120', label: '2 min' },
                  { value: '180', label: '3 min' },
                ]}
              />
            </div>
          )}

          <div className="mt-6 flex flex-col gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[14px] text-fg-muted" aria-live="polite">
              {poolSize === 0
                ? mode === 'flashcards'
                  ? 'No questions match this selection yet.'
                  : 'No questions in this selection can be used for this mode.'
                : `This session: ${sessionSize} of ${poolSize} ${mode === 'flashcards' ? 'matching' : 'usable'} questions${mode === 'match' ? ', in boards of up to 5' : ''}.`}
            </p>
            <Button variant="primary" size="lg" icon={Play} disabled={poolSize === 0 || (mode === 'match' && sessionSize < 2)} onClick={start}>
              {mode === 'flashcards' ? 'Start session' : `Start ${quizModeLabels[mode].toLowerCase()}`}
            </Button>
          </div>
        </section>

        <aside className="space-y-8">
          <section aria-labelledby="daily-title" className="rounded-2xl border border-line bg-surface p-5 shadow-card">
            <h2 id="daily-title" className="inline-flex items-center gap-2 text-[15px] font-semibold">
              <CalendarDays aria-hidden className="size-4 text-accent" /> Daily practice
            </h2>
            <p className="mt-1 text-[13px] text-fg-muted">
              Five questions chosen for today: revision and difficult ones first, then new ones. The set stays the same all day.
            </p>
            <Button
              className="mt-4 w-full"
              icon={Play}
              disabled={daily.length === 0}
              onClick={() => launch({ source: 'custom', questionIds: daily, order: 'sequential', count: daily.length, label: 'Daily practice' })}
            >
              Practise today’s set
            </Button>
          </section>

          <section aria-labelledby="history-title">
            <SectionTitle id="history-title" aside={progress.sessionHistory.length > 0 ? <Link to="/progress" className="hover:underline">All</Link> : undefined}>
              <span className="inline-flex items-center gap-2">
                <Clock aria-hidden className="size-4 text-fg-subtle" /> Recent sessions
              </span>
            </SectionTitle>
            {progress.sessionHistory.length === 0 ? (
              <p className="text-[13.5px] text-fg-muted">Finished sessions appear here with their results.</p>
            ) : (
              <ul className="space-y-2">
                {progress.sessionHistory.slice(0, 5).map((s) => (
                  <li key={s.id} className="rounded-xl border border-line bg-surface px-4 py-3">
                    <p className="truncate text-[14px] font-medium">{s.label}</p>
                    <p className="mt-0.5 text-[12.5px] text-fg-muted">
                      {formatDateTime(s.finishedAt)}: {s.confident} got it, {s.revision} revision, {s.difficult} difficult
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmDiscard !== null}
        title={confirmDiscard === 'quiz' ? 'Discard this quiz?' : 'Discard this session?'}
        description={
          confirmDiscard === 'quiz'
            ? 'Answers you already gave stay in your quiz statistics. Only the unfinished quiz is removed.'
            : 'Ratings you already gave are kept on each question. Only the session itself is removed.'
        }
        confirmLabel={confirmDiscard === 'quiz' ? 'Discard quiz' : 'Discard session'}
        onConfirm={() => {
          if (confirmDiscard === 'quiz') progressActions.discardQuiz();
          else progressActions.discardSession();
          navigate('/practice');
        }}
        onClose={() => setConfirmDiscard(null)}
      />
    </div>
  );
}
