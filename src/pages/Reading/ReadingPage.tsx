import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bookmark, BookmarkCheck, CircleCheck, Play, StickyNote, TriangleExclamationPoint } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState, useQuestionProgress } from '@/hooks/useStores';
import { useHotkeys } from '@/hooks/useHotkeys';
import { useDocumentTitle, useScrollProgress } from '@/hooks/useMisc';
import { usePracticeLauncher } from '@/hooks/usePracticeLauncher';
import { neighbours } from '@/services/content/contentService';
import { progressActions } from '@/services/progress/progressStore';
import { Breadcrumbs } from '@/components/common/PageHeader';
import { Button, IconButton } from '@/components/common/Button';
import { StatusBadge } from '@/components/common/Status';
import { useToast } from '@/components/common/Toast';
import { MarkdownView } from '@/components/markdown/MarkdownView';
import { NotesEditor, type NotesEditorHandle } from '@/components/questions/NotesEditor';
import { NavigatorLegend, QuestionNavigator } from '@/components/questions/QuestionNavigator';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { RatingButtons } from '@/components/questions/RatingButtons';
import { ReadingPreferencesButton } from '@/components/reading/ReadingPreferences';
import { TableOfContents } from '@/components/reading/TableOfContents';
import NotFoundPage from '@/pages/NotFoundPage';
import { stripInlineMarkdown } from '@/utils/text';
import { cn } from '@/utils/cn';

export default function ReadingPage() {
  const { questionId = '' } = useParams();
  const index = useContent();
  const question = index.byId.get(questionId);
  if (!question) return <NotFoundPage message="This question was not found in the current Markdown sources." />;
  return <ReadingView key={question.id} questionId={question.id} />;
}

