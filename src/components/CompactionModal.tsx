import { useEffect, useState } from 'react';
import { BookOpenCheck, Check, UsersRound } from 'lucide-react';
import { CompactionDraft } from '../types/llm';
import { ActionButton, BottomSheet } from './ui/AppUI';

interface CompactionModalProps {
  draft: CompactionDraft | null;
  onCancel: () => void;
  onConfirm: (finalDraft: CompactionDraft) => void;
}

export function CompactionModal({ draft, onCancel, onConfirm }: CompactionModalProps) {
  const [summary, setSummary] = useState('');
  const [facts, setFacts] = useState<CompactionDraft['proposedCodex']>([]);
  const [memories, setMemories] = useState<CompactionDraft['proposedMemories']>([]);

  useEffect(() => {
    if (!draft) return;
    setSummary(draft.chapterSummary);
    setFacts(draft.proposedCodex.map((fact) => ({ ...fact })));
    setMemories(draft.proposedMemories.map((memory) => ({ ...memory })));
  }, [draft]);

  if (!draft) return null;
  return (
    <BottomSheet title="Review chapter compaction" subtitle={`${draft.removeCount} older messages · ${draft.keepCount} kept fresh${draft.usedOfflineFallback ? ' · Offline draft' : ''}`} onClose={onCancel} tall zIndex={50}>
      <div className="space-y-5">
        <p className="rounded-xl border border-amber-200/15 bg-amber-200/[0.045] px-3 py-2.5 text-[11px] leading-5 text-amber-100/70">Review the summary and choose which facts and memories become permanent. Nothing is committed until you confirm.</p>
        <label className="block"><span className="mb-2 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.15em] text-amber-200/70"><BookOpenCheck size={13} />Chapter summary</span><textarea rows={6} value={summary} onChange={(event) => setSummary(event.target.value)} className="w-full resize-none rounded-2xl border border-white/10 bg-black/25 p-3.5 font-serif text-[15px] leading-7 text-slate-200 focus:border-amber-200/35 focus:outline-none" /></label>

        <section><h3 className="mb-2.5 text-[10px] font-extrabold uppercase tracking-[0.15em] text-sky-300/70">Proposed Codex facts · {facts.filter((fact) => fact.accepted).length}/{facts.length}</h3>{facts.length === 0 ? <p className="text-xs text-slate-600">No new Codex facts were proposed.</p> : <div className="space-y-2">{facts.map((fact, index) => <label key={`${fact.title}-${index}`} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/[0.08] bg-black/20 p-3"><input type="checkbox" checked={fact.accepted} onChange={(event) => setFacts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, accepted: event.target.checked } : item))} className="mt-1 h-4 w-4 shrink-0 accent-amber-300" /><span><span className="block text-xs font-bold text-slate-100">{fact.title}</span><span className="mt-1 block text-[11px] leading-5 text-slate-400">{fact.summary}</span></span></label>)}</div>}</section>

        <section><h3 className="mb-2.5 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.15em] text-emerald-300/70"><UsersRound size={13} />Proposed NPC memories · {memories.filter((memory) => memory.accepted).length}/{memories.length}</h3>{memories.length === 0 ? <p className="text-xs text-slate-600">No new NPC memories were proposed.</p> : <div className="space-y-2">{memories.map((memory, index) => <label key={`${memory.entityId}-${index}`} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-white/[0.08] bg-black/20 p-3"><input type="checkbox" checked={memory.accepted} onChange={(event) => setMemories((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, accepted: event.target.checked } : item))} className="mt-1 h-4 w-4 shrink-0 accent-emerald-400" /><span><span className="block text-xs font-bold text-emerald-200">{memory.entityName}</span><span className="mt-1 block text-[11px] leading-5 text-slate-400">{memory.note}</span></span></label>)}</div>}</section>

        <ActionButton variant="primary" className="min-h-12 w-full" onClick={() => onConfirm({ ...draft, chapterSummary: summary, proposedCodex: facts, proposedMemories: memories })}><Check size={16} />Confirm & compact history</ActionButton>
      </div>
    </BottomSheet>
  );
}
