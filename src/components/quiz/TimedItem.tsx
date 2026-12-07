import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Square } from 'lucide-react';
import { useContent } from '@/app/ContentProvider';
import { useHotkeys } from '@/hooks/useHotkeys';
import { Button } from '@/components/common/Button';
import { Kbd } from '@/components/common/Feedback';
import { MarkdownView } from '@/components/markdown/MarkdownView';
import { InlineTitle } from '@/components/questions/QuestionRow';
import { RatingButtons } from '@/components/questions/RatingButtons';
import { cn } from '@/utils/cn';
import type { QuizItem } from '@/types/progress';
import type { QuizItemProps } from './types';

const format = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

/** Answer out loud while the clock runs; the model answer appears when you finish or time runs out. */
export function TimedItem({ item, answer, onAnswer, seconds = 120 }: QuizItemProps<Extract<QuizItem, { kind: 'timed' }>> & { seconds?: number }) {
  const index = useContent();
  const question = index.byId.get(item.questionId)!;
  const answered = answer?.kind === 'timed' ? answer : null;
  const [elapsed, setElapsed] = useState(answered?.elapsedSeconds ?? 0);
  const [running, setRunning] = useState(!answered);
  const [revealed, setRevealed] = useState(!!answered);
  const [timedOut, setTimedOut] = useState(false);
  const answerRef = useRef<HTMLDivElement>(null);
  const remaining = seconds - elapsed;

  useEffect(() => {
    if (!running || revealed) return;
    const id = window.setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => window.clearInterval(id);
  }, [running, revealed]);

  useEffect(() => {
    if (!revealed && elapsed >= seconds) {
      setTimedOut(true);
      reveal();
    }
  }, [elapsed, seconds, revealed]);

  function reveal() {
    setRunning(false);
    setRevealed(true);
    requestAnimationFrame(() => answerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  useHotkeys(
    {
      ' ': () => (revealed ? undefined : reveal()),
      p: () => !revealed && setRunning((r) => !r),
      '1': () => revealed && rate('confident'),
      '2': () => revealed && rate('revision'),
      '3': () => revealed && rate('difficult'),
    },
    !answered,
  );

  function rate(rating: 'confident' | 'revision' | 'difficult') {
    if (answered) return;
    onAnswer({ kind: 'timed', rating, elapsedSeconds: Math.min(elapsed, seconds) }, [{ questionId: item.questionId, correct: rating === 'confident' }]);
  }

  const pct = Math.min(100, (elapsed / seconds) * 100);
  const urgent = !revealed && remaining <= 15;

  return (
    <div>
      <p className="text-[13px] font-medium text-fg-muted">Answer out loud as you would in the interview.</p>
      <h2 className="mt-2 text-[22px] font-semibold text-fg title-display sm:text-[28px]">
        <InlineTitle text={question.title} />
      </h2>
      {question.prompt && (
        <div className="mt-4 rounded-xl bg-surface-2 p-4">
          <MarkdownView markdown={question.prompt} className="[--reading-size:15px]" />
        </div>
      )}

      <div className="mt-6 rounded-2xl border border-line bg-surface-2 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <p
            className={cn('font-mono text-[40px] font-semibold leading-none tabular-nums', urgent ? 'text-difficult' : 'text-fg')}
            role="timer"
            aria-live={urgent ? 'assertive' : 'off'}
            aria-label={`${Math.max(0, remaining)} seconds remaining`}
          >
            {format(Math.max(0, remaining))}
          </p>
          <div className="min-w-40 flex-1">
            <div className="h-2 overflow-hidden rounded-full bg-line" aria-hidden>
              <div className={cn('h-full rounded-full transition-[width] duration-1000 ease-linear', urgent ? 'bg-difficult' : 'bg-accent')} style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-1.5 text-[12.5px] text-fg-muted">
              {revealed ? (timedOut ? 'Time is up.' : `Answered in ${format(Math.min(elapsed, seconds))}.`) : running ? 'Clock running' : 'Paused'}
            </p>
          </div>
          {!revealed && (
            <div className="flex gap-2">
              <Button variant="secondary" icon={running ? Pause : Play} onClick={() => setRunning((r) => !r)}>
                {running ? 'Pause' : 'Resume'}
              </Button>
              <Button variant="primary" icon={Square} onClick={reveal}>
                I’m done <Kbd>Space</Kbd>
              </Button>
            </div>
          )}
        </div>
      </div>

      <div ref={answerRef} className="scroll-mt-20">
        {revealed && (
          <section aria-label="Model answer" className="reveal-enter mt-6">
            <div className="rounded-[20px] border border-line bg-surface p-6 shadow-card sm:p-8">
              <MarkdownView markdown={question.answerMarkdown} />
            </div>
            <div className="sticky bottom-4 z-10 mt-6 rounded-2xl border border-line bg-surface/95 p-4 shadow-lift backdrop-blur-md">
              <h3 className="mb-3 text-[14.5px] font-semibold">Compare with the model answer. How did you do?</h3>
              <RatingButtons current={answered?.rating} onRate={rate} showKeys />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
