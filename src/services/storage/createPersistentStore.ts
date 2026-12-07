import type { StorageAdapter } from './storage';

export interface PersistentStore<T> {
  getState(): T;
  setState(updater: (state: T) => T): void;
  replace(next: T): void;
  subscribe(listener: () => void): () => void;
}

/**
 * Minimal external store (compatible with React's useSyncExternalStore) persisted through a StorageAdapter.
 * Writes are batched to one storage write per animation frame / microtask burst.
 */
export function createPersistentStore<T>(
  adapter: StorageAdapter,
  key: string,
  initial: () => T,
  normalize: (raw: unknown) => T,
): PersistentStore<T> {
  let state: T = (() => {
    const raw = adapter.read<unknown>(key);
    if (raw === null) return initial();
    try {
      return normalize(raw);
    } catch {
      return initial();
    }
  })();

  const listeners = new Set<() => void>();
  let writeScheduled = false;

  const persist = (): void => {
    if (writeScheduled) return;
    writeScheduled = true;
    queueMicrotask(() => {
      writeScheduled = false;
      adapter.write(key, state);
    });
  };

  const emit = (): void => listeners.forEach((l) => l());

  // Keep multiple open tabs in sync.
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (event) => {
      if (!event.key || !event.key.endsWith(key) || event.newValue === null) return;
      try {
        state = normalize(JSON.parse(event.newValue));
        emit();
      } catch {
        /* ignore malformed external writes */
      }
    });
  }

  return {
    getState: () => state,
    setState(updater) {
      const next = updater(state);
      if (next === state) return;
      state = next;
      persist();
      emit();
    },
    replace(next) {
      state = next;
      persist();
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
