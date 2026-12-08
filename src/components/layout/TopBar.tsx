import { useEffect, useRef, useState, type RefObject } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Keyboard, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun } from 'lucide-react';
import { IconButton } from '@/components/common/Button';
import { useResolvedTheme } from '@/app/ThemeController';
import { updateSettings } from '@/services/settings/settingsStore';
import { cn } from '@/utils/cn';
import { Logo } from './Sidebar';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function TopBar({
  menuButtonRef,
  onOpenMenu,
  onOpenShortcuts,
  sidebarHidden,
  onToggleSidebar,
}: {
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  onOpenMenu: () => void;
  onOpenShortcuts: () => void;
  /** Desktop sidebar state; the toggle is shown only at the lg breakpoint, where the sidebar is docked. */
  sidebarHidden: boolean;
  onToggleSidebar: () => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const onSearchPage = location.pathname === '/search';
  const isDark = useResolvedTheme() === 'dark';

  // ⌘K / Ctrl+K and "/" focus search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable);
      if ((e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) {
        e.preventDefault();
        const pageInput = document.getElementById('search-page-input');
        (pageInput ?? inputRef.current)?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface/90 backdrop-blur-md supports-[backdrop-filter]:bg-surface/80">
      <div className="flex h-14 items-center">
        {/* Left edge slot, outside the centred container: the sidebar toggle sits right beside the sidebar's edge
            (or the window's edge when the sidebar is hidden) instead of drifting with the page's max-width. */}
        <div className="flex shrink-0 items-center gap-2 pl-3 sm:pl-6 lg:pl-2">
          <IconButton ref={menuButtonRef} icon={Menu} label="Open navigation" onClick={onOpenMenu} className="lg:hidden" />
          <IconButton
            icon={sidebarHidden ? PanelLeftOpen : PanelLeftClose}
            label={sidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
            shortcut="["
            onClick={onToggleSidebar}
            aria-expanded={!sidebarHidden}
            aria-controls="app-sidebar"
            className="max-lg:hidden"
          />
          {/* With the sidebar hidden on desktop, the logo moves into the top bar so the app stays identifiable. */}
          <Link to="/" className={cn('rounded-lg', !sidebarHidden && 'lg:hidden')} aria-label="DevPrep dashboard">
            <Logo tone="light" compact />
          </Link>
        </div>

        <div className="mx-auto flex h-14 min-w-0 max-w-[1280px] flex-1 items-center gap-2 pl-4 pr-3 sm:pr-6 lg:pl-6 lg:pr-10">
          {!onSearchPage && (
            <form
              role="search"
              className="relative hidden w-full max-w-md md:block"
              onSubmit={(e) => {
                e.preventDefault();
                const q = query.trim();
                navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
                inputRef.current?.blur();
              }}
            >
              <label htmlFor="global-search" className="sr-only">
                Search all questions and answers
              </label>
              <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
              <input
                ref={inputRef}
                id="global-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search questions, answers, terms…"
                autoComplete="off"
                className="h-10 w-full rounded-[10px] border border-line bg-surface-2 pl-9 pr-16 text-[14px] text-fg placeholder:text-fg-subtle focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-line bg-surface px-1.5 text-[11px] text-fg-subtle">
                {isMac ? '⌘K' : 'Ctrl K'}
              </kbd>
            </form>
          )}

          <div className="ml-auto flex items-center gap-1">
            {!onSearchPage && <IconButton icon={Search} label="Search" onClick={() => navigate('/search')} className="md:hidden" />}
            <IconButton
              icon={isDark ? Sun : Moon}
              label={isDark ? 'Switch to light reading theme' : 'Switch to dark reading theme'}
              onClick={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
            />
            <IconButton icon={Keyboard} label="Keyboard shortcuts" shortcut="?" onClick={onOpenShortcuts} className="max-sm:hidden" />
          </div>
        </div>
      </div>
    </header>
  );
}
