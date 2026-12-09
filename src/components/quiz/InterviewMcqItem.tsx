import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CircleCheck, CircleX } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useHotkeys } from '@/hooks/useHotkeys';
import { Button } from '@/components/common/Button';
import { MarkdownView } from '@/components/markdown/MarkdownView';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { cn } from '@/utils/cn';
import type { QuizAnswer, QuizItem } from '@/types/progress';
import type { QuizItemProps } from './types';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

/** A hand-written interview MCQ: concept-level options written to catch common misconceptions. */
export function InterviewMcqItem({ item, answer, onAnswer }: QuizItemProps<Extract<QuizItem, { kind: 'mcq-interview' }>>) {
  const index = useContent();
  const question = index.byId.get(item.questionId)!;
  const mcq = question.mcqs[item.mcqIndex];
  const [selected, setSelected] = useState<number | null>(null);
  const answered = answer?.kind === 'mcq' ? answer : null;
  const chosen = answered ? Number(answered.choiceId) : selected;

  const submit = (choice: number | null) => {
    if (choice === null || answered || !mcq) return;
    const correct = choice === mcq.answer;
    const result: QuizAnswer = { kind: 'mcq', choiceId: String(choice), correct };
    onAnswer(result, [{ questionId: item.questionId, correct }]);
  };

  const pick = (position: number) => setSelected(item.optionOrder[position] ?? null);
  useHotkeys({ '1': () => pick(0), '2': () => pick(1), '3': () => pick(2), '4': () => pick(3), '5': () => pick(4), Enter: () => submit(selected) }, !answered);

  // The MCQ file changed after this session was created (rare): skip gracefully instead of crashing.
  if (!mcq) {
    return <p className="text-[14px] text-fg-muted">This question is no longer available. Move on to the next one.</p>;
  }

  return (
    <div>
      <p className="text-[13px] font-medium text-fg-muted">Interview question</p>
      <div className="mt-2 text-[17px] font-medium leading-relaxed text-fg sm:text-[18px]">
        <MarkdownView markdown={mcq.prompt} className="quiz-md" />
      </div>

      <fieldset className="mt-6" disabled={!!answered}>
        <legend className="sr-only">Options</legend>
        <div className="grid gap-2">
          {item.optionOrder.map((optionIndex, position) => {
            const isCorrect = optionIndex === mcq.answer;
            const isChosen = chosen === optionIndex;
            const state = answered ? (isCorrect ? 'correct' : isChosen ? 'wrong' : 'idle') : isChosen ? 'selected' : 'idle';
            return (
              <label
                key={optionIndex}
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
                <input
                  type="radio"
                  name={`mcq-interview-${item.questionId}-${item.mcqIndex}`}
                  value={optionIndex}
                  checked={isChosen}
                  onChange={() => setSelected(optionIndex)}
                  className="sr-only"
                />
                <span
                  aria-hidden
                  className={cn(
                    'grid size-6 shrink-0 place-items-center rounded-md border text-[12px] font-semibold',
                    state === 'selected' ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong text-fg-muted',
                  )}
                >
                  {LETTERS[position]}
                </span>
                <span className="flex-1 text-[14.5px] leading-relaxed">
                  <InlineTitle text={mcq.options[optionIndex]} />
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
          <Button variant="primary" icon={Check} disabled={selected === null} onClick={() => submit(selected)}>
            Check answer
          </Button>
          <span className="text-[12.5px] text-fg-subtle">Keys 1–{item.optionOrder.length} select, Enter checks.</span>
        </div>
      ) : (
        <div role="status" className={cn('mt-5 rounded-xl px-4 py-3 text-[14px]', answered.correct ? 'bg-confident-tint' : 'bg-difficult-tint')}>
          <p className={cn('font-semibold', answered.correct ? 'text-confident' : 'text-difficult')}>{answered.correct ? 'Correct.' : 'Not quite.'}</p>
          <div className="mt-1.5 text-[14px] leading-relaxed text-fg">
            <MarkdownView markdown={mcq.explanation} className="quiz-md" />
          </div>
          <p className="mt-3 text-[13px] text-fg-muted">
            From <InlineTitle text={question.title} />
          </p>
          <Link to={`/read/${question.id}`} className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
            Read the full answer <ArrowRight aria-hidden className="size-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
