import { useEffect, useState } from 'react';
import { CompactionDraft } from '../types/llm';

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
    setFacts(draft.proposedCodex.map((f) => ({ ...f })));
    setMemories(draft.proposedMemories.map((m) => ({ ...m })));
  }, [draft]);

  if (!draft) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onCancel}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-md flex-col rounded-t-3xl border border-amber-500/40 bg-[#121620] p-4 shadow-2xl sm:rounded-3xl pb-safe space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Compaction Sweep Review</h3>
            <p className="text-[10px] text-slate-400">
              Compacting oldest <strong>{draft.removeCount}</strong> messages (keeping {draft.keepCount} fresh).
              {draft.usedOfflineFallback ? ' Offline draft — edit freely.' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg bg-slate-800 px-2 py-1 text-[10px] text-slate-300"
          >
            Cancel
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto text-xs">
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
              Chapter Summary
            </span>
            <textarea
              rows={4}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-[11px] text-slate-100 focus:border-amber-400 focus:outline-none"
            />
          </label>

          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
              Proposed Codex Facts ({facts.filter((f) => f.accepted).length}/{facts.length})
            </div>
            {facts.length === 0 ? (
              <div className="text-[10px] text-slate-500">No new Codex facts proposed.</div>
            ) : (
              facts.map((fact, idx) => (
                <label
                  key={idx}
                  className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={fact.accepted}
                    onChange={(e) =>
                      setFacts((prev) =>
                        prev.map((f, i) => (i === idx ? { ...f, accepted: e.target.checked } : f)),
                      )
                    }
                    className="mt-0.5 accent-amber-500"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-white">{fact.title}</div>
                    <div className="text-[10px] text-slate-300">{fact.summary}</div>
                  </div>
                </label>
              ))
            )}
          </div>

          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
              Proposed NPC Memories ({memories.filter((m) => m.accepted).length}/{memories.length})
            </div>
            {memories.length === 0 ? (
              <div className="text-[10px] text-slate-500">No new NPC memories proposed.</div>
            ) : (
              memories.map((mem, idx) => (
                <label
                  key={idx}
                  className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={mem.accepted}
                    onChange={(e) =>
                      setMemories((prev) =>
                        prev.map((m, i) => (i === idx ? { ...m, accepted: e.target.checked } : m)),
                      )
                    }
                    className="mt-0.5 accent-emerald-500"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-emerald-200">{mem.entityName}</div>
                    <div className="text-[10px] text-slate-300">{mem.note}</div>
                  </div>
                </label>
              ))
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            onConfirm({
              ...draft,
              chapterSummary: summary,
              proposedCodex: facts,
              proposedMemories: memories,
            })
          }
          className="w-full rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
        >
          Confirm &amp; Compact History
        </button>
      </div>
    </div>
  );
}
