import type { QuizAnswer, QuizItem } from '@/types/progress';

export interface QuizItemProps<T extends QuizItem = QuizItem> {
  item: T;
  /** Saved answer if this item was already answered (the view then shows feedback). */
  answer?: QuizAnswer;
  onAnswer: (answer: QuizAnswer, results: Array<{ questionId: string; correct: boolean }>) => void;
}
