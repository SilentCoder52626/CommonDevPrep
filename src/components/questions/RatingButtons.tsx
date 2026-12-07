import { CircleCheck, RotateCcw, TriangleExclamationPoint, type LucideIcon } from 'lucide-react';
import type { Rating } from '@/types/progress';
import { cn } from '@/utils/cn';

export const ratingOptions: Array<{ value: Rating; label: string; hint: string; icon: LucideIcon; key: string; className: string; activeClass: string }> = [
  {
    value: 'confident',
    label: 'Got it',
    hint: 'I can explain this confidently',
    icon: CircleCheck,
    key: '1',
    className: 'hover:border-confident hover:bg-confident-tint',
    activeClass: 'border-confident bg-confident-tint text-confident',
  },
  {
    value: 'revision',
    label: 'Needs revision',
    hint: 'I understand it but need more practice',
    icon: RotateCcw,
    key: '2',
    className: 'hover:border-revision hover:bg-revision-tint',
    activeClass: 'border-revision bg-revision-tint text-revision',
  },
  {
    value: 'difficult',
    label: 'Difficult',
    hint: 'I cannot explain it properly yet',
    icon: TriangleExclamationPoint,
    key: '3',
    className: 'hover:border-difficult hover:bg-difficult-tint',
    activeClass: 'border-difficult bg-difficult-tint text-difficult',
  },
];

/** Self-assessment buttons. `current` highlights the existing rating (aria-pressed). */
export function RatingButtons({ current, onRate, showKeys = false }: { current?: Rating; onRate: (r: Rating) => void; showKeys?: boolean }) {
  return (
    <div role="group" aria-label="Rate how well you can explain this" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {ratingOptions.map((o) => {
        const Icon = o.icon;
        const active = current === o.value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onRate(o.value)}
            className={cn(
              'flex items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors duration-150',
              active ? o.activeClass : cn('border-line-strong bg-surface text-fg', o.className),
            )}
          >
            <Icon aria-hidden className="mt-0.5 size-[18px] shrink-0" />
            <span className="flex-1">
              <span className="flex items-center justify-between gap-2 text-[14.5px] font-semibold">
                {o.label}
                {showKeys && (
                  <kbd className="hidden rounded border border-current/30 px-1.5 text-[11px] font-medium opacity-60 sm:inline">{o.key}</kbd>
                )}
              </span>
              <span className="mt-0.5 block text-[12.5px] leading-snug opacity-80">{o.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