function ReadingView({ questionId }: { questionId: string }) {
  const index = useContent();
  const navigate = useNavigate();
  const toast = useToast();
  const launch = usePracticeLauncher();
  const question = index.byId.get(questionId)!;
  const part = index.partById.get(question.partId)!;
  const progress = useQuestionProgress(questionId);
  const quizStat = useProgressState().quizStats[questionId];
  const { previous, next } = useMemo(() => neighbours(index, questionId), [index, questionId]);
  const prevQ = previous ? index.byId.get(previous) : undefined;
  const nextQ = next ? index.byId.get(next) : undefined;

  const [article, setArticle] = useState<HTMLElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const notesRef = useRef<NotesEditorHandle>(null);
  const scroll = useScrollProgress(article);

  useDocumentTitle(`${question.label} ${stripInlineMarkdown(question.title)}`);

  // Record the visit once per question (guards StrictMode's double effect in development).
  const recorded = useRef<string | null>(null);
  useEffect(() => {
    if (recorded.current === questionId) return;
    recorded.current = questionId;
    progressActions.recordView(questionId, question.partId);
  }, [questionId, question.partId]);

  const toggleCompleted = () => {
    const done = progress.status === 'confident';
    progressActions.setStatus(questionId, done ? 'new' : 'confident');
    toast.show(done ? 'Marked as not completed' : 'Marked as completed');
  };
  const toggleDifficult = () => {
    const difficult = progress.status === 'difficult';
    progressActions.setStatus(questionId, difficult ? 'new' : 'difficult');
    toast.show(difficult ? 'Removed difficult mark' : 'Marked as difficult', 'info');
  };
  const toggleBookmark = () => {
    const added = progressActions.toggleBookmark(questionId);
    toast.show(added ? 'Bookmarked' : 'Bookmark removed', 'info');
  };

  useHotkeys({
    ArrowLeft: () => previous && navigate(`/read/${previous}`),
    ArrowRight: () => next && navigate(`/read/${next}`),
    b: toggleBookmark,
    c: toggleCompleted,
    d: toggleDifficult,
    n: () => notesRef.current?.edit(),
  });

  const completed = progress.status === 'confident';
  const difficult = progress.status === 'difficult';

  return (
    <div className="grid grid-cols-1 gap-10 xl:grid-cols-[minmax(0,1fr)_17rem]">
      {/* Reading progress */}
      <div
        className="fixed left-0 right-0 top-14 z-20 h-0.5 bg-transparent lg:left-[264px]"
        role="progressbar"
        aria-label="Reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(scroll * 100)}
      >
        <div className="h-full bg-accent transition-[width] duration-150" style={{ width: `${scroll * 100}%` }} />
      </div>

      <article
        ref={(el) => {
          articleRef.current = el;
          setArticle(el);
        }}
        className="min-w-0"
        aria-labelledby="question-title"
      >
        <Breadcrumbs
          items={[
            { label: 'All topics', to: '/parts' },
            { label: `Part ${part.number}: ${part.title}`, to: `/parts/${part.id}` },
            { label: question.label },
          ]}
        />

        <div className="mt-5 flex flex-wrap items-center gap-2 text-[13px] text-fg-muted">
          <span className="rounded-md bg-accent-tint px-2 py-0.5 font-medium text-accent">{question.label}</span>
          <span>{question.topic}</span>
          {question.difficulty && <span className="rounded-md border border-line px-2 py-0.5">{question.difficulty}</span>}
          {progress.status !== 'new' && <StatusBadge status={progress.status} />}
          {quizStat && (
            <span className="rounded-md border border-line px-2 py-0.5" title={`Last quiz answer was ${quizStat.lastCorrect ? 'correct' : 'incorrect'}`}>
              Quiz: {quizStat.correct} of {quizStat.attempts} correct
            </span>
          )}
        </div>

        <h1 id="question-title" className="mt-3 max-w-[40ch] text-[26px] font-semibold text-fg title-display sm:text-[31px]">
          <InlineTitle text={question.title} />
        </h1>

        {/* Sticky action bar */}
        <div className="sticky top-14 z-10 -mx-4 mt-5 border-b border-line bg-bg/92 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mx-10 lg:px-10 xl:mx-0 xl:rounded-b-xl xl:px-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant={completed ? 'primary' : 'secondary'}
              icon={CircleCheck}
              aria-pressed={completed}
              onClick={toggleCompleted}
              title="Mark completed (C)"
            >
              {completed ? 'Completed' : 'Mark completed'}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={TriangleExclamationPoint}
              aria-pressed={difficult}
              onClick={toggleDifficult}
              title="Mark difficult (D)"
              className={cn(difficult && 'border-difficult bg-difficult-tint text-difficult hover:bg-difficult-tint')}
            >
              <span className="hidden sm:inline">{difficult ? 'Difficult' : 'Mark difficult'}</span>
              <span className="sm:hidden">Difficult</span>
            </Button>
            <IconButton icon={progress.bookmarked ? BookmarkCheck : Bookmark} label={progress.bookmarked ? 'Remove bookmark' : 'Bookmark'} shortcut="B" pressed={progress.bookmarked} onClick={toggleBookmark} />
            <IconButton icon={StickyNote} label={progress.note ? 'Edit note' : 'Add note'} shortcut="N" pressed={!!progress.note.trim()} onClick={() => notesRef.current?.edit()} />
            <ReadingPreferencesButton />
            <div className="ml-auto flex items-center gap-1">
              <IconButton icon={ArrowLeft} label="Previous question" shortcut="←" disabled={!previous} onClick={() => previous && navigate(`/read/${previous}`)} />
              <IconButton icon={ArrowRight} label="Next question" shortcut="→" disabled={!next} onClick={() => next && navigate(`/read/${next}`)} />
            </div>
          </div>
        </div>

        {question.prompt && (
          <section aria-label="The task" className="mt-6 rounded-2xl border border-line bg-surface-2 p-5">
            <h2 className="mb-2 text-[13px] font-semibold text-fg-muted">The task</h2>
            <MarkdownView markdown={question.prompt} />
          </section>
        )}

        <div className="mt-7">
          <MarkdownView markdown={question.answerMarkdown} />
        </div>

        {/* Self-assessment */}
        <section aria-labelledby="rate-title" className="mt-12 rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="rate-title" className="text-[15px] font-semibold">
              How well can you explain this without reading?
            </h2>
            <button type="button" onClick={() => launch({ source: 'custom', questionIds: [questionId], count: 1, order: 'sequential', label: question.label })} className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
              <Play aria-hidden className="size-3.5" /> Practise it blind first
            </button>
          </div>
          <RatingButtons
            current={progress.status === 'new' ? undefined : progress.status}
            onRate={(r) => {
              progressActions.rate(questionId, r, 'reading');
              toast.show(r === 'confident' ? 'Completed — nice work' : r === 'revision' ? 'Saved as needs revision' : 'Saved as difficult');
            }}
          />
        </section>

        <div className="mt-6">
          <NotesEditor ref={notesRef} questionId={questionId} />
        </div>

        {/* Previous / next */}
        <nav aria-label="Question navigation" className="mt-10 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {prevQ ? (
            <Link to={`/read/${prevQ.id}`} className="group min-w-0 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong">
              <span className="inline-flex items-center gap-1 text-[12.5px] text-fg-muted">
                <ArrowLeft aria-hidden className="size-3.5" /> Previous, {prevQ.partId !== question.partId ? `Part ${prevQ.partNumber} ` : ''}
                {prevQ.label}
              </span>
              <span className="mt-1 line-clamp-2 block text-[14.5px] font-medium leading-snug group-hover:text-accent">
                <InlineTitle text={prevQ.title} />
              </span>
            </Link>
          ) : (
            <span />
          )}
          {nextQ && (
            <Link to={`/read/${nextQ.id}`} className="group min-w-0 rounded-2xl border border-line bg-surface p-4 text-right transition-colors hover:border-line-strong">
              <span className="inline-flex items-center gap-1 text-[12.5px] text-fg-muted">
                Next, {nextQ.partId !== question.partId ? `Part ${nextQ.partNumber} ` : ''}
                {nextQ.label} <ArrowRight aria-hidden className="size-3.5" />
              </span>
              <span className="mt-1 line-clamp-2 block text-[14.5px] font-medium leading-snug group-hover:text-accent">
                <InlineTitle text={nextQ.title} />
              </span>
            </Link>
          )}
        </nav>

        {/* Navigator on smaller screens */}
        <details className="mt-8 rounded-2xl border border-line bg-surface p-4 xl:hidden">
          <summary className="cursor-pointer text-[14px] font-medium">All questions in Part {part.number}</summary>
          <div className="mt-4">
            <QuestionNavigator questionIds={part.questionIds} currentId={questionId} title={`Part ${part.number} questions`} />
            <NavigatorLegend />
          </div>
        </details>
      </article>

      <aside className="hidden xl:block">
        <div className="sticky top-24 max-h-[calc(100dvh-7rem)] space-y-8 overflow-y-auto pb-6 pr-1">
          <TableOfContents containerRef={articleRef} contentKey={questionId} />
          <section aria-label={`Part ${part.number} questions`}>
            <h2 className="mb-2 text-[13px] font-semibold">Part {part.number} questions</h2>
            <QuestionNavigator questionIds={part.questionIds} currentId={questionId} title={`Part ${part.number} questions`} />
            <NavigatorLegend />
          </section>
        </div>
      </aside>
    </div>
  );
}
