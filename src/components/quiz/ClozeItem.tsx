import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CircleCheck, CircleX, Eraser } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { clozeParts, normalizeAnswer } from '@/services/practice/quizService';
import { Button } from '@/components/common/Button';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { cn } from '@/utils/cn';
import type { QuizItem } from '@/types/progress';
import type { QuizItemProps } from './types';

const stripMarks = (s: string) => s.replace(/\*\*/g, '');

export function ClozeItem({ item, answer, onAnswer }: QuizItemProps<Extract<QuizItem, { kind: 'cloze' }>>) {
  const index = useContent();
  const question = index.byId.get(item.questionId)!;
  const parts = useMemo(() => clozeParts(question.cloze ?? ''), [question.cloze]);
  const expected = item.blanks.map((b) => (parts.find((p) => p.type === 'term' && p.index === b) as { value: string } | undefined)?.value ?? '');
  const answered = answer?.kind === 'cloze' ? answer : null;
  const [values, setValues] = useState<string[]>(() => answered?.values ?? item.blanks.map(() => ''));
  const [focused, setFocused] = useState(0);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  const setValue = (i: number, v: string) => setValues((prev) => prev.map((x, j) => (j === i ? v : x)));

  const fillFromChip = (term: string) => {
    if (answered) return;
    const target = values[focused] === '' ? focused : values.findIndex((v) => v === '');
    const slot = target === -1 ? focused : target;
    setValue(slot, term);
    const next = values.findIndex((v, j) => j !== slot && v === '');
    if (next !== -1) {
      setFocused(next);
      inputs.current[next]?.focus();
    }
  };

  const check = () => {
    if (answered) return;
    const correctFlags = expected.map((e, i) => normalizeAnswer(values[i]) === normalizeAnswer(e));
    const correct = correctFlags.filter(Boolean).length;
    onAnswer({ kind: 'cloze', values, correct, total: expected.length }, [{ questionId: item.questionId, correct: correct === expected.length }]);
  };

  // Each chip can be used as many times as it appears among the answers.
  const used = (term: string) => values.filter((v) => normalizeAnswer(v) === normalizeAnswer(term)).length;

  let blankNumber = -1;
  return (
    <div>
      <p className="text-[13px] font-medium text-fg-muted">Fill in the missing key terms from the answer to:</p>
      <h2 className="mt-2 text-[20px] font-semibold text-fg title-snug sm:text-[24px]">
        <InlineTitle text={question.title} />
      </h2>

      <form
        className="mt-6"
        onSubmit={(e) => {
          e.preventDefault();
          check();
        }}
      >
        <p className="rounded-2xl border border-line bg-surface-2 p-5 text-[16px] leading-[2.2] text-fg">
          {parts.map((p, i) => {
            if (p.type === 'text') return <span key={i}>{stripMarks(p.value)}</span>;
            const blankAt = item.blanks.indexOf(p.index);
            if (blankAt === -1)
              return p.code ? (
                <code key={i} className="rounded bg-surface px-1 py-px font-mono text-[0.88em]">
                  {p.value}
                </code>
              ) : (
                <strong key={i} className="font-semibold">
                  {p.value}
                </strong>
              );
            blankNumber++;
            const n = blankNumber;
            const ok = answered ? normalizeAnswer(answered.values[n] ?? '') === normalizeAnswer(expected[n]) : null;
            return (
              <span key={i} className="inline-flex flex-wrap items-baseline gap-1 align-baseline">
                <label htmlFor={`blank-${item.questionId}-${n}`} className="sr-only">
                  Blank {n + 1}
                </label>
                <input
                  id={`blank-${item.questionId}-${n}`}
                  ref={(el) => {
                    inputs.current[n] = el;
                  }}
                  value={values[n]}
                  readOnly={!!answered}
                  onFocus={() => setFocused(n)}
                  onChange={(e) => setValue(n, e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={ok === false || undefined}
                  className={cn(
                    'h-8 rounded-lg border bg-surface px-2 text-[15px] focus:outline-none focus:ring-2 focus:ring-accent/25',
                    p.code && 'font-mono text-[14px]',
                    ok === null && 'border-line-strong focus:border-accent',
                    ok === true && 'border-confident bg-confident-tint text-confident',
                    ok === false && 'border-difficult bg-difficult-tint text-difficult line-through decoration-1',
                  )}
                  style={{ width: `${Math.max(6, expected[n].length + 3)}ch` }}
                />
                {ok === true && <CircleCheck aria-label="Correct" className="size-4 text-confident" />}
                {ok === false && (
                  <span className="inline-flex items-center gap-1 text-[13px] font-medium text-confident">
                    <CircleX aria-label="Incorrect" className="size-4 text-difficult" />
                    {expected[n]}
                  </span>
                )}
              </span>
            );
          })}
        </p>

        {!answered && (
          <>
            <div className="mt-4">
              <p className="mb-2 text-[13px] font-medium text-fg-muted">Word bank (click to fill the selected blank, or type)</p>
              <ul className="flex flex-wrap gap-2">
                {item.bank.map((term, i) => {
                  const timesNeeded = Math.max(1, item.bank.filter((t) => normalizeAnswer(t) === normalizeAnswer(term)).length);
                  const exhausted = used(term) >= timesNeeded;
                  return (
                    <li key={`${term}-${i}`}>
                      <button
                        type="button"
                        onClick={() => fillFromChip(term)}
                        disabled={exhausted}
                        className="rounded-lg border border-line-strong bg-surface px-2.5 py-1 font-mono text-[13px] text-fg transition-colors hover:border-accent hover:bg-accent-tint disabled:opacity-35"
                      >
                        {term}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Button type="submit" variant="primary" icon={Check} disabled={values.every((v) => !v.trim())}>
                Check answers
              </Button>
              <Button type="button" variant="ghost" icon={Eraser} onClick={() => setValues(item.blanks.map(() => ''))}>
                Clear
              </Button>
            </div>
          </>
        )}
      </form>

      {answered && (
        <div role="status" className={cn('mt-5 rounded-xl px-4 py-3 text-[14px]', answered.correct === answered.total ? 'bg-confident-tint' : 'bg-revision-tint')}>
          <p className="font-semibold">
            {answered.correct} of {answered.total} correct.
          </p>
          <Link to={`/read/${question.id}`} className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
            Read the full answer <ArrowRight aria-hidden className="size-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
