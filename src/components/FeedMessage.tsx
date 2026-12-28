import { useState } from 'react';
import {
  BookmarkPlus,
  ChartNoAxesColumnIncreasing,
  ChevronLeft,
  ChevronRight,
  Coins,
  Dices,
  MessageCircle,
  Pencil,
  ScrollText,
  ShieldAlert,
  Sparkles,
  Swords,
} from 'lucide-react';
import { FeedEntry, PortraitRef, SpeechStyle } from '../types/game';
import { cn } from '../lib/utils';
import { PortraitFrame } from './PortraitFrame';

interface FeedMessageProps {
  entry: FeedEntry;
  speechStyle: SpeechStyle;
  portraitOverrides: Record<string, PortraitRef>;
  playerId?: string;
  onInspectSpeaker?: (speakerId: string) => void;
  onSaveToCodex?: (entry: FeedEntry) => void;
  onInspectRequest?: (inspectorId: string) => void;
  onEditEntry?: (entryId: string, nextText: string) => void;
  onSwipeEntry?: (entryId: string, direction: 'prev' | 'next') => void;
}

const kindPresentation = {
  combat: { icon: Swords, color: 'text-rose-300', border: 'border-rose-400/20', bg: 'bg-rose-400/[0.055]' },
  dice: { icon: Dices, color: 'text-amber-200', border: 'border-amber-300/20', bg: 'bg-amber-300/[0.05]' },
  loot: { icon: Coins, color: 'text-emerald-300', border: 'border-emerald-400/20', bg: 'bg-emerald-400/[0.05]' },
  quest: { icon: ScrollText, color: 'text-sky-300', border: 'border-sky-400/20', bg: 'bg-sky-400/[0.05]' },
  warning: { icon: ShieldAlert, color: 'text-amber-200', border: 'border-amber-400/25', bg: 'bg-amber-400/[0.07]' },
  system: { icon: Sparkles, color: 'text-slate-300', border: 'border-white/10', bg: 'bg-white/[0.035]' },
} as const;

function EntryActions({ entry, canSaveCodex, onSaveToCodex, onInspectRequest, onStartEdit, onSwipeEntry }: Pick<FeedMessageProps, 'entry' | 'onSaveToCodex' | 'onInspectRequest' | 'onSwipeEntry'> & { canSaveCodex: boolean; onStartEdit?: () => void }) {
  const altCount = entry.alternatives?.length ?? 0;
  const altIdx = entry.activeAltIndex ?? 0;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {altCount > 1 && onSwipeEntry && (
        <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/10 bg-black/15 px-1 text-[9px] font-bold text-slate-400">
          <button type="button" onClick={() => onSwipeEntry(entry.id, 'prev')} className="p-0.5 hover:text-amber-200" aria-label="Previous version">
            <ChevronLeft size={11} />
          </button>
          <span className="font-mono">{altIdx + 1}/{altCount}</span>
          <button type="button" onClick={() => onSwipeEntry(entry.id, 'next')} className="p-0.5 hover:text-amber-200" aria-label="Next version">
            <ChevronRight size={11} />
          </button>
        </div>
      )}
      {onStartEdit && (
        <button type="button" onClick={onStartEdit} className="pressable inline-flex h-6 items-center gap-1 rounded-lg px-1.5 text-[9px] font-bold text-slate-600 hover:bg-white/[0.04] hover:text-amber-200" title="Edit message">
          <Pencil size={10} /> Edit
        </button>
      )}
      {canSaveCodex && onSaveToCodex && (
        <button type="button" onClick={() => onSaveToCodex(entry)} className="pressable inline-flex h-6 items-center gap-1 rounded-lg px-1.5 text-[9px] font-bold text-slate-600 hover:bg-white/[0.04] hover:text-amber-200" title={`Save “${entry.text.slice(0, 60)}” to Codex`}>
          <BookmarkPlus size={11} /> Codex
        </button>
      )}
      {entry.usagePill && (
        <button type="button" onClick={() => entry.inspectorId && onInspectRequest?.(entry.inspectorId)} className="pressable inline-flex h-7 items-center gap-1 rounded-lg px-2 font-mono text-[9px] text-emerald-300/55 hover:bg-emerald-300/[0.05] hover:text-emerald-300" title="Inspect request and cache usage">
          <ChartNoAxesColumnIncreasing size={11} />{entry.usagePill}
        </button>
      )}
    </div>
  );
}

