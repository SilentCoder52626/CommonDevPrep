import { memo } from 'react';
import { Link } from 'react-router-dom';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { getQuestionProgress } from '@/services/progress/progressStore';
import { statusMeta } from '@/components/common/Status';
import { stripInlineMarkdown } from '@/utils/text';
import { cn } from '@/utils/cn';
import type { Question } from '@/types/content';

const shortLabel = (q: Question): string =>
  q.kind === 'question' ? String(q.number) : q.kind === 'challenge' ? `C${q.number}` : q.kind === 'exercise' ? `E${q.number}` : 'P';

/** Compact grid of question numbers. Status is conveyed by icon + label, not colour alone. */
export const QuestionNavigator = memo(function QuestionNavigator({
  questionIds,
  currentId,
  title = 'Questions',
}: {
  questionIds: string[];
  currentId?: string;
  title?: string;
}) {
  const index = useContent();
  const progress = useProgressState();

  return (
    <nav aria-label={title}>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5">
        {questionIds.map((id) => {
          const q = index.byId.get(id);
          if (!q) return null;
          const p = getQuestionProgress(progress, id);
          const meta = statusMeta[p.status];
          const Icon = meta.icon;
          const current = id === currentId;
          return (
            <li key={id}>
              <Link
                to={`/read/${id}`}
                aria-current={current ? 'page' : undefined}
                aria-label={`${q.label}: ${stripInlineMarkdown(q.title)}. ${meta.label}${p.bookmarked ? ', bookmarked' : ''}`}
                title={`${q.label} — ${meta.label}${p.bookmarked ? ' · bookmarked' : ''}`}
                className={cn(
                  'relative flex h-11 flex-col items-center justify-center rounded-lg border text-[12px] font-medium tabular-nums transition-colors',
                  current ? 'border-accent bg-accent text-accent-fg' : cn('border-line hover:border-line-strong', meta.tint, p.status === 'new' ? 'text-fg-muted' : meta.text),
                )}
              >
                <span>{shortLabel(q)}</span>
                {p.status !== 'new' && <Icon aria-hidden className="size-3" />}
                {p.bookmarked && (
                  <span aria-hidden className={cn('absolute right-1 top-1 size-1.5 rounded-full', current ? 'bg-accent-fg' : 'bg-accent')} />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
});

export function NavigatorLegend() {
  return (
    <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px] text-fg-muted">
      {(['new', 'confident', 'revision', 'difficult'] as const).map((s) => {
        const Icon = statusMeta[s].icon;
        return (
          <li key={s} className="inline-flex items-center gap-1.5">
            <Icon aria-hidden className={cn('size-3', statusMeta[s].text)} />
            {statusMeta[s].label}
          </li>
        );
      })}
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden className="ml-0.5 mr-0.5 size-1.5 rounded-full bg-accent" />
        Bookmarked
      </li>
    </ul>
  );
}
