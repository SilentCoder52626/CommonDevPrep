import { cn } from '@/utils/cn';
import { statusMeta } from './Status';
import type { StatusCounts } from '@/services/progress/statistics';

export function ProgressBar({ value, label, className, tone = 'accent' }: { value: number; label: string; className?: string; tone?: 'accent' | 'confident' }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-line', className)}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-500 ease-out', tone === 'accent' ? 'bg-accent' : 'bg-confident')}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

const order = ['confident', 'revision', 'difficult', 'new'] as const;

/** One bar showing the share of each status — with a text legend so colour is never the only cue. */
export function StatusDistribution({ counts, className, showLegend = true }: { counts: StatusCounts; className?: string; showLegend?: boolean }) {
  const total = counts.total || 1;
  return (
    <div className={className}>
      <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-line" aria-hidden>
        {order.map((s) =>
          counts[s] > 0 ? <div key={s} className={cn('h-full first:rounded-l-full last:rounded-r-full', statusMeta[s].bar)} style={{ width: `${(counts[s] / total) * 100}%` }} /> : null,
        )}
      </div>
      {showLegend && (
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-fg-muted">
          {order.map((s) => {
            const Icon = statusMeta[s].icon;
            return (
              <li key={s} className="inline-flex items-center gap-1.5">
                <Icon aria-hidden className={cn('size-3.5', statusMeta[s].text)} />
                <span className="tabular-nums font-medium text-fg">{counts[s]}</span>
                {statusMeta[s].label.toLowerCase()}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
