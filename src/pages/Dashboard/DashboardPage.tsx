import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CircleDot,
  Bookmark,
  CalendarDays,
  CircleCheck,
  Eye,
  ListChecks,
  Play,
  RotateCcw,
  Shuffle,
  StickyNote,
  TriangleExclamationPoint,
  type LucideIcon,
} from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { usePracticeLauncher, useQuizLauncher } from '@/hooks/usePracticeLauncher';
import { overview, partStats } from '@/services/progress/statistics';
import { dailySet, randomQuestionId } from '@/services/practice/practiceService';
import { getQuestionProgress } from '@/services/progress/progressStore';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { Button, ButtonLink } from '@/components/common/Button';
import { ProgressBar, StatusDistribution } from '@/components/common/Progress';
import { StatusIcon } from '@/components/common/Status';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { relativeTime } from '@/utils/date';
import { cn } from '@/utils/cn';
import type { ActivityType } from '@/types/progress';

const activityVerb: Record<ActivityType, { label: string; icon: LucideIcon }> = {
  viewed: { label: 'Read', icon: Eye },
  completed: { label: 'Completed', icon: CircleCheck },
  rated: { label: 'Rated', icon: RotateCcw },
  bookmarked: { label: 'Bookmarked', icon: Bookmark },
  noted: { label: 'Added a note to', icon: StickyNote },
};

