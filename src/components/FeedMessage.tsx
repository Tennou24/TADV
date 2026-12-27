import { FeedEntry, PortraitRef, SpeechStyle } from '../types/game';
import { PortraitFrame } from './PortraitFrame';

function getFeedAccent(kind: FeedEntry['kind']): string {
  switch (kind) {
    case 'combat':
      return 'border-l-rose-500/60';
    case 'dice':
      return 'border-l-amber-400/70';
    case 'loot':
      return 'border-l-emerald-400/70';
    case 'quest':
      return 'border-l-sky-400/70';
    case 'warning':
      return 'border-l-amber-500';
    case 'speech':
      return 'border-l-indigo-400/80';
    default:
      return 'border-l-slate-700';
  }
}

interface FeedMessageProps {
  entry: FeedEntry;
  speechStyle: SpeechStyle;
  portraitOverrides: Record<string, PortraitRef>;
  onInspectSpeaker?: (speakerId: string) => void;
  onSaveToCodex?: (entry: FeedEntry) => void;
  onInspectRequest?: (inspectorId: string) => void;
}

export function FeedMessage({
  entry,
  speechStyle,
  portraitOverrides,
  onInspectSpeaker,
  onSaveToCodex,
  onInspectRequest,
}: FeedMessageProps) {
  const speaker = entry.speaker;
  const canSaveCodex = entry.kind !== 'dice' && entry.text.trim().length > 0;

  if (speaker && speechStyle === 'avatar_bubble') {
    const miniEntity = {
      id: speaker.id,
      name: speaker.name,
      role: speaker.role,
      monogram: speaker.monogram,
      accentColor: speaker.accentColor,
      portraitId: speaker.portraitId,
      portraitFit: speaker.portraitFit,
    };

    return (
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => onInspectSpeaker?.(speaker.id)}
          className="shrink-0 mt-0.5 rounded-full focus:outline-none active:scale-95"
          title={`Inspect / Target ${speaker.name}`}
        >
          <PortraitFrame
            entity={miniEntity}
            overrides={portraitOverrides}
            variant="mini"
            className="h-9 w-9 text-xs"
          />
        </button>

        <div
          className="group relative flex-1 rounded-2xl rounded-tl-sm border border-slate-800/90 bg-slate-900/80 px-3 py-2 text-xs leading-relaxed"
          style={{ borderLeftColor: speaker.accentColor, borderLeftWidth: '2px' }}
        >
          <div className="mb-0.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onInspectSpeaker?.(speaker.id)}
              className="flex items-center gap-1.5 text-[11px] hover:underline"
            >
              <span className="font-semibold text-white">{speaker.name}</span>
              <span className="text-[10px] text-slate-400">· {speaker.role}</span>
              {speaker.emotion && (
                <span className="rounded bg-indigo-500/20 px-1.5 py-px text-[9px] text-indigo-200">
                  {speaker.emotion}
                </span>
              )}
            </button>
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] font-mono text-slate-500">{entry.timestampTime}</span>
              {canSaveCodex && onSaveToCodex && (
                <button
                  type="button"
                  onClick={() => onSaveToCodex(entry)}
                  className="rounded border border-slate-700/70 bg-slate-950/70 px-1.5 py-px text-[9px] text-slate-400 hover:border-amber-400/50 hover:text-amber-200"
                  title="Save to World Codex"
                >
                  +Codex
                </button>
              )}
            </div>
          </div>

          <div className="text-slate-100">{entry.text}</div>

          {entry.pills && entry.pills.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {entry.pills.map((pill, i) => (
                <span
                  key={i}
                  className="rounded-full border border-slate-700/80 bg-slate-950/80 px-2 py-0.5 font-mono text-[10px] text-slate-300"
                >
                  {pill}
                </span>
              ))}
            </div>
          )}

          {entry.usagePill && (
            <button
              type="button"
              onClick={() => entry.inspectorId && onInspectRequest?.(entry.inspectorId)}
              className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-950/40 px-2 py-0.5 font-mono text-[9px] text-emerald-200 hover:border-emerald-400"
              title="Tap to inspect raw request & cache prefix diff"
            >
              <span>📊 {entry.usagePill}</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // Default: Inline Name Tag + Mini Portrait Badge (design.md Section 4)
  return (
    <div
      className={`rounded-xl border border-slate-800/70 border-l-2 bg-slate-900/60 px-3 py-2 text-xs leading-relaxed ${getFeedAccent(entry.kind)}`}
      style={speaker ? { borderLeftColor: speaker.accentColor } : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {speaker && (
            <button
              type="button"
              onClick={() => onInspectSpeaker?.(speaker.id)}
              className="mr-1.5 mb-0.5 inline-flex items-center gap-1.5 rounded-full border border-slate-700/90 bg-slate-950/80 py-0.5 pl-0.5 pr-2 align-middle text-[11px] hover:border-amber-400/60 transition"
              title={`Inspect or target ${speaker.name}`}
            >
              <PortraitFrame
                entity={{
                  id: speaker.id,
                  name: speaker.name,
                  role: speaker.role,
                  monogram: speaker.monogram,
                  accentColor: speaker.accentColor,
                  portraitId: speaker.portraitId,
                  portraitFit: speaker.portraitFit,
                }}
                overrides={portraitOverrides}
                variant="mini"
                className="h-4.5 w-4.5 text-[8px]"
              />
              <span className="font-semibold text-white">{speaker.name}</span>
              <span className="text-[10px] text-slate-400">· {speaker.role}</span>
              {speaker.emotion && (
                <span className="rounded bg-indigo-500/20 px-1 py-px text-[9px] text-indigo-200">
                  {speaker.emotion}
                </span>
              )}
            </button>
          )}
          <span
            className={
              entry.kind === 'dice'
                ? 'font-mono text-[11px] text-amber-100'
                : speaker
                  ? 'text-slate-100'
                  : 'text-slate-200'
            }
          >
            {entry.text}
          </span>
        </div>

        {canSaveCodex && onSaveToCodex && (
          <button
            type="button"
            onClick={() => onSaveToCodex(entry)}
            className="shrink-0 rounded border border-slate-800 bg-slate-950/60 px-1.5 py-0.5 text-[9px] font-medium text-slate-400 hover:border-amber-400/50 hover:text-amber-200"
            title="Save to World Codex"
          >
            +Codex
          </button>
        )}
      </div>

      {entry.pills && entry.pills.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {entry.pills.map((pill, i) => (
            <span
              key={i}
              className="rounded-full border border-slate-700/80 bg-slate-950/80 px-2 py-0.5 font-mono text-[10px] text-slate-300"
            >
              {pill}
            </span>
          ))}
        </div>
      )}

      {entry.usagePill && (
        <button
          type="button"
          onClick={() => entry.inspectorId && onInspectRequest?.(entry.inspectorId)}
          className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-950/40 px-2 py-0.5 font-mono text-[9px] text-emerald-200 hover:border-emerald-400"
          title="Tap to inspect raw request & cache prefix diff"
        >
          <span>📊 {entry.usagePill}</span>
        </button>
      )}
    </div>
  );
}
