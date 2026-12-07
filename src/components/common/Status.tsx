import { Circle, CircleCheck, RotateCcw, TriangleExclamationPoint, type LucideIcon } from 'lucide-react';
import type { QuestionStatus } from '@/types/progress';
import { cn } from '@/utils/cn';

export const statusMeta: Record<QuestionStatus, { label: string; short: string; icon: LucideIcon; text: string; tint: string; bar: string }> = {
  new: { label: 'Not attempted', short: 'New', icon: Circle, text: 'text-fg-subtle', tint: 'bg-surface-2', bar: 'bg-line-strong' },
  confident: { label: 'Completed confidently', short: 'Got it', icon: CircleCheck, text: 'text-confident', tint: 'bg-confident-tint', bar: 'bg-confident' },
  revision: { label: 'Needs revision', short: 'Revision', icon: RotateCcw, text: 'text-revision', tint: 'bg-revision-tint', bar: 'bg-revision' },
  difficult: { label: 'Difficult', short: 'Difficult', icon: TriangleExclamationPoint, text: 'text-difficult', tint: 'bg-difficult-tint', bar: 'bg-difficult' },
};

export function StatusBadge({ status, compact = false, className }: { status: QuestionStatus; compact?: boolean; className?: string }) {
  const meta = statusMeta[status];
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[12px] font-medium',
        meta.tint,
        meta.text,
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {compact ? meta.short : meta.label}
    </span>
  );
}

export function StatusIcon({ status, className }: { status: QuestionStatus; className?: string }) {
  const meta = statusMeta[status];
  const Icon = meta.icon;
  return <Icon aria-label={meta.label} role="img" className={cn('size-4 shrink-0', meta.text, className)} />;
}
