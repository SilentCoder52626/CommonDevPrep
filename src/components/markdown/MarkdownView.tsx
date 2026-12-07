import { memo, type ComponentPropsWithoutRef } from 'react';
import ReactMarkdown, { type Components, type Options } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import type { Element } from 'hast';
import { CodeBlock } from './CodeBlock';
import { highlightAliases, highlightLanguages, rehypeHeadingIds, textOf } from './rehypePlugins';
import { cn } from '@/utils/cn';

/** Lead paragraphs that announce interview guidance get an accent marker. */
const INTERVIEW_LEAD =
  /^(important interview points?|interview (tips?|points?|follow-ups?|delivery|structure|answer)|senior (point|answer|perspective|nuance|guidance)|key (points?|insight|design points|implications)|pitfalls|common (mistakes|pitfalls)|model (answer|closing)|what interviewers|design (points|notes|decisions)|discussion points|why this)/i;

function isStrongOnly(node: Element | undefined): boolean {
  if (!node) return false;
  const meaningful = node.children.filter((c) => !(c.type === 'text' && c.value.trim() === ''));
  return meaningful.length === 1 && meaningful[0].type === 'element' && meaningful[0].tagName === 'strong';
}

const components: Components = {
  pre({ node, children }) {
    const codeEl = node?.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
    const classes = (codeEl?.properties?.className as string[] | undefined) ?? [];
    const lang = classes.find((c) => c.startsWith('language-'))?.slice('language-'.length) ?? null;
    return (
      <CodeBlock language={lang} code={codeEl ? textOf(codeEl) : ''}>
        {children}
      </CodeBlock>
    );
  },
  table({ children }) {
    return (
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Table">
        <table>{children}</table>
      </div>
    );
  },
  a({ href, children, ...rest }) {
    const external = !!href && /^https?:\/\//.test(href);
    return (
      <a href={href} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} {...rest}>
        {children}
      </a>
    );
  },
  p({ node, children, className, ...rest }: ComponentPropsWithoutRef<'p'> & { node?: Element }) {
    if (isStrongOnly(node)) {
      const lead = INTERVIEW_LEAD.test(textOf(node!).trim());
      return (
        <p className={cn(className, 'lead-para', lead && 'callout-lead')} {...rest}>
          {children}
        </p>
      );
    }
    return (
      <p className={className} {...rest}>
        {children}
      </p>
    );
  },
};

const remarkPlugins: Options['remarkPlugins'] = [remarkGfm];
const rehypePlugins: Options['rehypePlugins'] = [
  [rehypeHighlight, { languages: highlightLanguages, aliases: highlightAliases, detect: false }],
  rehypeHeadingIds,
];

/**
 * Renders trusted-but-untrusted-format Markdown safely: raw HTML in the source is NOT rendered
 * (react-markdown escapes it because rehype-raw is intentionally not used).
 */
export const MarkdownView = memo(function MarkdownView({ markdown, className }: { markdown: string; className?: string }) {
  return (
    <div className={cn('prose-dp', className)}>
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components}>
        {markdown}
      </ReactMarkdown>
    </div>
  );
});

export default MarkdownView;
