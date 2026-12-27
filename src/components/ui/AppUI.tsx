import {
  ButtonHTMLAttributes,
  ReactNode,
  useEffect,
  useId,
  useRef,
} from 'react';
import { AlertTriangle, Check, ChevronRight, LoaderCircle, X } from 'lucide-react';
import { cn, percent } from '../../lib/utils';

export function IconButton({
  label,
  children,
  className,
  size = 'md',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  size?: 'sm' | 'md';
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'pressable inline-flex shrink-0 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.045] text-slate-300 hover:border-white/20 hover:bg-white/[0.09] hover:text-white disabled:pointer-events-none disabled:opacity-35',
        size === 'md' ? 'h-11 w-11' : 'h-9 w-9 rounded-lg',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function ResourceBar({
  label,
  value,
  max,
  tone,
  compact = false,
}: {
  label: string;
  value: number;
  max: number;
  tone: 'hp' | 'mp' | 'xp';
  compact?: boolean;
}) {
  const colors = {
    hp: 'from-rose-500 to-orange-400',
    mp: 'from-sky-500 to-indigo-400',
    xp: 'from-amber-500 to-yellow-300',
  };
  return (
    <div className="min-w-0 flex-1 overflow-hidden" aria-label={`${label} ${value} of ${max}`}>
      <div className={cn('flex min-w-0 items-baseline justify-between gap-1.5', compact ? 'mb-0.5' : 'mb-1')}>
        <span className="min-w-0 truncate text-[9.5px] font-extrabold uppercase tracking-[0.08em] text-slate-400">{label}</span>
        <span className="shrink-0 font-mono text-[9.5px] font-semibold tabular-nums text-slate-300">
          {value}<span className="text-slate-600">/{max}</span>
        </span>
      </div>
      <div className={cn('overflow-hidden rounded-full bg-black/45 ring-1 ring-inset ring-white/[0.06]', compact ? 'h-1' : 'h-1.5')}>
        <div
          className={cn('h-full rounded-full bg-gradient-to-r transition-[width] duration-500', colors[tone])}
          style={{ width: `${percent(value, max)}%` }}
        />
      </div>
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode;
  tone?: 'neutral' | 'gold' | 'green' | 'red' | 'blue' | 'purple';
  className?: string;
}) {
  const tones = {
    neutral: 'border-white/10 bg-white/[0.05] text-slate-300',
    gold: 'border-amber-300/25 bg-amber-300/10 text-amber-200',
    green: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
    red: 'border-rose-400/25 bg-rose-400/10 text-rose-300',
    blue: 'border-sky-400/25 bg-sky-400/10 text-sky-300',
    purple: 'border-violet-400/25 bg-violet-400/10 text-violet-300',
  };
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold leading-4', tones[tone], className)}>
      {children}
    </span>
  );
}

export function SectionTitle({
  eyebrow,
  title,
  action,
}: {
  eyebrow?: string;
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div>
        {eyebrow && <div className="mb-1 text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-200/60">{eyebrow}</div>}
        <h3 className="text-sm font-bold text-slate-100">{title}</h3>
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="surface-subtle flex flex-col items-center rounded-2xl px-6 py-9 text-center">
      {icon && <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-amber-200/15 bg-amber-200/[0.06] text-amber-200/80">{icon}</div>}
      <h3 className="text-sm font-bold text-slate-200">{title}</h3>
      <p className="mt-1.5 max-w-xs text-xs leading-5 text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ActionButton({
  children,
  variant = 'secondary',
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}) {
  const variants = {
    primary: 'border-amber-200/30 bg-gradient-to-b from-[#e2ba74] to-[#c99a50] text-[#19130b] shadow-[0_5px_18px_rgba(193,143,67,0.16)] hover:brightness-110',
    secondary: 'border-white/10 bg-white/[0.055] text-slate-200 hover:border-white/20 hover:bg-white/[0.09]',
    ghost: 'border-transparent bg-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
    danger: 'border-rose-400/25 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20',
  };
  return (
    <button
      type="button"
      className={cn(
        'pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold disabled:pointer-events-none disabled:opacity-35',
        variants[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

const dialogStack: symbol[] = [];

function useDialogKeyboard(onClose: () => void) {
  const panelRef = useRef<HTMLDivElement>(null);
  const dialogIdRef = useRef(Symbol('dialog'));
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const dialogId = dialogIdRef.current;
    dialogStack.push(dialogId);
    const previous = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusable = panel?.querySelector<HTMLElement>('button:not(:disabled), input, textarea, select, [tabindex="0"]');
    focusable?.focus();
    const handler = (event: KeyboardEvent) => {
      if (dialogStack.at(-1) !== dialogId) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      }
      if (event.key === 'Tab' && panel) {
        const items = Array.from(panel.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]'));
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handler);
    return () => {
      document.removeEventListener('keydown', handler);
      const index = dialogStack.lastIndexOf(dialogId);
      if (index >= 0) dialogStack.splice(index, 1);
      previous?.focus();
    };
  }, []);
  return panelRef;
}

export function BottomSheet({
  title,
  subtitle,
  onClose,
  children,
  headerAside,
  tall = false,
  zIndex,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  headerAside?: ReactNode;
  tall?: boolean;
  zIndex?: number;
}) {
  const titleId = useId();
  const panelRef = useDialogKeyboard(onClose);
  return (
    <div className="fixed inset-0 z-40 mx-auto flex w-full max-w-[480px] items-end justify-center bg-black/70 backdrop-blur-[3px]" style={zIndex === undefined ? undefined : { zIndex }} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn('sheet-enter flex w-full flex-col overflow-hidden rounded-t-[26px] border-x border-t border-white/10 bg-[#11161f] shadow-[0_-24px_80px_rgba(0,0,0,0.55)]', tall ? 'h-[92dvh]' : 'max-h-[88dvh]')}
      >
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-white/15" />
        <header className="flex shrink-0 items-center gap-3 border-b border-white/[0.07] px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="truncate font-serif text-[21px] font-semibold tracking-tight text-slate-50">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{subtitle}</p>}
          </div>
          {headerAside}
          <IconButton label="Close panel" onClick={onClose}><X size={19} /></IconButton>
        </header>
        <div className="pb-safe min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
  danger = false,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  danger?: boolean;
}) {
  const titleId = useId();
  const panelRef = useDialogKeyboard(onClose);
  return (
    <div className="fixed inset-0 z-[70] mx-auto flex w-full max-w-[480px] items-center justify-center bg-black/80 p-5 backdrop-blur-sm" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panelRef} role="alertdialog" aria-modal="true" aria-labelledby={titleId} className="dialog-enter surface w-full rounded-3xl p-5 shadow-2xl">
        <div className={cn('mb-4 flex h-11 w-11 items-center justify-center rounded-2xl border', danger ? 'border-rose-400/20 bg-rose-500/10 text-rose-300' : 'border-amber-300/20 bg-amber-300/10 text-amber-200')}>
          <AlertTriangle size={21} />
        </div>
        <h2 id={titleId} className="font-serif text-xl font-semibold text-white">{title}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-400">{description}</p>
        <div className="mt-6 flex gap-2">
          <ActionButton className="flex-1" onClick={onClose}>Cancel</ActionButton>
          <ActionButton variant={danger ? 'danger' : 'primary'} className="flex-1" onClick={() => { onConfirm(); onClose(); }}>{confirmLabel}</ActionButton>
        </div>
      </div>
    </div>
  );
}

export function SaveIndicator({ status }: { status: 'saving' | 'saved' | 'error' }) {
  if (status === 'saving') return <span className="saving-pulse inline-flex items-center gap-1 text-[9px] font-semibold text-slate-500"><LoaderCircle size={10} className="animate-spin" /> Saving</span>;
  if (status === 'error') return <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-rose-300"><AlertTriangle size={10} /> Save failed</span>;
  return <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-slate-600"><Check size={10} /> Saved locally</span>;
}

export function TextRow({ label, value, onClick }: { label: string; value: string; onClick?: () => void }) {
  const content = <><span className="text-xs text-slate-400">{label}</span><span className="flex items-center gap-1 text-xs font-semibold text-slate-200">{value}{onClick && <ChevronRight size={14} className="text-slate-600" />}</span></>;
  return onClick ? <button type="button" onClick={onClick} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">{content}</button> : <div className="flex min-h-11 items-center justify-between gap-3">{content}</div>;
}
