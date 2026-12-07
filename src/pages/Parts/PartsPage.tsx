import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Play } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { usePracticeLauncher } from '@/hooks/usePracticeLauncher';
import { partStats } from '@/services/progress/statistics';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/common/Button';
import { StatusDistribution } from '@/components/common/Progress';
import { pluralize } from '@/utils/text';

export default function PartsPage() {
  const index = useContent();
  const progress = useProgressState();
  const launch = usePracticeLauncher();
  const stats = useMemo(() => partStats(index, progress), [index, progress]);

  return (
    <div>
      <PageHeader
        title="All topics"
        description={`${index.parts.length} Parts and ${index.questions.length} questions, read directly from your Markdown answer files.`}
        crumbs={[{ label: 'Dashboard', to: '/' }, { label: 'All topics' }]}
      />
      <ol className="space-y-3">
        {stats.map((s) => (
          <li key={s.part.id} className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
              <div className="flex min-w-0 flex-1 gap-4">
                <span className="font-mono text-[15px] tabular-nums text-fg-subtle">{String(s.part.number).padStart(2, '0')}</span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[18px] font-semibold title-snug">
                    <Link to={`/parts/${s.part.id}`} className="hover:text-accent">
                      {s.part.title}
                    </Link>
                  </h2>
                  <p className="mt-1 text-[13.5px] text-fg-muted">
                    {pluralize(s.total, 'question')}
                    {s.part.topics.length > 1 && <> in {s.part.topics.map((t) => t.name).join(', ')}</>}
                  </p>
                  <StatusDistribution counts={s} className="mt-4 max-w-xl" showLegend={false} />
                  <p className="mt-2 text-[12.5px] text-fg-muted">
                    {s.confident} completed, {s.revision} needs revision, {s.difficult} difficult, {s.new} not attempted
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 gap-2 pl-9 lg:pl-0">
                <Button size="sm" icon={Play} onClick={() => launch({ source: 'part', partId: s.part.id })}>
                  Practise
                </Button>
                <Link
                  to={s.nextQuestionId ? `/read/${s.nextQuestionId}` : `/parts/${s.part.id}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-[13px] font-medium text-accent-fg hover:bg-accent-hover"
                >
                  {s.new === s.total ? 'Start reading' : s.nextQuestionId ? 'Continue' : 'Review'}
                  <ArrowRight aria-hidden className="size-3.5" />
                </Link>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
