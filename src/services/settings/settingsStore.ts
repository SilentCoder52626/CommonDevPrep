import { storage } from '@/services/storage/storage';
import { createPersistentStore } from '@/services/storage/createPersistentStore';
import type { Settings } from '@/types/progress';

export const defaultSettings: Settings = {
  fontSize: 'md',
  readingWidth: 'comfortable',
  theme: 'light',
  codeTheme: 'midnight',
  collapseLongCode: true,
  hideContextInPractice: false,
  defaultSessionSize: 10,
  sidebarHidden: false,
};

const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

function normalize(raw: unknown): Settings {
  const v = (raw ?? {}) as Partial<Settings>;
  return {
    fontSize: pick(v.fontSize, ['sm', 'md', 'lg', 'xl'], defaultSettings.fontSize),
    readingWidth: pick(v.readingWidth, ['narrow', 'comfortable', 'wide'], defaultSettings.readingWidth),
    theme: pick(v.theme, ['light', 'dark', 'system'], defaultSettings.theme),
    codeTheme: pick(v.codeTheme, ['midnight', 'daylight'], defaultSettings.codeTheme),
    collapseLongCode: typeof v.collapseLongCode === 'boolean' ? v.collapseLongCode : defaultSettings.collapseLongCode,
    hideContextInPractice:
      typeof v.hideContextInPractice === 'boolean' ? v.hideContextInPractice : defaultSettings.hideContextInPractice,
    defaultSessionSize:
      typeof v.defaultSessionSize === 'number' && v.defaultSessionSize > 0 ? Math.min(200, Math.round(v.defaultSessionSize)) : 10,
    sidebarHidden: typeof v.sidebarHidden === 'boolean' ? v.sidebarHidden : defaultSettings.sidebarHidden,
  };
}

export const settingsStore = createPersistentStore<Settings>(storage, 'settings', () => ({ ...defaultSettings }), normalize);

export function updateSettings(patch: Partial<Settings>): void {
  settingsStore.setState((s) => ({ ...s, ...patch }));
}

/** Shows or hides the desktop sidebar (the mobile drawer is unaffected). */
export function toggleSidebar(): void {
  settingsStore.setState((s) => ({ ...s, sidebarHidden: !s.sidebarHidden }));
}

export function resetSettings(): void {
  settingsStore.replace({ ...defaultSettings });
}

/** Validates settings coming from an imported file before applying them. */
export function importSettings(raw: unknown): void {
  settingsStore.replace(normalize(raw));
}
