import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { RefreshCw, TriangleExclamationPoint, X } from 'lucide-react';
import { useContentState } from '@/app/ContentProvider';
import { useSettings } from '@/hooks/useStores';
import { toggleSidebar } from '@/services/settings/settingsStore';
import { cn } from '@/utils/cn';
import { SidebarContent } from './Sidebar';
import { TopBar } from './TopBar';
import { ShortcutsDialog } from './ShortcutsDialog';
import { Button } from '@/components/common/Button';
import { EmptyState, PageSkeleton } from '@/components/common/Feedback';

export function AppShell() {
  const { state, reload } = useContentState();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const sidebarHidden = useSettings().sidebarHidden;

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    menuButtonRef.current?.focus();
  }, []);

  // Close the drawer on navigation; scroll to top on route change.
  useEffect(() => {
    setDrawerOpen(false);
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerRef.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
      if (e.key === 'Tab' && drawerRef.current) {
        const focusable = drawerRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])');
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen, closeDrawer]);

  // "?" opens the shortcut reference and "[" shows/hides the desktop sidebar (except while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (e.key === '[' && window.matchMedia('(min-width: 64rem)').matches && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-lift"
      >
        Skip to content
      </a>

      {/* Desktop sidebar: slides out when hidden; inert keeps its links out of the tab order and accessibility tree. */}
      <aside
        id="app-sidebar"
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden w-[264px] bg-ink transition-transform duration-[260ms] ease-[var(--ease-out)] lg:block',
          sidebarHidden && '-translate-x-full',
        )}
        aria-label="Sidebar"
        inert={sidebarHidden}
      >
        <SidebarContent />
      </aside>

      {/* Mobile / tablet drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" data-drawer-open="true">
          <div className="fade-enter absolute inset-0 bg-[rgb(8_12_22/0.55)]" onClick={closeDrawer} aria-hidden />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="drawer-enter absolute inset-y-0 left-0 w-[min(86vw,300px)] bg-ink shadow-lift"
          >
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close navigation"
              className="absolute right-3 top-5 grid size-9 place-items-center rounded-lg text-white/70 hover:bg-ink-2 hover:text-white"
            >
              <X aria-hidden className="size-5" />
            </button>
            <SidebarContent onNavigate={() => setDrawerOpen(false)} />
          </div>
        </div>
      )}

      <div className={cn('transition-[padding] duration-[260ms] ease-[var(--ease-out)]', !sidebarHidden && 'lg:pl-[264px]')}>
        <TopBar
          menuButtonRef={menuButtonRef}
          onOpenMenu={() => setDrawerOpen(true)}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          sidebarHidden={sidebarHidden}
          onToggleSidebar={toggleSidebar}
        />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1280px] px-4 pb-24 pt-6 outline-none sm:px-6 lg:px-10 lg:pt-8">
          {state.status === 'loading' && <PageSkeleton />}
          {state.status === 'error' && (
            <EmptyState
              icon={TriangleExclamationPoint}
              title="The question content could not be loaded"
              action={
                <Button variant="primary" icon={RefreshCw} onClick={reload}>
                  Try again
                </Button>
              }
            >
              {state.message}
            </EmptyState>
          )}
          {state.status === 'ready' && (
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          )}
        </main>
      </div>

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