export default function DashboardPage() {
  const index = useContent();
  const progress = useProgressState();
  const navigate = useNavigate();
  const launch = usePracticeLauncher();
  const launchQuiz = useQuizLauncher();

  const stats = useMemo(() => overview(index, progress), [index, progress]);
  const parts = useMemo(() => partStats(index, progress), [index, progress]);
  const daily = useMemo(() => dailySet(index, progress, 5), [index, progress]);
  const lastQuestion = progress.lastVisited ? index.byId.get(progress.lastVisited.questionId) : undefined;
  const activity = progress.activity.filter((a) => index.byId.has(a.questionId)).slice(0, 8);
  const active = progress.activeSession && !progress.activeSession.finishedAt ? progress.activeSession : undefined;

  const quick: Array<{ label: string; detail: string; icon: LucideIcon; onClick: () => void; disabled?: boolean }> = [
    {
      label: 'Random question',
      detail: `From all ${stats.total}`,
      icon: Shuffle,
      onClick: () => {
        const id = randomQuestionId(index, lastQuestion?.id);
        if (id) navigate(`/read/${id}`);
      },
    },
    {
      label: 'Quick quiz',
      detail: '10 random multiple-choice questions',
      icon: CircleDot,
      onClick: () => launchQuiz({ mode: 'mcq', questionIds: index.questions.map((q) => q.id), count: 10, order: 'random', label: 'Multiple choice: quick quiz' }),
    },
    { label: 'Continue unfinished', detail: `${stats.remaining} not completed`, icon: ListChecks, onClick: () => launch({ source: 'incomplete', order: 'sequential' }), disabled: stats.remaining === 0 },
    { label: 'Practise bookmarked', detail: `${stats.bookmarked} bookmarked`, icon: Bookmark, onClick: () => launch({ source: 'bookmarked' }), disabled: stats.bookmarked === 0 },
    { label: 'Practise difficult', detail: `${stats.difficult} difficult`, icon: TriangleExclamationPoint, onClick: () => launch({ source: 'difficult' }), disabled: stats.difficult === 0 },
  ];

  return (
    <div>
      <PageHeader
        title="Your preparation"
        documentTitle="Dashboard"
        description={
          stats.completed === 0
            ? `${stats.total} questions across ${stats.parts} Parts. Read an answer, then practise explaining it without looking.`
            : `${stats.completed} of ${stats.total} questions completed confidently. ${stats.remaining} to go.`
        }
        actions={
          <>
            <ButtonLink to="/practice" variant="primary" icon={Play}>
              Start practice
            </ButtonLink>
            <ButtonLink to="/parts" icon={BookOpen}>
              Browse topics
            </ButtonLink>
          </>
        }
      />

      {/* Overview */}
      <section aria-labelledby="overview-title" className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
        <h2 id="overview-title" className="sr-only">
          Overview
        </h2>
        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          <div className="md:w-48 md:shrink-0">
            <p className="text-[44px] font-semibold leading-none tabular-nums title-display">{stats.percent}%</p>
            <p className="mt-2 text-[13px] text-fg-muted">overall preparation</p>
          </div>
          <div className="min-w-0 flex-1">
            <StatusDistribution counts={stats} />
          </div>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-5 text-[13px] sm:grid-cols-3 lg:grid-cols-6">
          {[
            ['Parts', stats.parts],
            ['Questions', stats.total],
            ['Completed', stats.completed],
            ['Remaining', stats.remaining],
            ['Bookmarked', stats.bookmarked],
            ['Marked difficult', stats.difficult],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-fg-muted">{label}</dt>
              <dd className="mt-0.5 text-[20px] font-semibold tabular-nums text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-8 grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-8">
          {/* Continue learning */}
          {(active || lastQuestion) && (
            <section aria-labelledby="continue-title">
              <SectionTitle id="continue-title">Continue learning</SectionTitle>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {lastQuestion && (
                  <Link
                    to={`/read/${lastQuestion.id}`}
                    className="group flex min-w-0 flex-col rounded-2xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong"
                  >
                    <span className="flex items-center gap-2 text-[13px] text-fg-muted">
                      <StatusIcon status={getQuestionProgress(progress, lastQuestion.id).status} />
                      Last read: Part {lastQuestion.partNumber}, {lastQuestion.label}
                    </span>
                    <span className="mt-2 line-clamp-2 text-[16px] font-medium leading-snug text-fg title-snug">
                      <InlineTitle text={lastQuestion.title} />
                    </span>
                    <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-[14px] font-medium text-accent">
                      Continue reading <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                )}
                {active && (
                  <Link
                    to="/practice/session"
                    className="group flex min-w-0 flex-col rounded-2xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong"
                  >
                    <span className="text-[13px] text-fg-muted">Practice session in progress</span>
                    <span className="mt-2 text-[16px] font-medium leading-snug title-snug">{active.config.label}</span>
                    <ProgressBar
                      className="mt-3"
                      value={(Object.keys(active.results).length / active.questionIds.length) * 100}
                      label="Session progress"
                    />
                    <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-[14px] font-medium text-accent">
                      Resume at question {Math.min(active.index + 1, active.questionIds.length)} of {active.questionIds.length}
                      <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                )}
              </div>
            </section>
          )}

          {/* Part progress */}
          <section aria-labelledby="parts-title">
            <SectionTitle id="parts-title" aside={<Link to="/parts" className="hover:text-fg hover:underline">All topics</Link>}>
              Part progress
            </SectionTitle>
            <ol className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
              {parts.map(({ part, total, confident, revision, difficult, percent, nextQuestionId }) => (
                <li key={part.id} className="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 px-4 py-3.5 sm:grid-cols-[2.25rem_minmax(0,1fr)_11rem_auto] sm:px-5">
                  <span className="font-mono text-[13px] tabular-nums text-fg-subtle">{String(part.number).padStart(2, '0')}</span>
                  <div className="min-w-0">
                    <Link to={`/parts/${part.id}`} className="block truncate text-[14.5px] font-medium text-fg hover:text-accent">
                      {part.title}
                    </Link>
                    <p className="mt-0.5 text-[12.5px] text-fg-muted">
                      {confident} of {total} completed
                      {revision + difficult > 0 && `, ${revision + difficult} to revisit`}
                    </p>
                  </div>
                  <div className="col-start-2 flex items-center gap-3 sm:col-start-auto">
                    <ProgressBar value={percent} label={`Part ${part.number} progress`} tone="confident" />
                    <span className="w-9 text-right text-[12.5px] tabular-nums text-fg-muted">{percent}%</span>
                  </div>
                  <Link
                    to={nextQuestionId ? `/read/${nextQuestionId}` : `/parts/${part.id}`}
                    className="col-start-2 inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline sm:col-start-auto"
                    aria-label={`${nextQuestionId ? 'Continue' : 'Review'} Part ${part.number}`}
                  >
                    {nextQuestionId ? (confident + revision + difficult === 0 ? 'Start' : 'Continue') : 'Review'}
                    <ArrowRight aria-hidden className="size-3.5" />
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-8">
          {/* Quick practice */}
          <section aria-labelledby="quick-title">
            <SectionTitle id="quick-title">Quick practice</SectionTitle>
            <ul className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
              {quick.map(({ label, detail, icon: Icon, onClick, disabled }) => (
                <li key={label} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    onClick={onClick}
                    disabled={disabled}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Icon aria-hidden className="size-4 text-accent" />
                    <span className="flex-1">
                      <span className="block text-[14px] font-medium">{label}</span>
                      <span className="block text-[12.5px] text-fg-muted">{detail}</span>
                    </span>
                    <ArrowRight aria-hidden className="size-4 text-fg-subtle" />
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {/* Daily practice */}
          <section aria-labelledby="daily-title">
            <SectionTitle id="daily-title" aside={<span className="inline-flex items-center gap-1"><CalendarDays aria-hidden className="size-3.5" />Today</span>}>
              Daily practice
            </SectionTitle>
            {daily.length === 0 ? (
              <p className="rounded-2xl border border-line bg-surface p-5 text-[14px] text-fg-muted">
                Everything is completed confidently. Revisit a Part to keep it fresh.
              </p>
            ) : (
              <div className="rounded-2xl border border-line bg-surface p-4 shadow-card">
                <ol className="space-y-1">
                  {daily.map((id) => {
                    const q = index.byId.get(id)!;
                    return (
                      <li key={id}>
                        <Link to={`/read/${id}`} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-[13.5px] hover:bg-surface-2">
                          <StatusIcon status={getQuestionProgress(progress, id).status} className="mt-0.5 size-3.5" />
                          <span className="line-clamp-2 leading-snug">
                            <InlineTitle text={q.title} />
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
                <Button
                  variant="primary"
                  size="sm"
                  icon={Play}
                  className="mt-3 w-full"
                  onClick={() => launch({ source: 'custom', questionIds: daily, order: 'sequential', count: daily.length, label: 'Daily practice' })}
                >
                  Practise today’s {daily.length}
                </Button>
              </div>
            )}
          </section>

          {/* Recent activity */}
          <section aria-labelledby="activity-title">
            <SectionTitle id="activity-title">Recent activity</SectionTitle>
            {activity.length === 0 ? (
              <p className="text-[14px] text-fg-muted">Questions you read, rate, or bookmark will appear here.</p>
            ) : (
              <ol className="space-y-0.5">
                {activity.map((a, i) => {
                  const q = index.byId.get(a.questionId)!;
                  const verb = activityVerb[a.type];
                  const Icon = verb.icon;
                  return (
                    <li key={`${a.at}-${i}`}>
                      <Link to={`/read/${q.id}`} className="flex items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-surface-2">
                        <Icon aria-hidden className={cn('mt-0.5 size-3.5 shrink-0', a.type === 'completed' ? 'text-confident' : 'text-fg-subtle')} />
                        <span className="min-w-0 flex-1 text-[13px] leading-snug">
                          <span className="text-fg-muted">
                            {a.type === 'rated' && a.rating ? (a.rating === 'difficult' ? 'Marked difficult:' : 'Needs revision:') : `${verb.label}:`}
                          </span>{' '}
                          <span className="text-fg">{q.label}</span>
                          <span className="block truncate text-fg-muted">{q.answerHeading}</span>
                        </span>
                        <time dateTime={a.at} className="shrink-0 text-[12px] text-fg-subtle">
                          {relativeTime(a.at)}
                        </time>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
