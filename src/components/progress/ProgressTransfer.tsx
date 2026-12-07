import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Download, FileJson, TriangleExclamationPoint, Upload, X } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState, useSettings } from '@/hooks/useStores';
import { progressActions } from '@/services/progress/progressStore';
import { importSettings } from '@/services/settings/settingsStore';
import {
  createExportFile,
  exportFileName,
  mergeProgress,
  parseImportFile,
  summarize,
  type ParsedImport,
  type ProgressSummary,
} from '@/services/progress/progressTransfer';
import { Button } from '@/components/common/Button';
import { useToast } from '@/components/common/Toast';
import { formatDateTime } from '@/utils/date';
import { cn } from '@/utils/cn';

type Mode = 'merge' | 'replace';

const ROWS: Array<{ key: keyof ProgressSummary; label: string }> = [
  { key: 'completed', label: 'Completed' },
  { key: 'revision', label: 'Needs revision' },
  { key: 'difficult', label: 'Difficult' },
  { key: 'bookmarks', label: 'Bookmarks' },
  { key: 'notes', label: 'Notes' },
  { key: 'sessions', label: 'Practice sessions' },
  { key: 'quizzes', label: 'Quizzes' },
];

/** Export / import buttons with a validated preview before anything is changed. */
export function ProgressTransfer({ size = 'md', className }: { size?: 'sm' | 'md'; className?: string }) {
  const index = useContent();
  const progress = useProgressState();
  const settings = useSettings();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ fileName: string; data: ParsedImport } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const knownIds = useMemo(() => new Set(index.questions.map((q) => q.id)), [index]);

  const exportProgress = () => {
    const file = createExportFile(progress, settings);
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName();
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.show(`Exported ${file.summary.records} question records`);
  };

  const readFile = async (file: File) => {
    setError(null);
    setReading(true);
    try {
      const result = parseImportFile(await file.text(), knownIds);
      if (result.ok) setPending({ fileName: file.name, data: result.value });
      else setError(result.error);
    } catch {
      setError('The file could not be read. Try choosing it again.');
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-2">
        <Button size={size} icon={Download} onClick={exportProgress}>
          Export progress
        </Button>
        <Button size={size} icon={Upload} onClick={() => inputRef.current?.click()} disabled={reading} aria-describedby={error ? 'import-error' : undefined}>
          {reading ? 'Reading file…' : 'Import progress'}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void readFile(file);
          }}
        />
      </div>

      {error && (
        <p id="import-error" role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-difficult/30 bg-difficult-tint px-3.5 py-2.5 text-[13.5px] text-fg">
          <TriangleExclamationPoint aria-hidden className="mt-0.5 size-4 shrink-0 text-difficult" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="text-fg-muted hover:text-fg">
            <X aria-hidden className="size-4" />
          </button>
        </p>
      )}

      {pending && (
        <ImportDialog
          fileName={pending.fileName}
          data={pending.data}
          current={summarize(progress)}
          onCancel={() => setPending(null)}
          onConfirm={(mode, includeSettings) => {
            const next = mode === 'merge' ? mergeProgress(progress, pending.data.progress) : { ...pending.data.progress, activeSession: undefined, activeQuiz: undefined };
            progressActions.replaceState(next);
            if (includeSettings && pending.data.settings) importSettings(pending.data.settings);
            const after = summarize(next);
            toast.show(
              `${mode === 'merge' ? 'Progress merged' : 'Progress replaced'}: ${after.completed} completed, ${after.bookmarks} bookmarks, ${after.notes} notes`,
            );
            setPending(null);
          }}
        />
      )}
    </div>
  );
}

