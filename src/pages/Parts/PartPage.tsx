import { lazy, Suspense, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ArrowRight, Info, Lightbulb, Play, SearchX } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { usePracticeLauncher } from '@/hooks/usePracticeLauncher';
import { countStatuses } from '@/services/progress/statistics';
import { getQuestionProgress } from '@/services/progress/progressStore';
import { PageHeader } from '@/components/common/PageHeader';
import { Button, ButtonLink } from '@/components/common/Button';
import { StatusDistribution } from '@/components/common/Progress';
import { Segmented } from '@/components/common/Segmented';
import { EmptyState, Skeleton } from '@/components/common/Feedback';
import { QuestionRow } from '@/components/questions/QuestionRow';
import { NavigatorLegend, QuestionNavigator } from '@/components/questions/QuestionNavigator';
import NotFoundPage from '@/pages/NotFoundPage';
import { cn } from '@/utils/cn';

const MarkdownView = lazy(() => import('@/components/markdown/MarkdownView'));

type StatusFilter = 'all' | 'new' | 'confident' | 'revision' | 'difficult' | 'bookmarked';

export default function PartPage() {
  const { partId = '' } = useParams();
  const index = useContent();
  const progress = useProgressState();
  const launch = usePracticeLauncher();
  const [view, setView] = useState<'list' | 'grid'>('list');
  const [topic, setTopic] = useState<string>('all');
  const [status, setStatus] = useState<StatusFilter>('all');

  const part = index.partById.get(partId);
  const questions = useMemo(() => (part ? part.questionIds.map((id) => index.byId.get(id)!).filter(Boolean) : []), [part, index]);
  const counts = useMemo(() => countStatuses(progress, part?.questionIds ?? []), [progress, part]);

  const filtered = useMemo(
    () =>
      questions.filter((q) => {
        if (topic !== 'all' && q.topic !== topic) return false;
        const p = getQuestionProgress(progress, q.id);
        if (status === 'bookmarked') return p.bookmarked;
        return status === 'all' || p.status === status;
      }),
    [questions, topic, status, progress],
  );

  if (!part) return <NotFoundPage message="This Part does not exist in the current Markdown sources." />;

  const firstUnfinished = part.questionIds.find((id) => getQuestionProgress(progress, id).status !== 'confident');
  const groups = part.topics
    .map((t) => ({ topic: t.name, intro: part.sectionIntros.find((s) => s.name === t.name)?.markdown, items: filtered.filter((q) => q.topic === t.name) }))
    .filter((g) => g.items.length > 0);

  return (
    <div>
      <PageHeader
        crumbs={[{ label: 'All topics', to: '/parts' }, { label: `Part ${part.number}` }]}
        title={part.title}
        documentTitle={`Part ${part.number}: ${part.title}`}
        description={`Part ${part.number}, ${questions.length} questions across ${part.topics.length} topic${part.topics.length === 1 ? '' : 's'}.`}
        actions={
          <>
            <Button icon={Play} onClick={() => launch({ source: 'part', partId: part.id })}>
              Practise this Part
            </Button>
            {firstUnfinished && (
              <ButtonLink to={`/read/${firstUnfinished}`} variant="primary" iconRight={ArrowRight}>
                {counts.new === counts.total ? 'Start reading' : 'Continue'}
              </ButtonLink>
            )}
          </>
        }
      />

      <section className="rounded-2xl border border-line bg-surface p-5 shadow-card">
        <h2 className="sr-only">Progress in this Part</h2>
        <StatusDistribution counts={counts} />
      </section>

      {part.intro && (
        <details className="group mt-4 rounded-2xl border border-line bg-surface shadow-card">
          <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-[14.5px] font-medium [&::-webkit-details-marker]:hidden">
            <Info aria-hidden className="size-4 text-fg-subtle" />
            About this Part
            <span className="ml-auto text-[12.5px] font-normal text-fg-muted group-open:hidden">Show</span>
            <span className="ml-auto hidden text-[12.5px] font-normal text-fg-muted group-open:inline">Hide</span>
          </summary>
          <div className="border-t border-line px-5 py-5">
            <Suspense fallback={<Skeleton className="h-24" />}>
              <MarkdownView markdown={part.intro} />
            </Suspense>
            <p className="mt-4 break-all border-t border-line pt-3 text-[12.5px] text-fg-subtle">
              Source file: <span className="font-mono">{part.sourceFile}</span>
            </p>
          </div>
        </details>
      )}

      {/* Filters */}
      <div className="mt-8 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by topic">
          {[{ name: 'all', label: 'All topics' }, ...part.topics.map((t) => ({ name: t.name, label: t.name }))].map((t) => (
            <button
              key={t.name}
              type="button"
              aria-pressed={topic === t.name}
              onClick={() => setTopic(t.name)}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-[13px] transition-colors',
                topic === t.name ? 'border-accent bg-accent-tint text-accent' : 'border-line bg-surface text-fg-muted hover:text-fg',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="status-filter">
            Filter by status
          </label>
          <select
            id="status-filter"
            value={status}
            onChange={(e) => setStatus(e.target.value as StatusFilter)}
            className="h-9 rounded-lg border border-line-strong bg-surface px-3 text-[13px] text-fg"
          >
            <option value="all">All statuses</option>
            <option value="new">Not attempted</option>
            <option value="confident">Completed confidently</option>
            <option value="revision">Needs revision</option>
            <option value="difficult">Difficult</option>
            <option value="bookmarked">Bookmarked</option>
          </select>
          <Segmented<'list' | 'grid'>
            label="Layout"
            value={view}
            onChange={setView}
            options={[
              { value: 'list', label: 'List' },
              { value: 'grid', label: 'Grid' },
            ]}
          />
        </div>
      </div>

      <p className="mt-3 text-[13px] text-fg-muted" aria-live="polite">
        Showing {filtered.length} of {questions.length}
      </p>

      {filtered.length === 0 ? (
        <EmptyState icon={SearchX} title="No questions match these filters" className="mt-4">
          Change the topic or status filter to see more questions.
        </EmptyState>
      ) : view === 'grid' ? (
        <div className="mt-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
          <QuestionNavigator questionIds={filtered.map((q) => q.id)} title={`Part ${part.number} questions`} />
          <NavigatorLegend />
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          {groups.map((g) => (
            <section key={g.topic} aria-labelledby={`topic-${g.topic}`} className="rounded-2xl border border-line bg-surface p-2 shadow-card sm:p-3">
              <h2 id={`topic-${g.topic}`} className="px-3 pb-1 pt-2 text-[15px] font-semibold title-snug sm:px-4">
                {g.topic}
                <span className="ml-2 text-[13px] font-normal text-fg-muted">{g.items.length}</span>
              </h2>
              {g.intro && (
                <Suspense fallback={null}>
                  <div className="mx-3 mb-2 mt-1 text-[14px] sm:mx-4">
                    <MarkdownView markdown={g.intro} className="[--reading-size:14px]" />
                  </div>
                </Suspense>
              )}
              <ul>
                {g.items.map((q) => (
                  <QuestionRow key={q.id} question={q} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {part.tips && (
        <section className="mt-8 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6" aria-labelledby="tips-title">
          <h2 id="tips-title" className="mb-4 inline-flex items-center gap-2 text-[16px] font-semibold title-snug">
            <Lightbulb aria-hidden className="size-4 text-accent" />
            Interview delivery tips
          </h2>
          <Suspense fallback={<Skeleton className="h-24" />}>
            <MarkdownView markdown={part.tips} />
          </Suspense>
        </section>
      )}
    </div>
  );
}
