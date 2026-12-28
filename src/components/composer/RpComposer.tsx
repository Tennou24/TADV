import { FormEvent, KeyboardEvent, ReactNode, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronUp,
  Circle,
  ListPlus,
  Send,
  Settings2,
  Sparkles,
  UsersRound,
  X,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { IconButton } from '../ui/AppUI';

export interface ComposerTarget {
  id: string;
  label: string;
}

interface RpComposerProps {
  targetOptions: ComposerTarget[];
  targetId: string;
  onTargetChange: (id: string) => void;
  llmReady: boolean;
  llmBusy: boolean;
  profileLabel: string;
  onOpenNarratorSettings: () => void;
  onSend: (text: string, targetId: string) => void;
  onRegenerate?: () => void;
  onContinue?: () => void;
  canRegenerate?: boolean;
  children?: ReactNode;
  contextAvailable?: boolean;
}

export function RpComposer({
  targetOptions,
  targetId,
  onTargetChange,
  llmReady,
  llmBusy,
  profileLabel,
  onOpenNarratorSettings,
  onSend,
  onRegenerate,
  onContinue,
  canRegenerate = false,
  children,
  contextAvailable = false,
}: RpComposerProps) {
  const [text, setText] = useState('');
  const [actionsOpen, setActionsOpen] = useState(false);
  const [targetOpen, setTargetOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const target = targetOptions.find((option) => option.id === targetId) ?? targetOptions[0];

  useEffect(() => {
    const area = textareaRef.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(116, Math.max(44, area.scrollHeight))}px`;
  }, [text]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || llmBusy || !llmReady) return;
    onSend(cleaned, target?.id ?? 'all');
    setText('');
    setTargetOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <section aria-label="Roleplay composer" className="relative shrink-0 border-t border-white/[0.07] bg-[#0e131b]/95 px-2.5 pt-1.5 backdrop-blur-xl">
      <div className="mb-1 flex items-center justify-between gap-2">
        {llmReady ? (
          <button
            type="button"
            onClick={onOpenNarratorSettings}
            className="pressable inline-flex h-6 min-w-0 items-center gap-1.5 rounded-full border border-emerald-400/15 bg-emerald-400/[0.06] px-2 text-left text-[10px] font-semibold text-emerald-200/90"
            title={`Connected AI model: ${profileLabel}`}
          >
            <Circle size={6} className="shrink-0 fill-emerald-400 text-emerald-400" />
            <span className="truncate">{profileLabel}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onOpenNarratorSettings}
            className="pressable flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-full border border-amber-300/25 bg-amber-300/[0.08] px-2 text-left text-[10px] font-semibold text-amber-200"
          >
            <AlertCircle size={11} className="shrink-0" />
            <span className="truncate">Connect AI Narrator</span>
            <Settings2 size={11} className="ml-auto shrink-0 opacity-75" />
          </button>
        )}

        <div className="flex shrink-0 items-center gap-1">
          {llmReady && canRegenerate && onRegenerate && (
            <button
              type="button"
              disabled={llmBusy}
              onClick={onRegenerate}
              className="pressable h-6 rounded-full px-2 text-[10px] font-bold text-slate-400 hover:bg-white/[0.04] disabled:opacity-40"
              title="Regenerate last reply"
            >
              Retry
            </button>
          )}
          {llmReady && canRegenerate && onContinue && (
            <button
              type="button"
              disabled={llmBusy}
              onClick={onContinue}
              className="pressable h-6 rounded-full px-2 text-[10px] font-bold text-slate-400 hover:bg-white/[0.04] disabled:opacity-40"
              title="Continue narration"
            >
              Continue
            </button>
          )}
          {contextAvailable && (
            <button
              type="button"
              onClick={() => setActionsOpen((open) => !open)}
              aria-expanded={actionsOpen}
              className={cn(
                'pressable flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-[10px] font-bold',
                actionsOpen ? 'bg-amber-200/[0.1] text-amber-200' : 'text-slate-400 hover:bg-white/[0.04]',
              )}
            >
              <ListPlus size={12} />
              Actions
              <ChevronUp size={11} className={cn('transition-transform', !actionsOpen && 'rotate-180')} />
            </button>
          )}
        </div>
      </div>

      {actionsOpen && children}

      <form onSubmit={submit} className="relative flex items-end gap-1.5 pb-1.5 pt-0.5">
        {targetOpen && (
          <div className="dialog-enter absolute bottom-[54px] left-0 z-30 w-60 overflow-hidden rounded-2xl border border-white/10 bg-[#181e28] p-1.5 shadow-2xl" role="listbox" aria-label="Roleplay target">
            <div className="flex items-center justify-between px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-widest text-slate-400">
              Speak or act toward
              <IconButton label="Close target picker" size="sm" onClick={() => setTargetOpen(false)} className="h-6 w-6 border-transparent">
                <X size={12} />
              </IconButton>
            </div>
            {targetOptions.map((option) => (
              <button
                type="button"
                role="option"
                aria-selected={target?.id === option.id}
                key={option.id}
                onClick={() => {
                  onTargetChange(option.id);
                  setTargetOpen(false);
                }}
                className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-xs font-semibold text-slate-200 hover:bg-white/[0.06]"
              >
                <UsersRound size={14} className="text-slate-500" />
                <span className="flex-1 truncate">{option.label}</span>
                {target?.id === option.id && <Check size={14} className="text-amber-200" />}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setTargetOpen((open) => !open)}
          className="pressable flex h-11 max-w-[74px] shrink-0 items-center justify-center gap-0.5 rounded-xl border border-indigo-300/20 bg-indigo-300/[0.08] px-2 text-[11px] font-bold text-indigo-100"
          title="Choose roleplay target"
        >
          <span className="truncate">{target?.label ?? 'All'}</span>
          <ChevronUp size={10} className="shrink-0" />
        </button>
        <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-white/10 bg-black/30 focus-within:border-amber-200/40">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            disabled={llmBusy}
            rows={1}
            aria-label="Roleplay message"
            placeholder={llmBusy ? 'Narrator is writing…' : llmReady ? 'Say or do…' : 'Connect AI above…'}
            className="block max-h-[116px] min-h-[44px] w-full resize-none bg-transparent px-3 py-2.5 text-[13.5px] leading-[22px] text-slate-100 [field-sizing:content] placeholder:truncate placeholder:text-slate-500 focus:outline-none disabled:opacity-50"
          />
        </div>
        <button
          type="submit"
          aria-label="Send roleplay message"
          title={!llmReady ? 'Connect an AI Narrator first' : 'Send message'}
          disabled={!text.trim() || llmBusy || !llmReady}
          className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-200/35 bg-gradient-to-b from-[#e4be78] to-[#c99a50] text-[#1b140a] shadow-[0_4px_18px_rgba(193,143,67,0.18)] disabled:opacity-25"
        >
          {llmBusy ? <Sparkles size={17} className="animate-pulse" /> : <Send size={17} />}
        </button>
      </form>
    </section>
  );
}
