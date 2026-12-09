import { useId } from 'react';
import { cn } from '@/utils/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/** Radio-group segmented control (keyboard: arrows move within the group). */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: {
  label: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  const name = useId();
  return (
    <fieldset className={className}>
      <legend className="sr-only">{label}</legend>
      <div className="inline-flex w-full rounded-[11px] border border-line bg-surface-2 p-[3px] sm:w-auto">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              'relative grid flex-1 cursor-pointer place-items-center rounded-lg px-3 py-1.5 text-center text-[13px] font-medium transition-colors sm:flex-none',
              value === o.value ? 'bg-surface text-fg shadow-card' : 'text-fg-muted hover:text-fg',
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="peer sr-only"
            />
            <span className="peer-focus-visible:underline peer-focus-visible:underline-offset-4">{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
