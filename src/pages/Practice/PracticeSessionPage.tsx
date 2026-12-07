import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookmarkCheck,
  CircleCheck,
  Eye,
  EyeOff,
  Flag,
  LayoutDashboard,
  PencilLine,
  Play,
  RotateCcw,
  Shuffle,
  Target,
  TriangleExclamationPoint,
} from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState, useQuestionProgress } from '@/hooks/useStores';
import { useHotkeys } from '@/hooks/useHotkeys';
import { useDocumentTitle } from '@/hooks/useMisc';
import { usePracticeLauncher } from '@/hooks/usePracticeLauncher';
import { progressActions, summarizeSession } from '@/services/progress/progressStore';
import { Button, ButtonLink, IconButton } from '@/components/common/Button';
import { ConfirmDialog, EmptyState, Kbd } from '@/components/common/Feedback';
import { ProgressBar } from '@/components/common/Progress';
import { StatusBadge, statusMeta } from '@/components/common/Status';
import { useToast } from '@/components/common/Toast';
import { MarkdownView } from '@/components/markdown/MarkdownView';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { RatingButtons } from '@/components/questions/RatingButtons';
import { percent } from '@/utils/text';
import { cn } from '@/utils/cn';
import type { PracticeSession, Rating } from '@/types/progress';

export default function PracticeSessionPage() {
  const progress = useProgressState();
  const session = progress.activeSession;
  useDocumentTitle('Practice session');

  if (!session) {
    return (
      <EmptyState
        icon={Target}
        title="No practice session is running"
        action={
          <ButtonLink to="/practice" variant="primary" icon={Play}>
            Set up a session
          </ButtonLink>
        }
      >
        Choose which questions to practise, how many, and whether to hide the topic like a real interview.
      </EmptyState>
    );
  }
  if (session.finishedAt) return <SessionSummary session={session} />;
  return <ActiveSession session={session} />;
}

