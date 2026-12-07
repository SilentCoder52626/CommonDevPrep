import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck, Play } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { usePracticeLauncher } from '@/hooks/usePracticeLauncher';
import { getQuestionProgress } from '@/services/progress/progressStore';
import { weakAreas } from '@/services/progress/statistics';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/common/Feedback';
import { Segmented } from '@/components/common/Segmented';
import { QuestionRow } from '@/components/questions/QuestionRow';
import { relativeTime } from '@/utils/date';

type Tab = 'difficult' | 'revision';

export default function ReviewPage() {
  const index = useContent();
  const progress = useProgressState();
  const launch = usePracticeLauncher();
  const [tab, setTab] = useState<Tab>('difficult');

  const lists = useMemo(() => {
    const pick = (s: Tab) =>
      index.questions
        .filter((q) => getQuestionProgress(progress, q.id).status === s)
        .sort((a, b) => (getQuestionProgress(progress, b.id).updatedAt ?? '').localeCompare(getQuestionProgress(progress, a.id).updatedAt ?? ''));
    return { difficult: pick('difficult'), revision: pick('revision') };
  }, [index, progress]);
  const weak = useMemo(() => weakAreas(index, progress, 5), [index, progress]);
  const current = lists[tab];

  return (
    <div>
      <PageHeader
        title="Difficult questions"
        description="Questions you marked difficult or rated as needing revision, newest first. Practise them until you can rate them “Got it”."
        crumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Difficult questions' }]}
        actions={
          lists.difficult.length + lists.revision.length > 0 && (
            <Button
              variant="primary"
              icon={Play}
              onClick={() =>
                launch({
                  source: 'custom',
                  questionIds: [...lists.difficult, ...lists.revision].map((q) => q.id),
                  count: lists.difficult.length + lists.revision.length,
                  label: 'Random revision',
                })
              }
            >
              Random revision
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented<Tab>
              label="Show"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'difficult', label: `Difficult (${lists.difficult.length})` },
                { value: 'revision', label: `Needs revision (${lists.revision.length})` },
              ]}
            />
            {current.length > 0 && (
              <Button size="sm" icon={Play} onClick={() => launch({ source: tab })}>
                Practise {current.length}
              </Button>
            )}
          </div>

          <div className="mt-5">
            {current.length === 0 ? (
              <EmptyState icon={CircleCheck} title={tab === 'difficult' ? 'Nothing marked difficult' : 'Nothing needs revision'}>
                {tab === 'difficult'
                  ? 'When a question is hard to explain, rate it “Difficult” in practice or reading. It will appear here.'
                  : 'Questions you rate “Needs revision” appear here so you can return to them.'}
              </EmptyState>
            ) : (
              <ul className="rounded-2xl border border-line bg-surface p-2 shadow-card sm:p-3">
                {current.map((q) => {
                  const p = getQuestionProgress(progress, q.id);
                  return (
                    <QuestionRow
                      key={q.id}
                      question={q}
                      showPart
                      extra={
                        p.updatedAt && (
                          <span className="mt-0.5 block text-[12px] text-fg-subtle">
                            Rated {relativeTime(p.updatedAt)}
                            {p.reviews.length > 1 && `, ${p.reviews.length} reviews`}
                          </span>
                        )
                      }
                    />
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <aside>
          <SectionTitle>Weak areas</SectionTitle>
          {weak.length === 0 ? (
            <p className="text-[13.5px] text-fg-muted">Topics with the most difficult or revision ratings will be listed here.</p>
          ) : (
            <ol className="space-y-2">
              {weak.map((w) => (
                <li key={w.key} className="rounded-xl border border-line bg-surface px-4 py-3">
                  <Link to={`/parts/${w.partId}`} className="text-[14px] font-medium hover:text-accent">
                    {w.topic}
                  </Link>
                  <p className="mt-0.5 text-[12.5px] text-fg-muted">
                    Part {w.partNumber}: {w.difficult} difficult, {w.revision} revision, of {w.total}
                  </p>
                  <button
                    type="button"
                    onClick={() => launch({ source: 'topic', topicKey: w.key })}
                    className="mt-1.5 text-[12.5px] font-medium text-accent hover:underline"
                  >
                    Practise this topic
                  </button>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </div>
  );
}
