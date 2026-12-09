import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Flag, LayoutDashboard, ListChecks, Play, RotateCcw, Target, Trophy } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { useHotkeys } from '@/hooks/useHotkeys';
import { useDocumentTitle } from '@/hooks/useMisc';
import { useQuizLauncher } from '@/hooks/usePracticeLauncher';
import { progressActions } from '@/services/progress/progressStore';
import { answerScore, itemMaxScore, missedQuestionIds, quizModeLabels, summarizeQuiz } from '@/services/practice/quizService';
import { Button, ButtonLink, IconButton } from '@/components/common/Button';
import { ConfirmDialog, EmptyState } from '@/components/common/Feedback';
import { ProgressBar } from '@/components/common/Progress';
import { useToast } from '@/components/common/Toast';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { McqItem } from '@/components/quiz/McqItem';
import { InterviewMcqItem } from '@/components/quiz/InterviewMcqItem';
import { ClozeItem } from '@/components/quiz/ClozeItem';
import { MatchItem } from '@/components/quiz/MatchItem';
import { TimedItem } from '@/components/quiz/TimedItem';
import { percent } from '@/utils/text';
import { cn } from '@/utils/cn';
import type { QuizAnswer, QuizItem, QuizSession } from '@/types/progress';

export default function QuizPage() {
  const progress = useProgressState();
  const quiz = progress.activeQuiz;
  useDocumentTitle(quiz ? quizModeLabels[quiz.mode] : 'Quiz');

  if (!quiz) {
    return (
      <EmptyState
        icon={ListChecks}
        title="No quiz is running"
        action={
          <ButtonLink to="/practice?mode=mcq" variant="primary" icon={Play}>
            Set up a quiz
          </ButtonLink>
        }
      >
        Choose multiple choice, fill in the blanks, match pairs, or a timed mock interview on the Practice page.
      </EmptyState>
    );
  }
  return quiz.finishedAt ? <QuizResults quiz={quiz} /> : <ActiveQuiz quiz={quiz} />;
}

const itemQuestionIds = (item: QuizItem): string[] => (item.kind === 'match' ? item.questionIds : [item.questionId]);

function ActiveQuiz({ quiz }: { quiz: QuizSession }) {
  const toast = useToast();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const total = quiz.items.length;
  const position = Math.min(quiz.index, total - 1);
  const item = quiz.items[position];
  const answer = quiz.answers[position];
  const answeredCount = Object.keys(quiz.answers).length;
  const score = Object.values(quiz.answers).reduce((n, a) => n + answerScore(a), 0);
  const maxSoFar = Object.keys(quiz.answers).reduce((n, k) => n + itemMaxScore(quiz.items[Number(k)]), 0);
  const unit = quiz.mode === 'match' ? 'Board' : 'Question';

  const finish = () => progressActions.finishQuiz(summarizeQuiz({ ...quiz, finishedAt: new Date().toISOString() }));
  const goTo = (i: number) => progressActions.setQuizIndex(i);

  const next = () => {
    if (position < total - 1) goTo(position + 1);
    else if (answeredCount === total) finish();
    else {
      const firstOpen = quiz.items.findIndex((_, i) => !quiz.answers[i]);
      goTo(firstOpen);
      toast.show('Some questions are still unanswered', 'info');
    }
  };

  const onAnswer = (a: QuizAnswer, results: Array<{ questionId: string; correct: boolean }>) => {
    progressActions.answerQuizItem(position, a, results);
  };

  useHotkeys({
    ArrowLeft: () => goTo(position - 1),
    ArrowRight: () => goTo(position + 1),
    // Only claim Enter once the item is answered; before that, the item uses Enter to check its answer.
    ...(answer ? { Enter: next } : {}),
  });

  const view = (() => {
    const key = `${quiz.id}-${position}`;
    switch (item.kind) {
      case 'mcq-excerpt':
      case 'mcq-question':
        return <McqItem key={key} item={item} answer={answer} onAnswer={onAnswer} />;
      case 'mcq-interview':
        return <InterviewMcqItem key={key} item={item} answer={answer} onAnswer={onAnswer} />;
      case 'cloze':
        return <ClozeItem key={key} item={item} answer={answer} onAnswer={onAnswer} />;
      case 'match':
        return <MatchItem key={key} item={item} answer={answer} onAnswer={onAnswer} />;
      case 'timed':
        return <TimedItem key={key} item={item} answer={answer} onAnswer={onAnswer} seconds={quiz.secondsPerQuestion ?? 120} />;
    }
  })();

  const isLast = position === total - 1;

  return (
    <div className="mx-auto max-w-[56rem]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[13px] text-fg-muted">{quiz.label}</p>
          <p className="text-[15px] font-semibold tabular-nums">
            {unit} {position + 1} of {total}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {quiz.mode !== 'timed' && (
            <span className="text-[13px] tabular-nums text-fg-muted" aria-label={`Score ${score} of ${maxSoFar}`}>
              Score {score}/{maxSoFar}
            </span>
          )}
          <Button size="sm" variant="ghost" icon={Flag} onClick={() => (answeredCount < total ? setConfirmEnd(true) : finish())}>
            End quiz
          </Button>
        </div>
      </div>
      <ProgressBar className="mt-3" value={(answeredCount / total) * 100} label={`${answeredCount} of ${total} answered`} />

      <section aria-label={`${unit} ${position + 1}`} className="mt-6 rounded-[20px] border border-line bg-surface p-6 shadow-card sm:p-8">
        {view}
      </section>

      <nav aria-label="Quiz navigation" className="mt-5 flex items-center justify-between gap-2">
        <IconButton icon={ArrowLeft} label={`Previous ${unit.toLowerCase()}`} shortcut="←" onClick={() => goTo(position - 1)} disabled={position === 0} />
        <div className="flex items-center gap-2">
          {!answer && (
            <Button variant="ghost" onClick={() => goTo(position + 1)} disabled={isLast}>
              Skip
            </Button>
          )}
          <Button variant={answer ? 'primary' : 'secondary'} iconRight={ArrowRight} onClick={next} disabled={!answer && isLast}>
            {isLast && answeredCount === total ? 'See results' : `Next ${unit.toLowerCase()}`}
          </Button>
        </div>
      </nav>

      <ConfirmDialog
        open={confirmEnd}
        title="End this quiz now?"
        description={`${total - answeredCount} ${unit.toLowerCase()}${total - answeredCount === 1 ? '' : 's'} not answered yet. They will count as zero in the results.`}
        confirmLabel="End quiz"
        tone="primary"
        onConfirm={finish}
        onClose={() => setConfirmEnd(false)}
      />
    </div>
  );
}