function ActiveSession({ session }: { session: PracticeSession }) {
  const index = useContent();
  const toast = useToast();
  const [revealed, setRevealed] = useState(false);
  const [showContext, setShowContext] = useState(!session.config.hideContext);
  const [draft, setDraft] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const answerRef = useRef<HTMLDivElement>(null);

  const total = session.questionIds.length;
  const position = Math.min(session.index, total - 1);
  const questionId = session.questionIds[position];
  const question = index.byId.get(questionId);
  const qProgress = useQuestionProgress(questionId);
  const rated = Object.keys(session.results).length;
  const sessionRating = session.results[questionId];

  // Reset per-question UI state when moving between questions.
  useEffect(() => {
    setRevealed(false);
    setDraft('');
    setShowContext(!session.config.hideContext);
    window.scrollTo({ top: 0 });
  }, [questionId, session.config.hideContext]);

  const goTo = (i: number) => progressActions.updateSession({ index: Math.max(0, Math.min(total - 1, i)) });

  const nextUnrated = (from: number, results: Record<string, Rating>): number => {
    for (let step = 1; step <= total; step++) {
      const i = (from + step) % total;
      if (!results[session.questionIds[i]]) return i;
    }
    return -1;
  };

  const finish = () => {
    progressActions.finishSession();
  };

  const rate = (rating: Rating) => {
    if (!revealed) {
      toast.show('Reveal the answer and compare before rating yourself', 'info');
      return;
    }
    progressActions.recordSessionResult(questionId, rating);
    const results = { ...session.results, [questionId]: rating };
    const next = nextUnrated(position, results);
    if (next === -1) {
      finish();
      return;
    }
    goTo(next);
  };

  const random = () => {
    const candidates = session.questionIds.map((_, i) => i).filter((i) => i !== position && !session.results[session.questionIds[i]]);
    const pool = candidates.length ? candidates : session.questionIds.map((_, i) => i).filter((i) => i !== position);
    if (pool.length) goTo(pool[Math.floor(Math.random() * pool.length)]);
  };

  const toggleReveal = () => {
    setRevealed((r) => {
      if (!r) requestAnimationFrame(() => answerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      return !r;
    });
  };

  const toggleBookmark = () => {
    const added = progressActions.toggleBookmark(questionId);
    toast.show(added ? 'Bookmarked' : 'Bookmark removed', 'info');
  };

  useHotkeys({
    ' ': toggleReveal,
    ArrowLeft: () => goTo(position - 1),
    ArrowRight: () => goTo(position + 1),
    r: random,
    b: toggleBookmark,
    '1': () => rate('confident'),
    '2': () => rate('revision'),
    '3': () => rate('difficult'),
  });

  if (!question) {
    return (
      <EmptyState icon={Target} title="A question in this session no longer exists" action={<Button onClick={() => goTo(position + 1)}>Skip it</Button>}>
        The Markdown sources changed since this session started.
      </EmptyState>
    );
  }

  const part = index.partById.get(question.partId)!;

  return (
    <div className="mx-auto max-w-[56rem]">
      {/* Session header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[13px] text-fg-muted">{session.config.label}</p>
          <p className="text-[15px] font-semibold tabular-nums">
            Question {position + 1} of {total}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[13px] tabular-nums text-fg-muted">{rated} rated</span>
          <Button size="sm" variant="ghost" icon={Flag} onClick={() => (rated < total ? setConfirmEnd(true) : finish())}>
            End session
          </Button>
        </div>
      </div>
      <ProgressBar className="mt-3" value={(rated / total) * 100} label={`${rated} of ${total} questions rated`} />

      {/* Question card */}
      <section aria-labelledby="practice-question" className="mt-6 rounded-[20px] border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-fg-muted">
          {showContext ? (
            <>
              <span className="rounded-md bg-accent-tint px-2 py-0.5 font-medium text-accent">{question.label}</span>
              <span>
                Part {part.number}: {question.topic}
              </span>
            </>
          ) : (
            <span className="rounded-md bg-surface-2 px-2 py-0.5">Interview mode: context hidden</span>
          )}
          {sessionRating && <StatusBadge status={sessionRating} compact />}
          {session.config.hideContext && (
            <button type="button" onClick={() => setShowContext((s) => !s)} className="ml-auto text-[12.5px] font-medium text-accent hover:underline">
              {showContext ? 'Hide context' : 'Show context'}
            </button>
          )}
        </div>
        <h1 id="practice-question" className="mt-4 text-[24px] font-semibold text-fg title-display sm:text-[30px]">
          <InlineTitle text={question.title} />
        </h1>
        {question.prompt && (
          <div className="mt-5 rounded-xl bg-surface-2 p-4">
            <MarkdownView markdown={question.prompt} className="[--reading-size:15px]" />
          </div>
        )}

        <details className="group mt-6">
          <summary className="inline-flex cursor-pointer list-none items-center gap-2 text-[13.5px] font-medium text-fg-muted hover:text-fg [&::-webkit-details-marker]:hidden">
            <PencilLine aria-hidden className="size-4" />
            Outline your answer first
            <span className="text-[12px] font-normal text-fg-subtle">(not saved)</span>
          </summary>
          <label htmlFor="answer-draft" className="sr-only">
            Your answer outline
          </label>
          <textarea
            id="answer-draft"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={5}
            placeholder="Key points you would mention: definition, example, trade-offs, pitfalls…"
            className="mt-3 w-full resize-y rounded-xl border border-line-strong bg-surface-2 px-3.5 py-3 text-[14.5px] leading-relaxed focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </details>

        <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-5">
          <Button variant={revealed ? 'secondary' : 'primary'} size="lg" icon={revealed ? EyeOff : Eye} onClick={toggleReveal} aria-expanded={revealed} aria-controls="practice-answer">
            {revealed ? 'Hide answer' : 'Reveal answer'}
            <Kbd>Space</Kbd>
          </Button>
          <div className="ml-auto flex items-center gap-1">
            <IconButton icon={qProgress.bookmarked ? BookmarkCheck : Bookmark} label={qProgress.bookmarked ? 'Remove bookmark' : 'Bookmark'} shortcut="B" pressed={qProgress.bookmarked} onClick={toggleBookmark} />
            <IconButton icon={Shuffle} label="Random question in this session" shortcut="R" onClick={random} disabled={total < 2} />
            <IconButton icon={ArrowLeft} label="Previous question" shortcut="←" onClick={() => goTo(position - 1)} disabled={position === 0} />
            <IconButton icon={ArrowRight} label="Next question" shortcut="→" onClick={() => goTo(position + 1)} disabled={position >= total - 1} />
          </div>
        </div>
      </section>

      {/* Answer */}
      <div id="practice-answer" ref={answerRef} className="scroll-mt-20">
        {revealed && (
          <section aria-label="Model answer" className="reveal-enter mt-6">
            <div className="rounded-[20px] border border-line bg-surface p-6 shadow-card sm:p-8">
              <MarkdownView markdown={question.answerMarkdown} />
            </div>

            <div className="sticky bottom-4 z-10 mt-6 rounded-2xl border border-line bg-surface/95 p-4 shadow-lift backdrop-blur-md">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[14.5px] font-semibold">How did you do?</h2>
                <button
                  type="button"
                  onClick={() => rate('confident')}
                  className="inline-flex items-center gap-1 text-[12.5px] font-medium text-fg-muted hover:text-confident"
                >
                  <CircleCheck aria-hidden className="size-3.5" /> Mark as completed
                </button>
              </div>
              <RatingButtons current={sessionRating} onRate={rate} showKeys />
            </div>
          </section>
        )}
      </div>

      <ConfirmDialog
        open={confirmEnd}
        title="End this session now?"
        description={`${total - rated} question${total - rated === 1 ? ' is' : 's are'} not rated yet. They will count as not attempted in the summary.`}
        confirmLabel="End session"
        tone="primary"
        onConfirm={finish}
        onClose={() => setConfirmEnd(false)}
      />
    </div>
  );
}

function SessionSummary({ session }: { session: PracticeSession }) {
  const index = useContent();
  const navigate = useNavigate();
  const launch = usePracticeLauncher();
  const summary = useMemo(() => summarizeSession(session), [session]);
  const toRevisit = session.questionIds.filter((id) => session.results[id] && session.results[id] !== 'confident');

  const tiles: Array<{ label: string; value: string | number; tone?: string }> = [
    { label: 'Attempted', value: `${summary.attempted} of ${summary.total}` },
    { label: 'Got it', value: summary.confident, tone: 'text-confident' },
    { label: 'Needs revision', value: summary.revision, tone: 'text-revision' },
    { label: 'Difficult', value: summary.difficult, tone: 'text-difficult' },
    { label: 'Session completion', value: `${percent(summary.attempted, summary.total)}%` },
  ];

  return (
    <div className="mx-auto max-w-[56rem]">
      <p className="text-[13px] text-fg-muted">{summary.label}</p>
      <h1 className="mt-1 text-[30px] font-semibold title-display">Session complete</h1>
      <p className="mt-2 max-w-xl text-[15px] text-fg-muted">
        {summary.confident === summary.total
          ? 'Every question answered confidently.'
          : toRevisit.length > 0
            ? `${toRevisit.length} question${toRevisit.length === 1 ? '' : 's'} to revisit. Practise them again while they are fresh.`
            : 'Ratings are saved to each question.'}
      </p>

      <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="bg-surface px-4 py-4">
            <dt className="text-[12.5px] text-fg-muted">{t.label}</dt>
            <dd className={cn('mt-1 text-[22px] font-semibold tabular-nums', t.tone)}>{t.value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6 flex flex-wrap gap-2">
        {toRevisit.length > 0 && (
          <Button
            variant="primary"
            icon={RotateCcw}
            onClick={() => launch({ source: 'custom', questionIds: toRevisit, count: toRevisit.length, order: 'random', label: 'Revisit from last session', hideContext: session.config.hideContext })}
          >
            Practise the {toRevisit.length} again
          </Button>
        )}
        <Button icon={Target} onClick={() => navigate('/practice')}>
          New session
        </Button>
        <ButtonLink to="/" variant="ghost" icon={LayoutDashboard}>
          Dashboard
        </ButtonLink>
      </div>

      <section aria-labelledby="results-title" className="mt-10">
        <h2 id="results-title" className="mb-3 text-[17px] font-semibold title-snug">
          Results
        </h2>
        <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {session.questionIds.map((id, i) => {
            const q = index.byId.get(id);
            if (!q) return null;
            const r = session.results[id];
            const meta = statusMeta[r ?? 'new'];
            const Icon = r ? meta.icon : TriangleExclamationPoint;
            return (
              <li key={id}>
                <Link to={`/read/${id}`} className="flex items-start gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className="w-6 pt-0.5 text-right font-mono text-[12px] tabular-nums text-fg-subtle">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] leading-snug">
                      <InlineTitle text={q.title} />
                    </span>
                    <span className="text-[12.5px] text-fg-muted">
                      Part {q.partNumber}, {q.label}
                    </span>
                  </span>
                  <span className={cn('inline-flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium', r ? meta.text : 'text-fg-subtle')}>
                    <Icon aria-hidden className="size-3.5" />
                    {r ? meta.short : 'Not rated'}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
