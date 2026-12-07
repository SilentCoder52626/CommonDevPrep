import { useSyncExternalStore } from 'react';
import { progressStore, getQuestionProgress } from '@/services/progress/progressStore';
import { settingsStore } from '@/services/settings/settingsStore';
import type { ProgressState, QuestionProgress, Settings } from '@/types/progress';

/** Whole progress state. Components re-render when progress changes (cheap: a few hundred entries). */
export function useProgressState(): ProgressState {
  return useSyncExternalStore(progressStore.subscribe, progressStore.getState, progressStore.getState);
}

/** Progress for one question; re-renders only when that question's record object changes. */
export function useQuestionProgress(id: string): QuestionProgress {
  return useSyncExternalStore(
    progressStore.subscribe,
    () => getQuestionProgress(progressStore.getState(), id),
    () => getQuestionProgress(progressStore.getState(), id),
  );
}

export function useSettings(): Settings {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.getState, settingsStore.getState);
}
