/**
 * Persistence abstraction. The app only talks to `StorageAdapter`, so a backend
 * (REST API, IndexedDB, sync service) can replace localStorage later without touching UI code.
 */
export interface StorageAdapter {
  read<T>(key: string): T | null;
  write<T>(key: string, value: T): void;
  remove(key: string): void;
}

const NAMESPACE = 'devprep:v1:';

export function createLocalStorageAdapter(namespace: string = NAMESPACE): StorageAdapter {
  const available = ((): boolean => {
    try {
      const probe = `${namespace}__probe`;
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return true;
    } catch {
      return false;
    }
  })();
  const memory = new Map<string, string>();

  return {
    read<T>(key: string): T | null {
      const raw = available ? window.localStorage.getItem(namespace + key) : memory.get(key) ?? null;
      if (raw === null) return null;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    },
    write<T>(key: string, value: T): void {
      const raw = JSON.stringify(value);
      if (!available) {
        memory.set(key, raw);
        return;
      }
      try {
        window.localStorage.setItem(namespace + key, raw);
      } catch (error) {
        // Quota exceeded or private mode: keep the session usable in memory.
        memory.set(key, raw);
        console.warn('[DevPrep] Could not persist to localStorage', error);
      }
    },
    remove(key: string): void {
      memory.delete(key);
      if (available) window.localStorage.removeItem(namespace + key);
    },
  };
}

export const storage: StorageAdapter = createLocalStorageAdapter();
