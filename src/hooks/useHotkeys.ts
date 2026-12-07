import { useEffect, useRef } from 'react';

export type HotkeyMap = Partial<Record<string, (event: KeyboardEvent) => void>>;

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
};

/**
 * Page-level single-key shortcuts. Keys are KeyboardEvent.key values ("ArrowRight", " ", "b", "?").
 * Ignored while typing, when a modal dialog is open, or when Ctrl/Meta/Alt is held.
 */
export function useHotkeys(map: HotkeyMap, enabled = true): void {
  const ref = useRef(map);
  ref.current = map;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      if (document.querySelector('dialog[open], [data-drawer-open="true"]')) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const handler = ref.current[key] ?? ref.current[event.key];
      if (!handler) return;
      // Let Space activate a focused button/link normally.
      if (key === ' ' && event.target instanceof HTMLElement && event.target.closest('button, a, [role="button"]')) return;
      event.preventDefault();
      handler(event);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
