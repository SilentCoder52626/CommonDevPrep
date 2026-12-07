import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, Copy } from 'lucide-react';
import { useToast } from '@/components/common/Toast';
import { useSettings } from '@/hooks/useStores';

const LANGUAGE_NAMES: Record<string, string> = {
  csharp: 'C#',
  sql: 'SQL',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  json: 'JSON',
  bash: 'Bash',
  xml: 'XML',
  html: 'HTML',
  http: 'HTTP',
  bat: 'Batch',
  dos: 'Batch',
  yaml: 'YAML',
  powershell: 'PowerShell',
  dockerfile: 'Dockerfile',
  text: 'Text',
};

const COLLAPSE_AFTER_LINES = 28;

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}

export function CodeBlock({ language, code, children }: { language: string | null; code: string; children: ReactNode }) {
  const settings = useSettings();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const lineCount = code.replace(/\n$/, '').split('\n').length;
  const collapsible = settings.collapseLongCode && lineCount > COLLAPSE_AFTER_LINES;
  const [expanded, setExpanded] = useState(false);
  const collapsed = collapsible && !expanded;
  const name = language ? (LANGUAGE_NAMES[language] ?? language) : 'Code';

  const onCopy = async () => {
    try {
      await copyText(code.replace(/\n$/, ''));
      setCopied(true);
      toast.show(`${name} code copied`);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.show('Copy failed — select the code and copy it manually', 'error');
    }
  };

  return (
    <div className="code-block not-prose" data-collapsed={collapsed}>
      <div className="code-bar flex h-9 items-center justify-between gap-2 pl-4 pr-1.5 text-[12px]">
        <span className="font-medium">
          {name}
          <span className="ml-2 opacity-70">{lineCount} lines</span>
        </span>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 font-medium transition-colors hover:bg-[color-mix(in_srgb,var(--code-fg)_10%,transparent)] hover:text-[var(--code-fg)]"
          aria-label={copied ? 'Copied' : `Copy ${name} code`}
        >
          {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="code-scroll">
        <pre tabIndex={0} aria-label={`${name} code example`}>{children}</pre>
      </div>
      {collapsible && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          className="flex w-full items-center justify-center gap-1.5 border-t border-[var(--code-border)] bg-[var(--code-bar)] py-2 text-[12px] font-medium text-[var(--code-muted)] hover:text-[var(--code-fg)]"
        >
          <ChevronDown aria-hidden className={`size-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          {expanded ? 'Collapse code' : `Show all ${lineCount} lines`}
        </button>
      )}
    </div>
  );
}