function QuizResults({ quiz }: { quiz: QuizSession }) {
  const index = useContent();
  const navigate = useNavigate();
  const toast = useToast();
  const launchQuiz = useQuizLauncher();
  const summary = useMemo(() => summarizeQuiz(quiz), [quiz]);
  const missed = useMemo(() => missedQuestionIds(quiz), [quiz]);
  const pct = percent(summary.score, summary.maxScore);

  const retryMissed = () =>
    launchQuiz({
      mode: quiz.mode,
      questionIds: missed,
      count: missed.length,
      order: 'random',
      label: `${quizModeLabels[quiz.mode]}: missed questions`,
      secondsPerQuestion: quiz.secondsPerQuestion,
    });

  const markMissedForRevision = () => {
    for (const id of missed) progressActions.rate(id, 'revision', 'practice');
    toast.show(`${missed.length} question${missed.length === 1 ? '' : 's'} added to Needs revision`);
  };

  return (
    <div className="mx-auto max-w-[56rem]">
      <p className="text-[13px] text-fg-muted">{quiz.label}</p>
      <h1 className="mt-1 inline-flex items-center gap-3 text-[30px] font-semibold title-display">
        <Trophy aria-hidden className="size-7 text-accent" /> Quiz complete
      </h1>

      <dl className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
        {[
          ['Score', `${summary.score} of ${summary.maxScore}`],
          ['Result', `${pct}%`],
          [quiz.mode === 'match' ? 'Boards' : 'Questions', `${Object.keys(quiz.answers).length} of ${summary.items} answered`],
          ['To revisit', missed.length],
        ].map(([label, value]) => (
          <div key={label as string} className="bg-surface px-4 py-4">
            <dt className="text-[12.5px] text-fg-muted">{label}</dt>
            <dd className="mt-1 text-[20px] font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6 flex flex-wrap gap-2">
        {missed.length > 0 && (
          <>
            <Button variant="primary" icon={RotateCcw} onClick={retryMissed}>
              Retry the {missed.length} missed
            </Button>
            <Button icon={ListChecks} onClick={markMissedForRevision}>
              Add missed to Needs revision
            </Button>
          </>
        )}
        <Button icon={Target} onClick={() => navigate(`/practice?mode=${quiz.mode}`)}>
          New quiz
        </Button>
        <ButtonLink to="/" variant="ghost" icon={LayoutDashboard}>
          Dashboard
        </ButtonLink>
      </div>

      <section aria-labelledby="quiz-results-title" className="mt-10">
        <h2 id="quiz-results-title" className="mb-3 text-[17px] font-semibold title-snug">
          Results
        </h2>
        <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {quiz.items.map((item, i) => {
            const a = quiz.answers[i];
            const got = a ? answerScore(a) : 0;
            const max = itemMaxScore(item);
            const ok = a && got === max;
            return (
              <li key={i} className="px-4 py-3">
                <div className="flex items-start gap-3">
                  <span className="w-6 pt-0.5 text-right font-mono text-[12px] tabular-nums text-fg-subtle">{i + 1}</span>
                  <div className="min-w-0 flex-1 space-y-1">
                    {itemQuestionIds(item).map((id) => {
                      const q = index.byId.get(id);
                      return q ? (
                        <Link key={id} to={`/read/${id}`} className="block text-[14px] leading-snug hover:text-accent">
                          <InlineTitle text={q.title} />
                        </Link>
                      ) : null;
                    })}
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-md px-2 py-0.5 text-[12.5px] font-medium tabular-nums',
                      !a ? 'text-fg-subtle' : ok ? 'bg-confident-tint text-confident' : 'bg-difficult-tint text-difficult',
                    )}
                  >
                    {!a ? 'Not answered' : `${got}/${max}`}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
