import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CircleCheck, CircleX } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useHotkeys } from '@/hooks/useHotkeys';
import { excerptOf, maskTerms, titleTerms } from '@/services/practice/quizService';
import { Button } from '@/components/common/Button';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { cn } from '@/utils/cn';
import type { QuizAnswer, QuizItem } from '@/types/progress';
import type { QuizItemProps } from './types';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

export function McqItem({ item, answer, onAnswer }: QuizItemProps<Extract<QuizItem, { kind: 'mcq-excerpt' | 'mcq-question' }>>) {
  const index = useContent();
  const question = index.byId.get(item.questionId)!;
  const options = useMemo(() => item.optionIds.map((id) => index.byId.get(id)!).filter(Boolean), [index, item.optionIds]);
  const [selected, setSelected] = useState<string | null>(null);
  const answered = answer?.kind === 'mcq' ? answer : null;
  const chosen = answered?.choiceId ?? selected;

  // Mask give-away words so the right option cannot be found by keyword matching alone. Every
  // excerpt hides its own question's terms, so masking itself never points at the answer.
  const masked = useMemo(() => {
    if (item.kind === 'mcq-excerpt') {
      return Object.fromEntries(options.map((o) => [o.id, maskTerms(excerptOf(o), titleTerms(o.title))]));
    }
    const terms = [question, ...options].flatMap((q) => titleTerms(q.title));
    return { prompt: maskTerms(excerptOf(question), terms) } as Record<string, string>;
  }, [item.kind, question, options]);

  const submit = (choiceId: string | null) => {
    if (!choiceId || answered) return;
    const correct = choiceId === item.questionId;
    const result: QuizAnswer = { kind: 'mcq', choiceId, correct };
    onAnswer(result, [{ questionId: item.questionId, correct }]);
  };

  useHotkeys(
    {
      '1': () => setSelected(item.optionIds[0] ?? null),
      '2': () => setSelected(item.optionIds[1] ?? null),
      '3': () => setSelected(item.optionIds[2] ?? null),
      '4': () => setSelected(item.optionIds[3] ?? null),
      Enter: () => submit(selected),
    },
    !answered,
  );

  return (
    <div>
      <p className="text-[13px] font-medium text-fg-muted">
        {item.kind === 'mcq-excerpt' ? 'Which excerpt comes from the answer to this question?' : 'Which question does this excerpt answer?'}
      </p>
      {item.kind === 'mcq-excerpt' ? (
        <h2 className="mt-2 text-[22px] font-semibold text-fg title-display sm:text-[26px]">
          <InlineTitle text={question.title} />
        </h2>
      ) : (
        <blockquote className="mt-3 rounded-r-xl border-l-[3px] border-accent bg-accent-tint px-4 py-3 text-[16px] leading-relaxed text-fg">
          {masked.prompt}
        </blockquote>
      )}

      <fieldset className="mt-6" disabled={!!answered}>
        <legend className="sr-only">Options</legend>
        <div className="grid gap-2">
          {options.map((o, i) => {
            const isCorrect = o.id === item.questionId;
            const isChosen = chosen === o.id;
            const state = answered ? (isCorrect ? 'correct' : isChosen ? 'wrong' : 'idle') : isChosen ? 'selected' : 'idle';
            return (
              <label
                key={o.id}
                className={cn(
                  'flex items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors',
                  !answered && 'cursor-pointer hover:border-line-strong',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
                  state === 'selected' && 'border-accent bg-accent-tint',
                  state === 'correct' && 'border-confident bg-confident-tint',
                  state === 'wrong' && 'border-difficult bg-difficult-tint',
                  state === 'idle' && 'border-line bg-surface',
                )}
              >
                <input type="radio" name={`mcq-${item.questionId}`} value={o.id} checked={isChosen} onChange={() => setSelected(o.id)} className="sr-only" />
                <span
                  aria-hidden
                  className={cn(
                    'grid size-6 shrink-0 place-items-center rounded-md border text-[12px] font-semibold',
                    state === 'selected' ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong text-fg-muted',
                  )}
                >
                  {LETTERS[i]}
                </span>
                <span className="flex-1 text-[14.5px] leading-relaxed">
                  {item.kind === 'mcq-excerpt' ? masked[o.id] : <InlineTitle text={o.title} />}
                </span>
                {state === 'correct' && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-confident">
                    <CircleCheck aria-hidden className="size-4" /> Correct answer
                  </span>
                )}
                {state === 'wrong' && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-difficult">
                    <CircleX aria-hidden className="size-4" /> Your answer
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>

      {!answered ? (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button variant="primary" icon={Check} disabled={!selected} onClick={() => submit(selected)}>
            Check answer
          </Button>
          <span className="text-[12.5px] text-fg-subtle">Keys 1–4 select, Enter checks.</span>
        </div>
      ) : (
        <div role="status" className={cn('mt-5 rounded-xl px-4 py-3 text-[14px]', answered.correct ? 'bg-confident-tint' : 'bg-difficult-tint')}>
          <p className={cn('font-semibold', answered.correct ? 'text-confident' : 'text-difficult')}>{answered.correct ? 'Correct.' : 'Not quite.'}</p>
          <p className="mt-2 text-[13px] text-fg-muted">From the answer to</p>
          <p className="font-medium text-fg">
            <InlineTitle text={question.title} />
          </p>
          <p className="mt-1 text-fg">{excerptOf(question, 400)}</p>
          <Link to={`/read/${question.id}`} className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
            Read the full answer <ArrowRight aria-hidden className="size-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
