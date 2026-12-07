import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleCheck } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { excerptOf, maskTerms, titleTerms } from '@/services/practice/quizService';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { cn } from '@/utils/cn';
import type { QuizItem } from '@/types/progress';
import type { QuizItemProps } from './types';

type Side = 'left' | 'right';

/** Click a question, then the excerpt from its answer (or the other way round). */
export function MatchItem({ item, answer, onAnswer }: QuizItemProps<Extract<QuizItem, { kind: 'match' }>>) {
  const index = useContent();
  const questions = useMemo(() => item.questionIds.map((id) => index.byId.get(id)!).filter(Boolean), [index, item.questionIds]);
  const answered = answer?.kind === 'match' ? answer : null;

  const [matched, setMatched] = useState<string[]>(() => (answered ? item.questionIds : []));
  const [selection, setSelection] = useState<{ side: Side; id: string } | null>(null);
  const [mistakes, setMistakes] = useState(0);
  const [missed, setMissed] = useState<Set<string>>(new Set());
  const [flash, setFlash] = useState<{ left: string; right: string } | null>(null);
  const [message, setMessage] = useState('');
  const flashTimer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  // Each excerpt hides only its own question's give-away terms, so every excerpt stays readable.
  const excerpts = useMemo(
    () => Object.fromEntries(questions.map((q) => [q.id, maskTerms(excerptOf(q, 200), titleTerms(q.title))])),
    [questions],
  );

  const pairNumber = (id: string) => matched.indexOf(id) + 1;

  const attempt = (leftId: string, rightId: string) => {
    if (leftId === rightId) {
      const next = [...matched, leftId];
      setMatched(next);
      setMessage(`Matched. ${next.length} of ${questions.length} pairs found.`);
      if (next.length === questions.length) {
        onAnswer(
          { kind: 'match', mistakes, pairs: questions.length },
          questions.map((q) => ({ questionId: q.id, correct: !missed.has(q.id) })),
        );
      }
    } else {
      setMistakes((m) => m + 1);
      setMissed((prev) => new Set(prev).add(leftId).add(rightId));
      setFlash({ left: leftId, right: rightId });
      setMessage('Not a match. Try again.');
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setFlash(null), 700);
    }
    setSelection(null);
  };

  const choose = (side: Side, id: string) => {
    if (answered || matched.includes(id)) return;
    if (!selection || selection.side === side) {
      setMessage('');
      setSelection(selection?.side === side && selection.id === id ? null : { side, id });
      return;
    }
    if (side === 'left') attempt(id, selection.id);
    else attempt(selection.id, id);
  };

  const tileClass = (side: Side, id: string) => {
    const isMatched = matched.includes(id);
    const isSelected = selection?.side === side && selection.id === id;
    const isFlash = flash && (side === 'left' ? flash.left === id : flash.right === id);
    return cn(
      'relative flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-3 text-left text-[14px] leading-snug transition-colors duration-150',
      isMatched && 'cursor-default border-confident bg-confident-tint',
      !isMatched && isSelected && 'border-accent bg-accent-tint',
      !isMatched && isFlash && 'border-difficult bg-difficult-tint',
      !isMatched && !isSelected && !isFlash && 'border-line bg-surface hover:border-line-strong',
    );
  };

  const left = questions;
  const right = item.rightOrder.map((id) => index.byId.get(id)!).filter(Boolean);

  return (
    <div>
      <p className="text-[13px] font-medium text-fg-muted">Match each question with an excerpt from its answer.</p>
      <p className="mt-1 text-[13px] text-fg-subtle">Select a question, then select the excerpt that belongs to it. Matching words are masked as •••.</p>

      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        <section aria-label="Questions">
          <h3 className="mb-2 text-[12.5px] font-semibold text-fg-muted">Questions</h3>
          <ul className="space-y-2">
            {left.map((q) => (
              <li key={q.id}>
                <button
                  type="button"
                  className={tileClass('left', q.id)}
                  aria-pressed={selection?.side === 'left' && selection.id === q.id}
                  aria-disabled={matched.includes(q.id) || !!answered}
                  onClick={() => choose('left', q.id)}
                >
                  {matched.includes(q.id) ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-confident">
                      <CircleCheck aria-hidden className="size-4" /> {pairNumber(q.id)}
                    </span>
                  ) : null}
                  <span className="font-medium">
                    <InlineTitle text={q.title} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section aria-label="Excerpts">
          <h3 className="mb-2 text-[12.5px] font-semibold text-fg-muted">Excerpts from the answers</h3>
          <ul className="space-y-2">
            {right.map((q) => (
              <li key={q.id}>
                <button
                  type="button"
                  className={tileClass('right', q.id)}
                  aria-pressed={selection?.side === 'right' && selection.id === q.id}
                  aria-disabled={matched.includes(q.id) || !!answered}
                  onClick={() => choose('right', q.id)}
                >
                  {matched.includes(q.id) ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-semibold text-confident">
                      <CircleCheck aria-hidden className="size-4" /> {pairNumber(q.id)}
                    </span>
                  ) : null}
                  <span className="text-fg">{answered || matched.includes(q.id) ? excerptOf(q, 200) : excerpts[q.id]}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <p aria-live="polite" className="mt-4 min-h-5 text-[13.5px] text-fg-muted">
        {answered ? `All pairs found with ${answered.mistakes} mistake${answered.mistakes === 1 ? '' : 's'}.` : message}
      </p>
      {answered && (
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
          {questions.map((q) => (
            <li key={q.id}>
              <Link to={`/read/${q.id}`} className="font-medium text-accent hover:underline">
                Read {q.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
