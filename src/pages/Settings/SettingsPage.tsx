import { useState, type ReactNode } from 'react';
import { FileText, RotateCcw, Trash, TriangleExclamationPoint } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useSettings } from '@/hooks/useStores';
import { progressActions } from '@/services/progress/progressStore';
import { resetSettings, updateSettings } from '@/services/settings/settingsStore';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/Feedback';
import { useToast } from '@/components/common/Toast';
import { ReadingPreferencesForm } from '@/components/reading/ReadingPreferences';
import { ProgressTransfer } from '@/components/progress/ProgressTransfer';
import { formatDateTime } from '@/utils/date';

function Panel({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  const id = title.toLowerCase().replace(/\W+/g, '-');
  return (
    <section aria-labelledby={id} className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <h2 id={id} className="text-[16px] font-semibold title-snug">
        {title}
      </h2>
      {description && <p className="mt-1 text-[13.5px] text-fg-muted">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export default function SettingsPage() {
  const index = useContent();
  const settings = useSettings();
  const toast = useToast();
  const [confirm, setConfirm] = useState<'progress' | 'settings' | null>(null);

  const doc = index.document;

  return (
    <div className="max-w-3xl">
      <PageHeader title="Settings" description="Reading preferences, practice defaults, and your locally stored data." crumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Settings' }]} />

      <div className="space-y-6">
        <Panel title="Reading" description="Applies to Reading mode, Practice answers, and code examples.">
          <ReadingPreferencesForm />
        </Panel>

        <Panel title="Practice defaults">
          <div className="grid gap-4">
            <label className="flex items-center justify-between gap-4 text-[14px]">
              <span>Default number of questions per session</span>
              <select
                value={settings.defaultSessionSize}
                onChange={(e) => updateSettings({ defaultSessionSize: Number(e.target.value) })}
                className="h-9 rounded-lg border border-line-strong bg-surface px-3 text-[13.5px]"
              >
                {[5, 10, 15, 20, 30, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center justify-between gap-4 text-[14px]">
              <span>
                Start sessions in interview mode
                <span className="block text-[12.5px] text-fg-muted">Hide Part, topic, and question number until you choose to show them.</span>
              </span>
              <input
                type="checkbox"
                checked={settings.hideContextInPractice}
                onChange={(e) => updateSettings({ hideContextInPractice: e.target.checked })}
                className="size-4 accent-[var(--accent)]"
              />
            </label>
          </div>
        </Panel>

        <Panel title="Your data" description="Progress, ratings, bookmarks, and notes are stored only in this browser. Export a backup file, or import one to restore progress or bring it over from another browser. You can preview a file before anything changes.">
          <ProgressTransfer />
          <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-5">
            <Button variant="ghost" icon={RotateCcw} onClick={() => setConfirm('settings')}>
              Reset preferences
            </Button>
            <Button variant="ghost" icon={Trash} onClick={() => setConfirm('progress')} className="text-difficult hover:text-difficult">
              Reset learning progress
            </Button>
          </div>
        </Panel>

        <Panel title="Content source" description="Questions and answers are generated from these Markdown files by scripts/build-content.mjs. The files themselves are never modified.">
          <p className="text-[13.5px] text-fg-muted">
            {index.parts.length} Parts, {index.questions.length} questions. Index generated {formatDateTime(doc.generatedAt)}.
          </p>
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line text-[13px]">
            {doc.sourceFiles.map((f) => (
              <li key={f.file} className="flex items-center gap-3 px-3 py-2">
                <FileText aria-hidden className="size-3.5 shrink-0 text-fg-subtle" />
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{f.file}</span>
                <span className="shrink-0 tabular-nums text-fg-subtle">{(f.bytes / 1024).toFixed(0)} KB</span>
              </li>
            ))}
          </ul>
          {doc.warnings.length > 0 && (
            <div className="mt-4 rounded-xl border border-revision/40 bg-revision-tint p-4 text-[13px]">
              <p className="inline-flex items-center gap-2 font-semibold text-revision">
                <TriangleExclamationPoint aria-hidden className="size-4" /> Source formatting notes ({doc.warnings.length})
              </p>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-fg [overflow-wrap:anywhere]">
                {doc.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>

      <ConfirmDialog
        open={confirm === 'progress'}
        title="Reset all learning progress?"
        description="Ratings, completion, bookmarks, notes, practice history, and recent activity will be permanently removed from this browser."
        confirmLabel="Reset progress"
        onConfirm={() => {
          progressActions.resetAll();
          toast.show('Progress reset');
        }}
        onClose={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'settings'}
        title="Reset reading and practice preferences?"
        description="Text size, line width, themes, and practice defaults return to their original values. Your progress is not affected."
        confirmLabel="Reset preferences"
        tone="primary"
        onConfirm={() => {
          resetSettings();
          toast.show('Preferences reset');
        }}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
