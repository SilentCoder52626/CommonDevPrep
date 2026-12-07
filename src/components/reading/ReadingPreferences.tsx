import { useEffect, useId, useRef, useState } from 'react';
import { Type } from 'lucide-react';
import { IconButton } from '@/components/common/Button';
import { Segmented } from '@/components/common/Segmented';
import { useSettings } from '@/hooks/useStores';
import { updateSettings } from '@/services/settings/settingsStore';
import type { CodeTheme, FontSize, ReadingWidth, ThemePreference } from '@/types/progress';

export function ReadingPreferencesForm() {
  const s = useSettings();
  return (
    <div className="grid gap-4">
      <PrefRow label="Text size">
        <Segmented<FontSize>
          label="Text size"
          value={s.fontSize}
          onChange={(fontSize) => updateSettings({ fontSize })}
          options={[
            { value: 'sm', label: 'S' },
            { value: 'md', label: 'M' },
            { value: 'lg', label: 'L' },
            { value: 'xl', label: 'XL' },
          ]}
        />
      </PrefRow>
      <PrefRow label="Line width">
        <Segmented<ReadingWidth>
          label="Line width"
          value={s.readingWidth}
          onChange={(readingWidth) => updateSettings({ readingWidth })}
          options={[
            { value: 'narrow', label: 'Narrow' },
            { value: 'comfortable', label: 'Comfortable' },
            { value: 'wide', label: 'Wide' },
          ]}
        />
      </PrefRow>
      <PrefRow label="Reading theme">
        <Segmented<ThemePreference>
          label="Reading theme"
          value={s.theme}
          onChange={(theme) => updateSettings({ theme })}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'System' },
          ]}
        />
      </PrefRow>
      <PrefRow label="Code theme">
        <Segmented<CodeTheme>
          label="Code theme"
          value={s.codeTheme}
          onChange={(codeTheme) => updateSettings({ codeTheme })}
          options={[
            { value: 'midnight', label: 'Midnight' },
            { value: 'daylight', label: 'Daylight' },
          ]}
        />
      </PrefRow>
      <label className="flex items-center justify-between gap-4 text-[14px]">
        <span>Collapse long code examples</span>
        <input
          type="checkbox"
          checked={s.collapseLongCode}
          onChange={(e) => updateSettings({ collapseLongCode: e.target.checked })}
          className="size-4 accent-[var(--accent)]"
        />
      </label>
    </div>
  );
}

function PrefRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-fg-muted">{label}</span>
      {children}
    </div>
  );
}

/** "Aa" button with a popover of reading preferences. */
export function ReadingPreferencesButton() {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className="relative">
      <IconButton
        ref={buttonRef}
        icon={Type}
        label="Reading preferences"
        aria-expanded={open}
        aria-controls={panelId}
        pressed={open}
        onClick={() => setOpen((o) => !o)}
      />
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Reading preferences"
          className="fade-enter absolute right-0 top-12 z-30 w-[min(92vw,22rem)] rounded-2xl border border-line bg-surface p-5 shadow-lift"
        >
          <ReadingPreferencesForm />
        </div>
      )}
    </div>
  );
}
