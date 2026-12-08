import { useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Bookmark,
  ChartColumn,
  ChevronDown,
  LayoutDashboard,
  Library,
  Settings,
  Target,
  TriangleExclamationPoint,
  type LucideIcon,
} from 'lucide-react';
import { useContentState } from '@/app/ContentProvider';
import { useProgressState } from '@/hooks/useStores';
import { overview, partStats } from '@/services/progress/statistics';
import { cn } from '@/utils/cn';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  count?: number;
}

export function Logo({ tone = 'dark', compact = false }: { tone?: 'dark' | 'light'; compact?: boolean }) {
  return (
    <div className="flex items-center gap-3 px-2">
      <svg viewBox="0 0 32 32" className={compact ? 'size-7 shrink-0' : 'size-8 shrink-0'} aria-hidden>
        <rect width="32" height="32" rx="8" fill={tone === 'dark' ? '#1A2539' : '#111A2B'} />
        <path d="M9 9h5.5c4.4 0 7.5 2.9 7.5 7s-3.1 7-7.5 7H9z" fill="none" stroke="#7FC4DC" strokeWidth="2.6" />
        <circle cx="23.5" cy="23" r="2" fill="#7FC4DC" />
      </svg>
      <div className="leading-tight">
        <p className={tone === 'dark' ? 'text-[15px] font-semibold tracking-[-0.01em] text-white' : 'text-[15px] font-semibold tracking-[-0.01em] text-fg'}>DevPrep</p>
        {!compact && <p className="text-[12px] text-white/55">.NET & React interviews</p>}
      </div>
    </div>
  );
}

function NavRow({ item, onNavigate }: { item: NavItem; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'group flex h-10 items-center gap-3 rounded-[10px] px-3 text-[14px] transition-colors duration-150',
          isActive ? 'bg-ink-3 text-white' : 'text-white/70 hover:bg-ink-2 hover:text-white',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon aria-hidden className={cn('size-[18px] shrink-0', isActive ? 'text-accent-soft' : 'text-white/55 group-hover:text-white/80')} />
          <span className="flex-1 truncate">{item.label}</span>
          {item.count !== undefined && item.count > 0 && (
            <span className="rounded-md bg-white/8 px-1.5 text-[12px] tabular-nums text-white/70">{item.count}</span>
          )}
        </>
      )}
    </NavLink>
  );
}

export function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { state } = useContentState();
  const progress = useProgressState();
  const location = useLocation();
  const [partsOpen, setPartsOpen] = useState(true);

  const index = state.status === 'ready' ? state.index : null;
  const stats = useMemo(() => (index ? overview(index, progress) : null), [index, progress]);
  const parts = useMemo(() => (index ? partStats(index, progress) : []), [index, progress]);
  const activePartId = useMemo(() => {
    if (!index) return undefined;
    const m = location.pathname.match(/^\/(?:parts|read)\/([^/]+)/);
    if (!m) return undefined;
    return index.partById.has(m[1]) ? m[1] : index.byId.get(m[1])?.partId;
  }, [index, location.pathname]);

  const primary: NavItem[] = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/practice', label: 'Practice mode', icon: Target },
    { to: '/bookmarks', label: 'Bookmarks', icon: Bookmark, count: stats?.bookmarked },
    { to: '/review', label: 'Difficult questions', icon: TriangleExclamationPoint, count: stats ? stats.difficult + stats.revision : undefined },
    { to: '/progress', label: 'Progress', icon: ChartColumn },
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="px-3 pt-5 pb-6">
        <Logo />
      </div>

      <nav aria-label="Main" className="scroll-ink flex-1 overflow-y-auto px-3 pb-4">
        <ul className="space-y-0.5">
          <li>
            <NavRow item={primary[0]} onNavigate={onNavigate} />
          </li>
          <li>
            <div className="flex items-center">
              <div className="flex-1">
                <NavRow item={{ to: '/parts', label: 'All topics', icon: Library, end: true }} onNavigate={onNavigate} />
              </div>
              <button
                type="button"
                onClick={() => setPartsOpen((o) => !o)}
                aria-expanded={partsOpen}
                aria-controls="sidebar-parts"
                aria-label={partsOpen ? 'Collapse Parts list' : 'Expand Parts list'}
                className="ml-1 grid size-8 place-items-center rounded-lg text-white/55 hover:bg-ink-2 hover:text-white"
              >
                <ChevronDown aria-hidden className={cn('size-4 transition-transform duration-200', !partsOpen && '-rotate-90')} />
              </button>
            </div>
            {partsOpen && (
              <ul id="sidebar-parts" className="mt-0.5 mb-2 space-y-px border-l border-ink-line pl-2.5 ml-[22px]">
                {parts.map(({ part, percent }) => (
                  <li key={part.id}>
                    <NavLink
                      to={`/parts/${part.id}`}
                      onClick={onNavigate}
                      className={() =>
                        cn(
                          'flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] leading-snug transition-colors',
                          activePartId === part.id ? 'bg-ink-2 text-white' : 'text-white/60 hover:bg-ink-2/70 hover:text-white',
                        )
                      }
                      aria-current={activePartId === part.id ? 'page' : undefined}
                      title={`Part ${part.number}: ${part.title}`}
                    >
                      <span className="w-5 shrink-0 text-right font-mono text-[12px] tabular-nums text-white/40">{part.number}</span>
                      <span className="flex-1 truncate">{part.title}</span>
                      <span className="text-[11px] tabular-nums text-white/40" aria-label={`${percent}% complete`}>
                        {percent}%
                      </span>
                    </NavLink>
                  </li>
                ))}
                {!index && Array.from({ length: 6 }, (_, i) => <li key={i} className="mx-2.5 my-2 h-3 rounded bg-ink-2" />)}
              </ul>
            )}
          </li>
          {primary.slice(1).map((item) => (
            <li key={item.to}>
              <NavRow item={item} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t border-ink-line px-3 py-3">
        <NavRow item={{ to: '/settings', label: 'Settings', icon: Settings }} onNavigate={onNavigate} />
        {stats && (
          <div className="mt-3 px-3 pb-1">
            <div className="flex items-baseline justify-between text-[12px] text-white/55">
              <span>Overall</span>
              <span className="tabular-nums text-white/80">
                {stats.completed} / {stats.total}
              </span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-ink-3" aria-hidden>
              <div className="h-full rounded-full bg-accent-soft transition-[width] duration-500" style={{ width: `${stats.percent}%` }} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
