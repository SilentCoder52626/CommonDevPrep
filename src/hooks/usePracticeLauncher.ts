import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useContent } from '@/app/ContentProvider';
import { useToast } from '@/components/common/Toast';
import { createSession } from '@/services/practice/practiceService';
import { createQuiz, type QuizConfig } from '@/services/practice/quizService';
import { progressActions, progressStore } from '@/services/progress/progressStore';
import { settingsStore } from '@/services/settings/settingsStore';
import type { PracticeConfig } from '@/types/progress';

/** Creates a practice session from a (partial) config and opens it. */
export function usePracticeLauncher() {
  const index = useContent();
  const navigate = useNavigate();
  const toast = useToast();

  return useCallback(
    (partial: Partial<PracticeConfig> & Pick<PracticeConfig, 'source'>): boolean => {
      const settings = settingsStore.getState();
      const config: PracticeConfig = {
        count: settings.defaultSessionSize,
        order: 'random',
        hideContext: settings.hideContextInPractice,
        ...partial,
      };
      const session = createSession(index, progressStore.getState(), config);
      if (!session) {
        toast.show('No questions match this selection yet', 'info');
        return false;
      }
      progressActions.startSession(session);
      navigate('/practice/session');
      return true;
    },
    [index, navigate, toast],
  );
}

/** Builds an interactive quiz (multiple choice, fill in the blanks, match pairs, timed) and opens it. */
export function useQuizLauncher() {
  const index = useContent();
  const navigate = useNavigate();
  const toast = useToast();

  return useCallback(
    (config: QuizConfig): boolean => {
      const quiz = createQuiz(index, config);
      if (!quiz) {
        toast.show(config.mode === 'match' ? 'Match pairs needs at least 2 questions with a prose answer' : 'No questions in this selection can be used for this mode', 'info');
        return false;
      }
      progressActions.startQuiz(quiz);
      navigate('/practice/quiz');
      return true;
    },
    [index, navigate, toast],
  );
}
