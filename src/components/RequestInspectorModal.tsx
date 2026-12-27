import { RequestInspectorRecord } from '../types/llm';

interface RequestInspectorModalProps {
  record: RequestInspectorRecord | null;
  onClose: () => void;
}

const TIER_COLORS: Record<string, string> = {
  static: 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40',
  semi_static: 'bg-sky-500/20 text-sky-200 border-sky-500/40',
  append_only: 'bg-amber-500/20 text-amber-200 border-amber-500/40',
  volatile: 'bg-rose-500/20 text-rose-200 border-rose-500/40',
};

export function RequestInspectorModal({ record, onClose }: RequestInspectorModalProps) {
  if (!record) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-xl flex-col rounded-t-3xl border border-slate-700 bg-[#0e121b] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-white">Raw Request &amp; Cache Inspector</h3>
            <p className="truncate text-[10px] text-slate-400">
              {record.profileName} · {record.model} · {record.task}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200"
          >
            Close
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4 text-[11px] pb-safe">
          {record.usage && (
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-center">
              <div>
                <div className="text-[9px] text-slate-400">Fresh / Read / Write</div>
                <div className="font-mono font-semibold text-white">
                  {record.usage.freshInputTokens} / {record.usage.cachedReadTokens} / {record.usage.cacheWriteTokens}
                </div>
              </div>
              <div>
                <div className="text-[9px] text-slate-400">Hit Rate</div>
                <div className="font-mono font-semibold text-emerald-300">
                  {record.usage.hitRatePct}%
                </div>
              </div>
              <div>
                <div className="text-[9px] text-slate-400">Cost / Discount</div>
                <div className="font-mono font-semibold text-amber-300">
                  ${record.usage.costUsd.toFixed(4)}
                  {record.usage.cacheDiscountUsd !== 0
                    ? ` (${record.usage.cacheDiscountUsd > 0 ? '+' : ''}${record.usage.cacheDiscountUsd.toFixed(4)})`
                    : ''}
                </div>
              </div>
            </div>
          )}

          {record.usage?.cacheFloorWarning && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/50 px-2.5 py-1.5 text-amber-200">
              ⚠ {record.usage.cacheFloorWarning}
            </div>
          )}

          {record.parseError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 text-rose-200">
              Error: {record.parseError}
            </div>
          )}

          {record.warningPills && record.warningPills.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {record.warningPills.map((w, i) => (
                <span
                  key={i}
                  className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200"
                >
                  ⚠ {w}
                </span>
              ))}
            </div>
          )}

          {/* Prefix-Hash Diff Breakdown */}
          {record.blockBreakdown.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Prefix-Hash Cache Diff &amp; Token Breakdown
              </div>
              <div className="space-y-1">
                {record.blockBreakdown.map((blk) => {
                  const diff = record.prefixDiffs.find((d) => d.blockId === blk.id);
                  return (
                    <div
                      key={blk.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 ${
                        diff?.changed
                          ? 'border-amber-500/50 bg-amber-950/25'
                          : 'border-slate-800 bg-slate-900/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded border px-1.5 py-px text-[8px] font-bold uppercase ${TIER_COLORS[blk.tier] ?? ''}`}
                          >
                            {blk.tier.replace('_', ' ')}
                          </span>
                          <span className="truncate font-medium text-white">{blk.label}</span>
                          {blk.cacheable && (
                            <span className="rounded bg-emerald-500/20 px-1 py-px text-[8px] font-semibold text-emerald-300">
                              BP
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[9px] text-slate-400">
                          hash: {blk.hash}
                          {diff?.prevHash && diff.prevHash !== blk.hash
                            ? ` (was ${diff.prevHash} — changed!)`
                            : diff?.changed
                              ? ' (downstream of change)'
                              : diff?.prevHash
                                ? ' (cache prefix matched ✓)'
                                : ''}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-300">
                        ~{blk.estTokens} tok
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sent Payload (redacted headers) */}
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Endpoint &amp; Redacted Headers
            </div>
            <pre className="max-h-28 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[10px] text-slate-300">
              {record.url}
              {'\n'}
              {JSON.stringify(record.headers, null, 2)}
            </pre>
          </div>

          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Sent Request Payload
            </div>
            <pre className="max-h-44 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[10px] text-slate-300">
              {JSON.stringify(record.payload, null, 2)}
            </pre>
          </div>

          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Raw Model Response
            </div>
            <pre className="max-h-44 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[10px] text-emerald-200 whitespace-pre-wrap">
              {record.rawResponse || '(empty)'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