function ImportDialog({
  fileName,
  data,
  current,
  onCancel,
  onConfirm,
}: {
  fileName: string;
  data: ParsedImport;
  current: ProgressSummary;
  onCancel: () => void;
  onConfirm: (mode: Mode, includeSettings: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [mode, setMode] = useState<Mode>('merge');
  const [includeSettings, setIncludeSettings] = useState(false);
  const hasSettings = data.settings !== undefined && data.settings !== null;
  const currentIsEmpty = current.records === 0 && current.sessions === 0;

  useEffect(() => {
    ref.current?.showModal();
    // showModal() focuses the first focusable element (the scroll area in Chrome); start on the safe action instead.
    cancelRef.current?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onCancel}
      onClick={(e) => e.target === ref.current && onCancel()}
      aria-labelledby={titleId}
      className="m-auto w-[min(94vw,36rem)] rounded-2xl border border-line bg-surface p-0 text-fg shadow-lift"
    >
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm(mode, includeSettings);
        }}
      >
        <div className="border-b border-line px-6 py-5">
          <h2 id={titleId} className="text-[18px] font-semibold title-snug">
            Import progress
          </h2>
          <p className="mt-1.5 flex min-w-0 items-center gap-2 text-[13px] text-fg-muted">
            <FileJson aria-hidden className="size-4 shrink-0" />
            <span className="truncate font-mono text-[12px]">{fileName}</span>
            {data.exportedAt && <span className="shrink-0">exported {formatDateTime(data.exportedAt)}</span>}
          </p>
        </div>

        <div className="max-h-[65dvh] overflow-y-auto px-6 py-5">
          <table className="w-full text-[13.5px]">
            <caption className="sr-only">Progress in the file compared with this browser</caption>
            <thead>
              <tr className="text-left text-[12.5px] text-fg-muted">
                <th scope="col" className="pb-2 font-medium" />
                <th scope="col" className="pb-2 text-right font-medium">In the file</th>
                <th scope="col" className="pb-2 text-right font-medium">In this browser</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ROWS.map((r) => (
                <tr key={r.key}>
                  <th scope="row" className="py-2 text-left font-normal">{r.label}</th>
                  <td className="py-2 text-right font-medium tabular-nums">{data.summary[r.key]}</td>
                  <td className="py-2 text-right tabular-nums text-fg-muted">{current[r.key]}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {(data.unknownQuestionIds > 0 || data.skippedEntries > 0) && (
            <ul className="mt-4 space-y-1 rounded-xl bg-revision-tint px-4 py-3 text-[13px]">
              {data.unknownQuestionIds > 0 && (
                <li>
                  {data.unknownQuestionIds} record{data.unknownQuestionIds === 1 ? '' : 's'} refer to questions that are not in the current Markdown content.
                  They are kept, but not shown.
                </li>
              )}
              {data.skippedEntries > 0 && (
                <li>
                  {data.skippedEntries} malformed entr{data.skippedEntries === 1 ? 'y was' : 'ies were'} skipped.
                </li>
              )}
            </ul>
          )}

          <fieldset className="mt-5">
            <legend className="mb-2 text-[13px] font-medium text-fg-muted">How to import</legend>
            <div className="grid gap-2">
              {(
                [
                  {
                    value: 'merge',
                    title: 'Merge with this browser',
                    body: 'Keeps everything here and adds the file’s progress. Where both have the same question, the more recently updated one wins.',
                  },
                  {
                    value: 'replace',
                    title: 'Replace this browser’s progress',
                    body: currentIsEmpty
                      ? 'Uses the file exactly as it is.'
                      : 'Discards the current progress, bookmarks, and notes here, and uses the file exactly as it is.',
                  },
                ] as const
              ).map((o) => (
                <label
                  key={o.value}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors',
                    mode === o.value ? (o.value === 'replace' ? 'border-difficult bg-difficult-tint' : 'border-accent bg-accent-tint') : 'border-line hover:border-line-strong',
                  )}
                >
                  <input
                    type="radio"
                    name="import-mode"
                    value={o.value}
                    checked={mode === o.value}
                    onChange={() => setMode(o.value)}
                    className="mt-1 size-4 accent-[var(--accent)]"
                  />
                  <span>
                    <span className="block text-[14.5px] font-medium">{o.title}</span>
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-fg-muted">{o.body}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {hasSettings && (
            <label className="mt-4 flex items-start gap-3 text-[14px]">
              <input
                type="checkbox"
                checked={includeSettings}
                onChange={(e) => setIncludeSettings(e.target.checked)}
                className="mt-0.5 size-4 accent-[var(--accent)]"
              />
              <span>
                Also import reading and practice preferences
                <span className="block text-[12.5px] text-fg-muted">Text size, themes, and default session size from the file.</span>
              </span>
            </label>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-line px-6 py-4 sm:flex-row sm:justify-end">
          <Button ref={cancelRef} variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant={mode === 'replace' && !currentIsEmpty ? 'danger' : 'primary'}>
            {mode === 'merge' ? 'Merge progress' : 'Replace progress'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
