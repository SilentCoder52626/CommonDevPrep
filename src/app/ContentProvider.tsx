import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadContent } from '@/services/content/contentService';
import type { ContentIndex } from '@/types/content';

type ContentState =
  | { status: 'loading' }
  | { status: 'ready'; index: ContentIndex }
  | { status: 'error'; message: string };

interface ContentContextValue {
  state: ContentState;
  reload: () => void;
}

const ContentContext = createContext<ContentContextValue | null>(null);

export function ContentProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ContentState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    loadContent(controller.signal)
      .then((index) => setState({ status: 'ready', index }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: error instanceof Error ? error.message : 'Unknown error loading content.' });
      });
    return () => controller.abort();
  }, [attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return <ContentContext.Provider value={{ state, reload }}>{children}</ContentContext.Provider>;
}

export function useContentState(): ContentContextValue {
  const ctx = useContext(ContentContext);
  if (!ctx) throw new Error('useContentState must be used inside <ContentProvider>');
  return ctx;
}

/** For components rendered only once content is ready (the shell guarantees this for routed pages). */
export function useContent(): ContentIndex {
  const { state } = useContentState();
  if (state.status !== 'ready') throw new Error('Content is not loaded yet');
  return state.index;
}
