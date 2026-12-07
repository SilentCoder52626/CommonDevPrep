import { useEffect, useState, type RefObject } from 'react';
import { cn } from '@/utils/cn';

interface Heading {
  id: string;
  text: string;
  level: number;
}

/** Builds "On this page" links from the rendered answer's h2–h4 elements and highlights the visible one. */
export function TableOfContents({ containerRef, contentKey }: { containerRef: RefObject<HTMLElement | null>; contentKey: string }) {
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [activeId, setActiveId] = useState<string>();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const nodes = Array.from(container.querySelectorAll<HTMLElement>('.prose-dp h2[id], .prose-dp h3[id], .prose-dp h4[id]'));
    setHeadings(nodes.map((n) => ({ id: n.id, text: n.textContent ?? '', level: Number(n.tagName[1]) })));
    setActiveId(nodes[0]?.id);
    if (nodes.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveId(visible[0].target.id);
      },
      { rootMargin: '-96px 0px -65% 0px' },
    );
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [containerRef, contentKey]);

  if (headings.length < 2) return null;
  const minLevel = Math.min(...headings.map((h) => h.level));

  return (
    <nav aria-label="On this page" className="text-[13px]">
      <h2 className="mb-2 font-semibold text-fg">On this page</h2>
      <ul className="space-y-0.5 border-l border-line">
        {headings.map((h) => (
          <li key={h.id}>
            <a
              href={`#${h.id}`}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                history.replaceState(null, '', `#${h.id}`);
              }}
              className={cn(
                '-ml-px block border-l py-1 pr-2 leading-snug transition-colors',
                activeId === h.id ? 'border-accent text-accent' : 'border-transparent text-fg-muted hover:text-fg',
              )}
              style={{ paddingLeft: `${0.75 + (h.level - minLevel) * 0.75}rem` }}
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
