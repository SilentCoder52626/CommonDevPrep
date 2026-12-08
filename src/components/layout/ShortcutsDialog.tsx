import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Kbd } from '@/components/common/Feedback';

const groups: Array<{ title: string; items: Array<[string[], string]> }> = [
  {
    title: 'Everywhere',
    items: [
      [['⌘ / Ctrl', 'K'], 'Search'],
      [['/'], 'Search'],
      [['?'], 'Show this list'],
      [['['], 'Show / hide sidebar (desktop)'],
      [['Esc'], 'Close dialog or navigation'],
    ],
  },
  {
    title: 'Reading',
    items: [
      [['←'], 'Previous question'],
      [['→'], 'Next question'],
      [['B'], 'Bookmark / remove bookmark'],
      [['C'], 'Mark completed'],
      [['D'], 'Mark difficult'],
      [['N'], 'Edit personal note'],
    ],
  },
  {
    title: 'Practice',
    items: [
      [['Space'], 'Reveal / hide answer'],
      [['1'], 'Rate: Got it'],
      [['2'], 'Rate: Needs revision'],
      [['3'], 'Rate: Difficult'],
      [['←', '→'], 'Previous / next question'],
      [['R'], 'Random question in session'],
      [['B'], 'Bookmark'],
    ],
  },
  {
    title: 'Quizzes',
    items: [
      [['1', '–', '4'], 'Choose a multiple-choice option'],
      [['Enter'], 'Check answer, then next question'],
      [['←', '→'], 'Previous / next question'],
      [['Space'], 'Timed mode: finish answering'],
      [['P'], 'Timed mode: pause / resume'],
    ],
  },
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-labelledby="shortcuts-title"
      className="m-auto w-[min(94vw,34rem)] rounded-2xl border border-line bg-surface p-0 text-fg shadow-lift"
    >
      <div className="flex items-center justify-between border-b border-line px-6 py-4">
        <h2 id="shortcuts-title" className="text-[17px] font-semibold title-snug">
          Keyboard shortcuts
        </h2>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-surface-2">
          <X aria-hidden className="size-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 gap-6 px-6 py-5 sm:grid-cols-2">
        {groups.map((g) => (
          <section key={g.title}>
            <h3 className="mb-2 text-[13px] font-semibold text-fg-muted">{g.title}</h3>
            <dl className="grid grid-cols-1 gap-1.5 sm:grid-cols-1">
              {g.items.map(([keys, label]) => (
                <div key={label + keys.join()} className="flex items-center justify-between gap-4 text-[14px]">
                  <dt className="text-fg">{label}</dt>
                  <dd className="flex gap-1">
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="border-t border-line px-6 py-3 text-[13px] text-fg-muted">Shortcuts are paused while you type in a field.</p>
    </dialog>
  );
}
