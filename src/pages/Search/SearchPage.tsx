import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bookmark, Search, SearchX } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { useDebouncedValue } from '@/hooks/useMisc';
import { parseQuery, search } from '@/services/search/searchService';
import { getQuestionProgress } from '@/services/progress/progressStore';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState } from '@/components/common/Feedback';
import { StatusIcon } from '@/components/common/Status';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { topicKey } from '@/services/content/contentService';
import { cn } from '@/utils/cn';

type StatusFilter = 'all' | 'completed' | 'incomplete' | 'bookmarked' | 'difficult' | 'revision';

const STATUS_FILTERS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'all', label: 'Any status' },
  { value: 'completed', label: 'Completed' },
  { value: 'incomplete', label: 'Not completed' },
  { value: 'bookmarked', label: 'Bookmarked' },
  { value: 'difficult', label: 'Difficult' },
  { value: 'revision', label: 'Needs revision' },
];

/** Highlights query terms inside plain text without using HTML injection. */
function Highlighted({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  return (
    <>
      {text.split(re).map((part, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="rounded-sm bg-[var(--mark)] px-0.5 text-fg">
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

export default function SearchPage() {
  const index = useContent();
  const progress = useProgressState();
  const [params, setParams] = useSearchParams();
  const [input, setInput] = useState(params.get('q') ?? '');
  const query = useDebouncedValue(input, 200);
  const partFilter = params.get('part') ?? 'all';
  const topicFilter = params.get('topic') ?? 'all';
  const statusFilter = (params.get('status') as StatusFilter | null) ?? 'all';

  // Keep the URL in sync so results are shareable / restorable.
  useEffect(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (query.trim()) next.set('q', query.trim());
        else next.delete('q');
        return next;
      },
      { replace: true },
    );
  }, [query, setParams]);

  const setFilter = (key: string, value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === 'all') next.delete(key);
        else next.set(key, value);
        if (key === 'part') next.delete('topic');
        return next;
      },
      { replace: true },
    );

  const terms = useMemo(() => parseQuery(query), [query]);
  const hasFilters = partFilter !== 'all' || topicFilter !== 'all' || statusFilter !== 'all';

  const results = useMemo(() => {
    const base = terms.length
      ? search(index, query)
      : hasFilters
        ? index.questions.map((q) => ({ question: q, score: 0, snippet: '', matchedIn: 'title' as const }))
        : [];
    return base.filter(({ question: q }) => {
      if (partFilter !== 'all' && q.partId !== partFilter) return false;
      if (topicFilter !== 'all' && topicKey(q.partId, q.topic) !== topicFilter) return false;
      const p = getQuestionProgress(progress, q.id);
      switch (statusFilter) {
        case 'completed':
          return p.status === 'confident';
        case 'incomplete':
          return p.status !== 'confident';
        case 'bookmarked':
          return p.bookmarked;
        case 'difficult':
          return p.status === 'difficult';
        case 'revision':
          return p.status === 'revision';
        default:
          return true;
      }
    });
  }, [terms, index, query, hasFilters, partFilter, topicFilter, statusFilter, progress]);

  const topics = index.topics.filter((t) => partFilter === 'all' || t.partId === partFilter);

  return (
    <div>
      <PageHeader title="Search" description="Search question titles, answers, code, and topic names across every Part." crumbs={[{ label: 'Dashboard', to: '/' }, { label: 'Search' }]} />

      <form role="search" onSubmit={(e) => e.preventDefault()} className="relative">
        <label htmlFor="search-page-input" className="sr-only">
          Search questions and answers
        </label>
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-fg-subtle" />
        <input
          id="search-page-input"
          type="search"
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Try: deadlock, "covering index", IQueryable, rowversion'
          autoComplete="off"
          className="h-14 w-full rounded-2xl border border-line-strong bg-surface pl-12 pr-4 text-[16px] shadow-card placeholder:text-fg-subtle focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
        />
      </form>

      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        <FilterSelect id="filter-part" label="Part" value={partFilter} onChange={(v) => setFilter('part', v)}>
          <option value="all">All Parts</option>
          {index.parts.map((p) => (
            <option key={p.id} value={p.id}>
              Part {p.number}: {p.title}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id="filter-topic" label="Topic" value={topicFilter} onChange={(v) => setFilter('topic', v)}>
          <option value="all">All topics</option>
          {topics.map((t) => (
            <option key={t.key} value={t.key}>
              {partFilter === 'all' ? `P${index.partById.get(t.partId)?.number}: ` : ''}
              {t.name}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id="filter-status" label="Status" value={statusFilter} onChange={(v) => setFilter('status', v)}>
          {STATUS_FILTERS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </FilterSelect>
      </div>

      <div className="mt-6" aria-live="polite">
        {!terms.length && !hasFilters ? (
          <EmptyState icon={Search} title="Search all 11 Parts">
            Type a question, a technical term, or a code identifier. Use quotes for an exact phrase, for example “optimistic concurrency”.
          </EmptyState>
        ) : results.length === 0 ? (
          <EmptyState icon={SearchX} title={`No results${query ? ` for “${query}”` : ''}`}>
            Check the spelling, try a shorter term, or clear the filters.
          </EmptyState>
        ) : (
          <>
            <p className="mb-3 text-[13px] text-fg-muted">
              {results.length} result{results.length === 1 ? '' : 's'}
            </p>
            <ol className="space-y-2">
              {results.map(({ question: q, snippet }) => {
                const p = getQuestionProgress(progress, q.id);
                return (
                  <li key={q.id}>
                    <Link to={`/read/${q.id}`} className="group block rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong sm:p-5">
                      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-fg-muted">
                        <StatusIcon status={p.status} className="size-3.5" />
                        <span className="font-medium text-accent">{q.label}</span>
                        <span>
                          Part {q.partNumber}: {q.partTitle}
                        </span>
                        <span className="text-fg-subtle">{q.topic}</span>
                        {p.bookmarked && <Bookmark aria-label="Bookmarked" className="size-3.5 fill-current text-accent" />}
                      </div>
                      <p className={cn('mt-1.5 text-[15.5px] font-medium leading-snug group-hover:text-accent')}>
                        <InlineTitle text={q.title} />
                      </p>
                      {snippet && (
                        <p className="mt-2 line-clamp-3 text-[13.5px] leading-relaxed text-fg-muted">
                          <Highlighted text={snippet} terms={terms} />
                        </p>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

function FilterSelect({ id, label, value, onChange, children }: { id: string; label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-[10px] border border-line-strong bg-surface px-3 text-[13.5px] text-fg"
      >
        {children}
      </select>
    </div>
  );
}
