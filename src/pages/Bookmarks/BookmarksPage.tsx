import { useMemo, useState } from 'react';
import { Bookmark, BookmarkX, Play, StickyNote } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { usePracticeLauncher } from '@/hooks/usePracticeLauncher';
import { getQuestionProgress, progressActions } from '@/services/progress/progressStore';
import { PageHeader } from '@/components/common/PageHeader';
import { Button, ButtonLink } from '@/components/common/Button';
import { EmptyState } from '@/components/common/Feedback';
import { Segmented } from '@/components/common/Segmented';
import { useToast } from '@/components/common/Toast';
import { Link } from 'react-router-dom';
import { InlineTitle, QuestionRow } from '@/components/questions/QuestionRow';
import { NotesEditor } from '@/components/questions/NotesEditor';

type Tab = 'bookmarks' | 'notes';

export default function BookmarksPage() {
  const index = useContent();
  const progress = useProgressState();
  const launch = usePracticeLauncher();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('bookmarks');

  const bookmarked = useMemo(() => index.questions.filter((q) => getQuestionProgress(progress, q.id).bookmarked), [index, progress]);
  const withNotes = useMemo(() => index.questions.filter((q) => getQuestionProgress(progress, q.id).note.trim()), [index, progress]);

  return (
    <div>
      <PageHeader
        title="Bookmarks and notes"
        description="Questions you saved for later, and the private notes you have written. Everything stays in this browser."
        crumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Bookmarks' }]}
        actions={
          bookmarked.length > 0 && (
            <Button variant="primary" icon={Play} onClick={() => launch({ source: 'bookmarked' })}>
              Practise bookmarks
            </Button>
          )
        }
      />

      <Segmented<Tab>
        label="Show"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'bookmarks', label: `Bookmarked (${bookmarked.length})` },
          { value: 'notes', label: `With notes (${withNotes.length})` },
        ]}
      />

      <div className="mt-6">
        {tab === 'bookmarks' ? (
          bookmarked.length === 0 ? (
            <EmptyState icon={Bookmark} title="No bookmarks yet" action={<ButtonLink to="/parts">Browse topics</ButtonLink>}>
              Bookmark a question while reading (press B) to collect the ones you want to revisit before an interview.
            </EmptyState>
          ) : (
            <ul className="rounded-2xl border border-line bg-surface p-2 shadow-card sm:p-3">
              {bookmarked.map((q) => (
                <QuestionRow
                  key={q.id}
                  question={q}
                  showPart
                  trailing={
                    <button
                      type="button"
                      onClick={() => {
                        progressActions.toggleBookmark(q.id);
                        toast.show('Bookmark removed', 'info');
                      }}
                      aria-label={`Remove bookmark from ${q.label}`}
                      title="Remove bookmark"
                      className="mr-1 grid size-9 shrink-0 place-items-center rounded-lg text-fg-subtle hover:bg-surface-2 hover:text-difficult"
                    >
                      <BookmarkX aria-hidden className="size-4" />
                    </button>
                  }
                />
              ))}
            </ul>
          )
        ) : withNotes.length === 0 ? (
          <EmptyState icon={StickyNote} title="No notes yet">
            Add a note on any question (press N while reading) to keep your own summary or a project example you can use in the interview.
          </EmptyState>
        ) : (
          <ul className="space-y-4">
            {withNotes.map((q) => (
              <li key={q.id} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
                <Link to={`/read/${q.id}`} className="block hover:text-accent">
                  <span className="text-[12.5px] text-fg-muted">
                    Part {q.partNumber}, {q.label}
                  </span>
                  <span className="mt-0.5 block text-[15px] font-medium leading-snug">
                    <InlineTitle text={q.title} />
                  </span>
                </Link>
                <div className="mt-4 border-t border-line pt-4">
                  <NotesEditor questionId={q.id} compact />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
