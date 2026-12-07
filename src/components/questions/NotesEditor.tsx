import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from 'react';
import { PencilLine, StickyNote, Trash } from 'lucide-react';
import { useQuestionProgress } from '@/hooks/useStores';
import { progressActions } from '@/services/progress/progressStore';
import { Button } from '@/components/common/Button';
import { useToast } from '@/components/common/Toast';
import { relativeTime } from '@/utils/date';

export interface NotesEditorHandle {
  edit: () => void;
}

/** Private, locally stored note for one question. */
export const NotesEditor = forwardRef<NotesEditorHandle, { questionId: string; compact?: boolean }>(function NotesEditor(
  { questionId, compact = false },
  ref,
) {
  const progress = useQuestionProgress(questionId);
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(progress.note);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const containerRef = useRef<HTMLElement>(null);
  const fieldId = useId();

  useEffect(() => {
    if (!editing) setDraft(progress.note);
  }, [progress.note, editing, questionId]);

  useEffect(() => {
    setEditing(false);
  }, [questionId]);

  const startEditing = () => {
    setDraft(progress.note);
    setEditing(true);
    requestAnimationFrame(() => {
      containerRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      textareaRef.current?.focus();
    });
  };

  useImperativeHandle(ref, () => ({ edit: startEditing }));

  const save = () => {
    progressActions.setNote(questionId, draft);
    setEditing(false);
    toast.show(draft.trim() ? 'Note saved' : 'Note cleared');
  };

  const hasNote = progress.note.trim().length > 0;

  return (
    <section ref={containerRef} aria-labelledby={`${fieldId}-title`} className={compact ? '' : 'rounded-2xl border border-line bg-surface p-5 shadow-card'}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={`${fieldId}-title`} className="inline-flex items-center gap-2 text-[15px] font-semibold">
          <StickyNote aria-hidden className="size-4 text-fg-subtle" />
          Personal note
        </h2>
        {!editing && (
          <Button size="sm" variant="ghost" icon={PencilLine} onClick={startEditing}>
            {hasNote ? 'Edit note' : 'Add note'}
          </Button>
        )}
      </div>

      {editing ? (
        <div className="mt-3">
          <label htmlFor={fieldId} className="sr-only">
            Personal note
          </label>
          <textarea
            id={fieldId}
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                save();
              }
              if (e.key === 'Escape') {
                e.stopPropagation();
                setEditing(false);
              }
            }}
            rows={5}
            maxLength={8000}
            placeholder="Your own summary, an example from your projects, or what to revise…"
            className="w-full resize-y rounded-xl border border-line-strong bg-surface-2 px-3.5 py-3 text-[14.5px] leading-relaxed text-fg placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12px] text-fg-subtle">Stored only in this browser. ⌘/Ctrl + Enter saves.</p>
            <div className="flex gap-2">
              {hasNote && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Trash}
                  onClick={() => {
                    progressActions.setNote(questionId, '');
                    setEditing(false);
                    toast.show('Note deleted');
                  }}
                >
                  Delete
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={save}>
                Save note
              </Button>
            </div>
          </div>
        </div>
      ) : hasNote ? (
        <div className="mt-3">
          <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-fg">{progress.note}</p>
          {progress.noteUpdatedAt && <p className="mt-2 text-[12px] text-fg-subtle">Updated {relativeTime(progress.noteUpdatedAt)}</p>}
        </div>
      ) : (
        <p className="mt-2 text-[14px] text-fg-muted">No note yet. Write down how you would answer this in your own words.</p>
      )}
    </section>
  );
});
