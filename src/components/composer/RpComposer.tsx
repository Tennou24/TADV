import { FormEvent, KeyboardEvent, ReactNode, useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronUp,
  Circle,
  CloudOff,
  ListPlus,
  Send,
  Sparkles,
  UsersRound,
  X,
  Zap,
} from 'lucide-react';
import { PlayMode } from '../../types/game';
import { cn } from '../../lib/utils';
import { IconButton } from '../ui/AppUI';

export interface ComposerTarget {
  id: string;
  label: string;
}

interface RpComposerProps {
  playMode: PlayMode;
  onPlayModeChange: (mode: PlayMode) => void;
  targetOptions: ComposerTarget[];
  targetId: string;
  onTargetChange: (id: string) => void;
  llmReady: boolean;
  llmBusy: boolean;
  profileLabel: string;
  onSend: (text: string, targetId: string) => void;
  children?: ReactNode;
  contextAvailable?: boolean;
}

export function RpComposer({
  playMode,
  onPlayModeChange,
  targetOptions,
  targetId,
  onTargetChange,
  llmReady,
  llmBusy,
  profileLabel,
  onSend,
  children,
  contextAvailable = false,
}: RpComposerProps) {
  const [text, setText] = useState('');
  const [actionsOpen, setActionsOpen] = useState(true);
  const [targetOpen, setTargetOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const target = targetOptions.find((option) => option.id === targetId) ?? targetOptions[0];

  useEffect(() => {
    const area = textareaRef.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(104, Math.max(42, area.scrollHeight))}px`;
  }, [text]);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || llmBusy) return;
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
    <section aria-label="Roleplay composer" className="relative shrink-0 border-t border-white/[0.07] bg-[#0e131b]/95 px-3 pt-2 backdrop-blur-xl">
      <div className="mb-2 flex h-7 items-center gap-2">
        <div className="flex rounded-lg border border-white/[0.07] bg-black/20 p-0.5">
          <button type="button" onClick={() => onPlayModeChange('terse')} aria-pressed={playMode === 'terse'} className={cn('pressable flex h-6 items-center gap-1 rounded-md px-2 text-[9px] font-extrabold', playMode === 'terse' ? 'bg-white/[0.09] text-slate-200' : 'text-slate-600')}><Zap size={10} />Terse</button>
          <button type="button" onClick={() => onPlayModeChange('narrative')} aria-pressed={playMode === 'narrative'} className={cn('pressable flex h-6 items-center gap-1 rounded-md px-2 text-[9px] font-extrabold', playMode === 'narrative' ? 'bg-indigo-400/15 text-indigo-200' : 'text-slate-600')}><BookOpen size={10} />Narrative</button>
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-1 truncate text-[9px] font-semibold text-slate-600" title={llmReady ? profileLabel : 'Offline mode'}>
          {llmReady ? <Circle size={7} className="shrink-0 fill-emerald-400 text-emerald-400" /> : <CloudOff size={11} className="shrink-0" />}
          <span className="truncate">{llmReady ? profileLabel : 'Offline · saved locally'}</span>
        </div>
        {contextAvailable && (
          <button type="button" onClick={() => setActionsOpen((open) => !open)} aria-expanded={actionsOpen} className={cn('pressable flex h-7 items-center gap-1 rounded-lg px-2 text-[9px] font-bold', actionsOpen ? 'text-amber-200/75' : 'text-slate-500 hover:bg-white/[0.04]')}>
            <ListPlus size={12} />Actions<ChevronUp size={11} className={cn('transition-transform', !actionsOpen && 'rotate-180')} />
          </button>
        )}
      </div>

      {actionsOpen && children}

      <form onSubmit={submit} className="relative flex items-end gap-2 py-1.5">
        {targetOpen && (
          <div className="dialog-enter absolute bottom-[62px] left-0 z-30 w-56 overflow-hidden rounded-2xl border border-white/10 bg-[#181e28] p-1.5 shadow-2xl" role="listbox" aria-label="Roleplay target">
            <div className="flex items-center justify-between px-2 py-1.5 text-[9px] font-extrabold uppercase tracking-widest text-slate-500">Speak or act toward<IconButton label="Close target picker" size="sm" onClick={() => setTargetOpen(false)} className="h-6 w-6 border-transparent"><X size={12} /></IconButton></div>
            {targetOptions.map((option) => (
              <button type="button" role="option" aria-selected={target?.id === option.id} key={option.id} onClick={() => { onTargetChange(option.id); setTargetOpen(false); }} className="flex min-h-10 w-full items-center gap-2 rounded-xl px-2.5 text-left text-xs font-semibold text-slate-300 hover:bg-white/[0.06]">
                <UsersRound size={14} className="text-slate-600" /><span className="flex-1">{option.label}</span>{target?.id === option.id && <Check size={14} className="text-amber-200" />}
              </button>
            ))}
          </div>
        )}
        <button type="button" onClick={() => setTargetOpen((open) => !open)} className="pressable mb-0.5 flex h-11 max-w-[76px] shrink-0 items-center justify-center gap-1 rounded-xl border border-indigo-300/15 bg-indigo-300/[0.065] px-2 text-[10px] font-bold text-indigo-200" title="Choose roleplay target">
          <span className="truncate">{target?.label ?? 'All'}</span><ChevronUp size={10} />
        </button>
        <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-white/10 bg-black/25 focus-within:border-amber-200/35">
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            disabled={llmBusy}
            rows={1}
            aria-label="Roleplay message"
            placeholder={llmBusy ? 'The narrator is responding…' : playMode === 'narrative' ? 'What do you say or do?' : 'Describe an action or leave a note…'}
            className="block max-h-[104px] min-h-[42px] w-full resize-none bg-transparent px-3 py-3 text-[13px] leading-5 text-slate-100 placeholder:text-slate-600 focus:outline-none disabled:opacity-50"
          />
        </div>
        <button type="submit" aria-label="Send roleplay message" disabled={!text.trim() || llmBusy} className="pressable mb-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-200/30 bg-gradient-to-b from-[#e2ba74] to-[#c99a50] text-[#1b140a] shadow-[0_4px_18px_rgba(193,143,67,0.15)] disabled:opacity-25">
          {llmBusy ? <Sparkles size={18} className="animate-pulse" /> : <Send size={18} />}
        </button>
      </form>
    </section>
  );
}
