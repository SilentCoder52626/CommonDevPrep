import { memo, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, StickyNote } from 'lucide-react';
import type { Question } from '@/types/content';
import { useQuestionProgress } from '@/hooks/useStores';
import { StatusIcon, statusMeta } from '@/components/common/Status';
import { shortLabel, stripInlineMarkdown } from '@/utils/text';

/** Renders `inline code` in question titles without parsing full Markdown. */
export function InlineTitle({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('`') && p.endsWith('`') ? (
          <code key={i} className="rounded bg-surface-2 px-1 py-px font-mono text-[0.88em]">
            {p.slice(1, -1)}
          </code>
        ) : (
          <span key={i}>{p.replace(/\*\*([^*]+)\*\*/g, '$1')}</span>
        ),
      )}
    </>
  );
}

export const QuestionRow = memo(function QuestionRow({
  question,
  showPart = false,
  extra,
  trailing,
}: {
  question: Question;
  showPart?: boolean;
  extra?: ReactNode;
  /** Optional control rendered beside the link (e.g. remove bookmark). */
  trailing?: ReactNode;
}) {
  const progress = useQuestionProgress(question.id);
  return (
    <li className="group flex items-center gap-1">
      <Link
        to={`/read/${question.id}`}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 sm:px-4"
        aria-label={`${question.label}: ${stripInlineMarkdown(question.title)} — ${statusMeta[progress.status].label}${progress.bookmarked ? ', bookmarked' : ''}`}
      >
        <StatusIcon status={progress.status} className="mt-[3px]" />
        <span className="hidden w-[4.75rem] shrink-0 pt-px font-mono text-[12.5px] tabular-nums text-fg-subtle sm:block">
          {shortLabel(question)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="mr-2 font-mono text-[12px] text-fg-subtle sm:hidden">{shortLabel(question)}</span>
          <span className="text-[14.5px] leading-snug text-fg group-hover:text-accent">
            <InlineTitle text={question.title} />
          </span>
          {showPart && (
            <span className="mt-1 block truncate text-[12.5px] text-fg-subtle">
              Part {question.partNumber}, {question.topic}
            </span>
          )}
          {extra}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 pt-0.5">
          {progress.note.trim() && <StickyNote aria-hidden className="size-3.5 text-fg-subtle" />}
          {progress.bookmarked && <Bookmark aria-hidden className="size-3.5 fill-current text-accent" />}
        </span>
      </Link>
      {trailing}
    </li>
  );
});
