import type { Element, ElementContent, Root, RootContent } from 'hast';
import { common } from 'lowlight';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import powershell from 'highlight.js/lib/languages/powershell';
import http from 'highlight.js/lib/languages/http';
import dos from 'highlight.js/lib/languages/dos';
import { slugify } from '@/utils/text';

/** Grammars for every fence language used in the Markdown sources (common set + extras). */
export const highlightLanguages = { ...common, dockerfile, powershell, http, dos };
export const highlightAliases = { dos: ['bat', 'cmd'], plaintext: ['text', 'txt'], csharp: ['cs', 'c#'] };

export function textOf(node: Root | RootContent | ElementContent): string {
  if (node.type === 'text') return node.value;
  if ('children' in node) return (node.children as Array<RootContent>).map(textOf).join('');
  return '';
}

/** Adds stable, de-duplicated `id`s to h2–h4 so the page can build a table of contents. */
export function rehypeHeadingIds() {
  return (tree: Root) => {
    const seen = new Map<string, number>();
    const visit = (node: Root | RootContent) => {
      if (node.type === 'element' && /^h[2-4]$/.test(node.tagName)) {
        const base = slugify(textOf(node)) || 'section';
        const count = seen.get(base) ?? 0;
        seen.set(base, count + 1);
        (node as Element).properties = { ...(node as Element).properties, id: count ? `${base}-${count}` : base };
      }
      if ('children' in node) (node.children as RootContent[]).forEach(visit);
    };
    visit(tree);
  };
}
