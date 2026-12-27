import { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Compass,
  Edit3,
  LoaderCircle,
  MessageCircle,
  RotateCcw,
  Sparkles,
  Target,
  WandSparkles,
} from 'lucide-react';
import { PendingExpansionState, PendingLlmFailure } from '../../types/llm';
import { PortraitRef, WorldNode } from '../../types/game';
import { PortraitFrame } from '../PortraitFrame';
import { PortraitTargetInfo } from '../PortraitUploader';
import { ActionButton, BottomSheet } from '../ui/AppUI';

export function AmbientNpcDialog({ npc, portraitOverrides, onClose, onTalk, onTarget, onPhoto }: { npc: WorldNode['ambientNpcs'][number]; portraitOverrides: Record<string, PortraitRef>; onClose: () => void; onTalk: () => void; onTarget: () => void; onPhoto: (target: PortraitTargetInfo) => void }) {
  const entity = { id: npc.id, name: npc.name, role: 'NPC' as const, monogram: npc.name.slice(0, 1).toUpperCase(), accentColor: '#94a3b8' };
  return (
    <BottomSheet title={npc.name} subtitle="Person in the current scene" onClose={onClose}>
      <div className="flex items-start gap-4"><div className="w-[104px] shrink-0"><PortraitFrame entity={entity} overrides={portraitOverrides} variant="stage" /></div><div><span className="text-[9px] font-extrabold uppercase tracking-[0.18em] text-slate-600">Ambient NPC</span><p className="mt-2 font-serif text-[16px] leading-7 text-slate-300">{npc.blurb}</p></div></div>
      <div className="mt-5 grid grid-cols-3 gap-2"><ActionButton variant="primary" onClick={onTalk}><MessageCircle size={15} />Talk</ActionButton><ActionButton onClick={onTarget}><Target size={15} />Target</ActionButton><ActionButton onClick={() => onPhoto({ targetKind: 'ambient', targetId: npc.id, ...entity })}><Camera size={15} />Portrait</ActionButton></div>
    </BottomSheet>
  );
}

export function ExpansionDialog({ pending, busy, message, onClose, onExpand }: { pending: PendingExpansionState; busy: boolean; message: string | null; onClose: () => void; onExpand: (mode: 'llm' | 'offline') => void }) {
  return (
    <BottomSheet title={pending.label} subtitle="Uncharted frontier" onClose={onClose} zIndex={50}>
      <div className="flex flex-col items-center py-2 text-center"><span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-violet-300/20 bg-violet-300/[0.07] text-violet-200"><Compass size={27} /></span><h3 className="mt-4 font-serif text-xl text-white">Beyond the known map</h3><p className="mt-2 max-w-sm font-serif text-[15px] leading-7 text-slate-400">{pending.rumorHook ?? 'This path has not been charted. Create a persistent location that becomes part of this campaign.'}</p></div>
      {message && <div className="mt-3 rounded-xl border border-rose-300/20 bg-rose-300/[0.06] px-3 py-2 text-xs leading-5 text-rose-200">{message}</div>}
      <div className="mt-5 grid grid-cols-2 gap-2"><ActionButton variant="primary" disabled={busy} onClick={() => onExpand('llm')}>{busy ? <LoaderCircle size={15} className="animate-spin" /> : <WandSparkles size={15} />}{busy ? 'Expanding…' : 'Expand with AI'}</ActionButton><ActionButton disabled={busy} onClick={() => onExpand('offline')}><Sparkles size={15} />Offline draft</ActionButton></div>
      <p className="mt-3 text-center text-[10px] leading-5 text-slate-600">The new location is validated before being permanently added to your world.</p>
    </BottomSheet>
  );
}

export function LlmFailureCard({
  failure,
  canUndo,
  onDismiss,
  onRetry,
  onApplyRaw,
  onUndo,
  onOpenSettings,
}: {
  failure: PendingLlmFailure;
  canUndo: boolean;
  onDismiss: () => void;
  onRetry: () => void;
  onApplyRaw: (raw: string) => void;
  onUndo: () => void;
  onOpenSettings?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState(failure.rawOutput);
  const isConfigError = !failure.rawOutput && failure.errorMessage.toLowerCase().includes('configured');
  return (
    <section className="dialog-enter mx-3 mb-2 shrink-0 rounded-2xl border border-amber-300/25 bg-[#211b14]/95 p-3.5 shadow-xl">
      <div className="flex items-start gap-2.5"><AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-200" /><div className="min-w-0 flex-1"><h3 className="text-xs font-bold text-amber-100">{isConfigError ? 'AI Narrator not connected' : 'The narrator’s response needs attention'}</h3><p className="mt-1 text-[11px] leading-4 text-amber-100/70">{failure.errorMessage}</p></div><button type="button" onClick={onDismiss} className="text-[11px] font-semibold text-slate-400">Dismiss</button></div>
      {editing ? <textarea value={raw} onChange={(event) => setRaw(event.target.value)} rows={5} className="mt-3 w-full resize-none rounded-xl border border-amber-200/15 bg-black/30 p-2.5 font-mono text-[11px] leading-4 text-slate-300 focus:outline-none" /> : failure.rawOutput ? <pre className="mt-3 max-h-24 overflow-auto whitespace-pre-wrap rounded-xl bg-black/25 p-2.5 font-mono text-[10px] leading-4 text-slate-400">{failure.rawOutput}</pre> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {isConfigError && onOpenSettings && <ActionButton variant="primary" onClick={onOpenSettings}>Open Narrator Settings</ActionButton>}
        <ActionButton variant={isConfigError ? 'secondary' : 'primary'} onClick={onRetry}><RotateCcw size={13} />Retry</ActionButton>
        {!isConfigError && (editing ? <ActionButton onClick={() => onApplyRaw(raw)}><Edit3 size={13} />Apply edited JSON</ActionButton> : <ActionButton onClick={() => setEditing(true)}><Edit3 size={13} />Edit raw</ActionButton>)}
        {canUndo && <ActionButton variant="danger" onClick={onUndo}>Undo turn</ActionButton>}
      </div>
    </section>
  );
}

export function DefeatBanner({ onRecover }: { onRecover: () => void }) {
  return <div className="mx-3 mb-2 flex shrink-0 items-center gap-3 rounded-2xl border border-rose-300/20 bg-rose-400/[0.07] p-3"><div className="min-w-0 flex-1"><div className="text-xs font-bold text-rose-100">Your party has fallen</div><div className="mt-0.5 text-[11px] text-rose-100/60">Recover at your starting haven, or undo the last turn.</div></div><ActionButton variant="danger" onClick={onRecover}>Recover</ActionButton></div>;
}