function EntryPills({ pills }: { pills?: string[] }) {
  if (!pills?.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-1.5">
      {pills.map((pill, index) => <span key={`${pill}-${index}`} className="rounded-md border border-white/[0.08] bg-black/20 px-2 py-0.5 font-mono text-[9px] font-semibold text-slate-400">{pill}</span>)}
    </div>
  );
}

export function FeedMessage({
  entry,
  speechStyle,
  portraitOverrides,
  playerId,
  onInspectSpeaker,
  onSaveToCodex,
  onInspectRequest,
  onEditEntry,
  onSwipeEntry,
}: FeedMessageProps) {
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(entry.text);
  const speaker = entry.speaker;
  const isPlayer = speaker?.id === playerId;
  const canSaveCodex = entry.kind !== 'dice' && entry.kind !== 'system' && entry.text.trim().length > 0;
  const canEdit = Boolean(onEditEntry && (entry.kind === 'speech' || entry.kind === 'narration'));

  function saveEdit() {
    if (!onEditEntry || !editDraft.trim()) {
      setEditing(false);
      return;
    }
    onEditEntry(entry.id, editDraft.trim());
    setEditing(false);
  }

  if (speaker) {
    const miniEntity = {
      id: speaker.id,
      name: speaker.name,
      role: speaker.role,
      monogram: speaker.monogram,
      accentColor: speaker.accentColor,
      portraitId: speaker.portraitId,
      portraitFit: speaker.portraitFit,
    };
    const inline = speechStyle === 'inline_tag';
    const cardWidth = isPlayer
      ? inline ? 'w-[46px]' : 'w-[52px]'
      : inline ? 'w-[58px]' : 'w-[68px]';
    return (
      <article className={cn('message-enter relative py-2.5', isPlayer && 'pl-3')}>
        <div className={cn('flex items-start gap-2.5', isPlayer && 'flex-row-reverse')}>
          <button
            type="button"
            onClick={() => onInspectSpeaker?.(speaker.id)}
            className={cn('pressable mt-0.5 shrink-0 overflow-hidden rounded-xl shadow-md', cardWidth)}
            title={`Inspect ${speaker.name}`}
          >
            <PortraitFrame
              entity={miniEntity}
              overrides={portraitOverrides}
              variant="stage"
              className="no-role-pill rounded-xl border-white/15"
            />
          </button>
          <div className={cn('min-w-0 flex-1', isPlayer && 'text-right')}>
            <div className={cn('mb-1 flex flex-wrap items-center gap-1.5', isPlayer && 'justify-end')}>
              <button
                type="button"
                onClick={() => onInspectSpeaker?.(speaker.id)}
                className={cn(
                  'pressable inline-flex items-center gap-1.5 rounded-full text-left',
                  inline && 'border border-white/10 bg-white/[0.045] px-2 py-0.5',
                )}
                title={`Inspect ${speaker.name}`}
              >
                <span className={cn('text-[11px] font-extrabold', isPlayer ? 'text-amber-200' : 'text-slate-100')}>{isPlayer ? 'You' : speaker.name}</span>
                {!inline && <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-600">{speaker.role}</span>}
              </button>
              {speaker.emotion && <span className="text-[9px] font-semibold italic text-indigo-300/75">{speaker.emotion}</span>}
              {entry.targetLabel && entry.targetLabel !== 'All' && <span className="inline-flex items-center gap-1 text-[9px] text-slate-600"><MessageCircle size={9} />{entry.targetLabel}</span>}
            </div>
            {editing ? (
              <div className="space-y-1.5 text-left">
                <textarea
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  rows={2}
                  className="w-full rounded-xl border border-amber-200/30 bg-black/30 p-2 text-xs text-slate-100 focus:outline-none"
                />
                <div className="flex gap-1.5">
                  <button type="button" onClick={saveEdit} className="rounded-lg bg-amber-300/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">Save</button>
                  <button type="button" onClick={() => { setEditDraft(entry.text); setEditing(false); }} className="rounded-lg bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-300">Cancel</button>
                </div>
              </div>
            ) : entry.romaji ? (
              <div
                className="inline-block w-full rounded-2xl border px-3 py-2 text-left shadow-xs"
                style={{
                  background: 'var(--p-card, #FFFDF7)',
                  borderColor: 'var(--p-line, #E6D8C0)',
                  color: 'var(--p-ink, #3C3328)',
                }}
              >
                <div className="font-serif text-[14px] font-semibold leading-5">{entry.romaji}</div>
                <div className="my-1 border-t border-dashed" style={{ borderColor: 'var(--p-line, #D8C7AB)' }} />
                <div className="text-[11.5px] italic leading-4" style={{ color: 'var(--p-sub, #7E6F59)' }}>
                  {entry.text}
                </div>
              </div>
            ) : (
              <div className={cn('story-copy inline-block text-left', isPlayer ? 'rounded-2xl rounded-tr-sm border border-amber-200/12 bg-amber-200/[0.05] px-3 py-1.5 text-amber-50/90' : 'text-slate-200')}>
                {entry.text}
              </div>
            )}
            <div className={cn(isPlayer && 'text-right')}>
              <EntryPills pills={entry.pills?.filter((pill) => pill !== entry.targetLabel)} />
              <div className={cn('flex', isPlayer && 'justify-end')}>
                <EntryActions
                  entry={entry}
                  canSaveCodex={canSaveCodex}
                  onSaveToCodex={onSaveToCodex}
                  onInspectRequest={onInspectRequest}
                  onStartEdit={canEdit ? () => { setEditDraft(entry.text); setEditing(true); } : undefined}
                  onSwipeEntry={onSwipeEntry}
                />
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  }

  if (entry.kind === 'narration') {
    return (
      <article className="message-enter relative py-3 pl-3.5">
        <span className="absolute left-0 top-[1.25rem] h-1.5 w-1.5 rotate-45 border border-amber-200/45 bg-amber-200/15" />
        {editing ? (
          <div className="space-y-1.5">
            <textarea
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              rows={3}
              className="w-full rounded-xl border border-amber-200/30 bg-black/30 p-2 text-xs text-slate-100 focus:outline-none"
            />
            <div className="flex gap-1.5">
              <button type="button" onClick={saveEdit} className="rounded-lg bg-amber-300/20 px-2 py-0.5 text-[10px] font-bold text-amber-200">Save</button>
              <button type="button" onClick={() => { setEditDraft(entry.text); setEditing(false); }} className="rounded-lg bg-white/10 px-2 py-0.5 text-[10px] font-bold text-slate-300">Cancel</button>
            </div>
          </div>
        ) : (
          <div className="story-copy whitespace-pre-line text-[#d8d9dc]">{entry.text}</div>
        )}
        <EntryPills pills={entry.pills} />
        <EntryActions
          entry={entry}
          canSaveCodex={canSaveCodex}
          onSaveToCodex={onSaveToCodex}
          onInspectRequest={onInspectRequest}
          onStartEdit={canEdit ? () => { setEditDraft(entry.text); setEditing(true); } : undefined}
          onSwipeEntry={onSwipeEntry}
        />
      </article>
    );
  }

  const presentation = kindPresentation[entry.kind as keyof typeof kindPresentation] ?? kindPresentation.system;
  const Icon = presentation.icon;
  return (
    <article className={cn('message-enter my-2 rounded-2xl border px-3 py-2.5', presentation.border, presentation.bg)}>
      <div className="flex items-start gap-2.5">
        <Icon size={16} className={cn('mt-0.5 shrink-0', presentation.color)} />
        <div className="min-w-0 flex-1">
          <p className={cn('text-xs leading-5 text-slate-300', entry.kind === 'dice' && 'font-mono text-[11px] text-amber-100/90')}>{entry.text}</p>
          <EntryPills pills={entry.pills} />
          <EntryActions entry={entry} canSaveCodex={canSaveCodex} onSaveToCodex={onSaveToCodex} onInspectRequest={onInspectRequest} />
        </div>
      </div>
    </article>
  );
}
