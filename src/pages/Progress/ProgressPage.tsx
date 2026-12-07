import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { usePracticeLauncher } from '@/hooks/usePracticeLauncher';
import { overview, partStats, weakAreas } from '@/services/progress/statistics';
import { progressActions } from '@/services/progress/progressStore';
import { PageHeader, SectionTitle } from '@/components/common/PageHeader';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/Feedback';
import { ProgressBar, StatusDistribution } from '@/components/common/Progress';
import { useToast } from '@/components/common/Toast';
import { ProgressTransfer } from '@/components/progress/ProgressTransfer';
import { formatDateTime } from '@/utils/date';
import { quizModeLabels } from '@/services/practice/quizService';
import { percent } from '@/utils/text';

export default function ProgressPage() {
  const index = useContent();
  const progress = useProgressState();
  const launch = usePracticeLauncher();
  const toast = useToast();
  const [confirmReset, setConfirmReset] = useState(false);

  const stats = useMemo(() => overview(index, progress), [index, progress]);
  const parts = useMemo(() => partStats(index, progress), [index, progress]);
  const weak = useMemo(() => weakAreas(index, progress, 8), [index, progress]);
  const totalReviews = useMemo(() => Object.values(progress.questions).reduce((n, q) => n + q.reviews.length, 0), [progress]);

  return (
    <div>
      <PageHeader
        title="Progress"
        description="Calculated from your saved ratings. Only questions rated “Got it” count as completed; reading an answer does not."
        crumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Progress' }]}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <ProgressTransfer />
            <Button variant="ghost" icon={RotateCcw} onClick={() => setConfirmReset(true)}>
              Reset progress
            </Button>
          </div>
        }
      />

      <section className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6" aria-labelledby="overall-title">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="overall-title" className="text-[17px] font-semibold title-snug">
            Overall: {stats.percent}% complete
          </h2>
          <p className="text-[13px] text-fg-muted">
            {totalReviews} self-ratings recorded, {progress.sessionHistory.length} practice sessions, {stats.notes} notes
          </p>
        </div>
        <StatusDistribution counts={stats} className="mt-4" />
      </section>

      <section className="mt-8" aria-labelledby="by-part-title">
        <SectionTitle id="by-part-title">By Part</SectionTitle>
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card" tabIndex={0} role="region" aria-label="Progress by Part">
          <table className="w-full min-w-[44rem] text-[13.5px]">
            <thead>
              <tr className="border-b border-line-strong bg-surface-2 text-left text-[12.5px] text-fg-muted">
                <th scope="col" className="px-4 py-2.5 font-medium">Part</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Questions</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Got it</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Revision</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Difficult</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Not attempted</th>
                <th scope="col" className="w-48 px-4 py-2.5 font-medium">Completion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {parts.map((p) => (
                <tr key={p.part.id}>
                  <th scope="row" className="px-4 py-3 text-left font-normal">
                    <Link to={`/parts/${p.part.id}`} className="hover:text-accent">
                      <span className="mr-2 font-mono text-[12px] text-fg-subtle">{p.part.number}</span>
                      {p.part.title}
                    </Link>
                  </th>
                  <td className="px-3 py-3 text-right tabular-nums">{p.total}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-confident">{p.confident}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-revision">{p.revision}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-difficult">{p.difficult}</td>
                  <td className="px-3 py-3 text-right tabular-nums text-fg-muted">{p.new}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <ProgressBar value={p.percent} label={`Part ${p.part.number} completion`} tone="confident" />
                      <span className="w-9 text-right tabular-nums text-fg-muted">{p.percent}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section aria-labelledby="weak-title">
          <SectionTitle id="weak-title">Weak areas</SectionTitle>
          {weak.length === 0 ? (
            <p className="rounded-2xl border border-line bg-surface p-5 text-[14px] text-fg-muted">
              No weak areas yet. Topics appear here when you rate questions “Needs revision” or “Difficult”.
            </p>
          ) : (
            <ol className="divide-y divide-line rounded-2xl border border-line bg-surface shadow-card">
              {weak.map((w) => (
                <li key={w.key} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[14px] font-medium">{w.topic}</p>
                    <p className="text-[12.5px] text-fg-muted">
                      Part {w.partNumber}: {w.difficult} difficult, {w.revision} revision, {w.struggles} non-confident ratings
                    </p>
                  </div>
                  <Button size="sm" onClick={() => launch({ source: 'topic', topicKey: w.key })}>
                    Practise
                  </Button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="sessions-title">
          <SectionTitle id="sessions-title">Practice history</SectionTitle>
          {progress.sessionHistory.length === 0 ? (
            <p className="rounded-2xl border border-line bg-surface p-5 text-[14px] text-fg-muted">Finished practice sessions are listed here.</p>
          ) : (
            <ol className="divide-y divide-line rounded-2xl border border-line bg-surface shadow-card">
              {progress.sessionHistory.map((s) => (
                <li key={s.id} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="truncate text-[14px] font-medium">{s.label}</p>
                    <time dateTime={s.finishedAt} className="shrink-0 text-[12px] text-fg-subtle">
                      {formatDateTime(s.finishedAt)}
                    </time>
                  </div>
                  <p className="mt-0.5 text-[12.5px] text-fg-muted">
                    {s.attempted} of {s.total} attempted ({percent(s.attempted, s.total)}%): {s.confident} got it, {s.revision} revision, {s.difficult} difficult
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <section className="mt-8" aria-labelledby="quiz-history-title">
        <SectionTitle id="quiz-history-title" aside={<Link to="/practice?mode=mcq" className="hover:underline">Start a quiz</Link>}>
          Quiz results
        </SectionTitle>
        {progress.quizHistory.length === 0 ? (
          <p className="rounded-2xl border border-line bg-surface p-5 text-[14px] text-fg-muted">
            Multiple choice, fill in the blanks, match pairs, and timed mock interviews appear here with their scores.
          </p>
        ) : (
          <ol className="divide-y divide-line rounded-2xl border border-line bg-surface shadow-card">
            {progress.quizHistory.slice(0, 15).map((q) => (
              <li key={q.id} className="flex items-center gap-4 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{q.label}</p>
                  <p className="text-[12.5px] text-fg-muted">
                    {quizModeLabels[q.mode]}, {formatDateTime(q.finishedAt)}
                  </p>
                </div>
                <div className="w-36 shrink-0">
                  <div className="flex items-baseline justify-between text-[12.5px]">
                    <span className="tabular-nums text-fg">
                      {q.score}/{q.maxScore}
                    </span>
                    <span className="tabular-nums text-fg-muted">{percent(q.score, q.maxScore)}%</span>
                  </div>
                  <ProgressBar className="mt-1" value={percent(q.score, q.maxScore)} label={`${q.label} score`} tone="confident" />
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <ConfirmDialog
        open={confirmReset}
        title="Reset all learning progress?"
        description="This removes ratings, completion, bookmarks, notes, practice history, and recent activity from this browser. Reading preferences are kept. Export your progress first if you may want it back."
        confirmLabel="Reset progress"
        onConfirm={() => {
          progressActions.resetAll();
          toast.show('Progress reset');
        }}
        onClose={() => setConfirmReset(false)}
      />
    </div>
  );
}
