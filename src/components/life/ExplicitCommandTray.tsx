import { useState } from 'react';
import { Flame, MessageSquarePlus, Sparkles, Star, X } from 'lucide-react';
import { GameStateSnapshot } from '../../types/game';
import {
  ActiveExplicitSceneState,
  ExplicitPositionPreset,
  ExplicitTempo,
} from '../../types/lifeSim';
import {
  buildReactiveExplicitCommands,
  EXPLICIT_POSITION_PRESETS,
  ExplicitCommandDef,
} from '../../engine/explicitCommands';
import { cn } from '../../lib/utils';

interface ExplicitCommandTrayProps {
  scene: ActiveExplicitSceneState;
  state: GameStateSnapshot;
  llmReady: boolean;
  llmBusy: boolean;
  onSetTempo: (tempo: ExplicitTempo) => void;
  onSetTarget: (targetId: 'all' | string) => void;
  onSetPosition: (position: ExplicitPositionPreset, customPosition?: string) => void;
  onTapCommand: (cmd: ExplicitCommandDef, note?: string) => void;
  onWrapScene: () => void;
}

const TEMPOS: { id: ExplicitTempo; label: string }[] = [
  { id: 'gentle', label: 'Gentle' },
  { id: 'steady', label: 'Steady' },
  { id: 'rough', label: 'Rough' },
];

export function ExplicitCommandTray({
  scene,
  state,
  llmReady,
  llmBusy,
  onSetTempo,
  onSetTarget,
  onSetPosition,
  onTapCommand,
  onWrapScene,
}: ExplicitCommandTrayProps) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [posOpen, setPosOpen] = useState(false);
  const [customPos, setCustomPos] = useState(scene.customPosition ?? '');

  const commands = buildReactiveExplicitCommands(scene, state);
  const partners = scene.partnerIds
    .map((id) => state.entities[id])
    .filter((e): e is NonNullable<typeof e> => Boolean(e));

  const fireCommand = (cmd: ExplicitCommandDef) => {
    if (llmBusy) return;
    const trimmed = noteText.trim();
    onTapCommand(cmd, trimmed || undefined);
    if (trimmed) {
      setNoteText('');
      setNoteOpen(false);
    }
  };

  return (
    <div className="sol-explicit-tray border-b px-2.5 py-2 text-[10px]">
      {/* Row 1: Tempo, Multi-Partner Target, Position, Note Toggle, Wrap/Skip */}
      <div className="flex flex-wrap items-center gap-1">
        <div className="inline-flex rounded-lg border p-0.5" style={{ background: 'rgba(0,0,0,0.22)', borderColor: 'rgba(233,150,122,0.28)' }}>
          {TEMPOS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onSetTempo(t.id)}
              className={cn(
                'rounded-md px-1.5 py-0.5 text-[9.5px] font-bold transition',
                scene.tempo === t.id ? 'bg-[#c95b3c] text-white' : 'text-[#d8c4b0]',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        {partners.length > 1 && (
          <div className="inline-flex items-center gap-0.5 rounded-lg border p-0.5" style={{ background: 'rgba(0,0,0,0.22)', borderColor: 'rgba(233,150,122,0.28)' }}>
            <button
              type="button"
              onClick={() => onSetTarget('all')}
              className={cn(
                'rounded-md px-1.5 py-0.5 text-[9.5px] font-bold',
                scene.targetId === 'all' ? 'bg-[#d0705a] text-white' : 'text-[#d8c4b0]',
              )}
            >
              All
            </button>
            {partners.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSetTarget(p.id)}
                className={cn(
                  'max-w-[68px] truncate rounded-md px-1.5 py-0.5 text-[9.5px] font-bold',
                  scene.targetId === p.id ? 'bg-[#d0705a] text-white' : 'text-[#d8c4b0]',
                )}
              >
                {p.name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={() => setPosOpen((o) => !o)}
          className={cn(
            'rounded-lg border px-2 py-1 text-[9.5px] font-bold capitalize',
            posOpen ? 'border-[#e9967a] bg-[#e9967a]/20 text-[#ffe3d8]' : 'border-white/15 bg-black/25 text-[#e6d5c3]',
          )}
        >
          Pos: {scene.position === 'custom' && scene.customPosition ? scene.customPosition : scene.position.replace(/_/g, ' ')}
        </button>

        <button
          type="button"
          onClick={() => setNoteOpen((o) => !o)}
          className={cn(
            'inline-flex items-center gap-0.5 rounded-lg border px-2 py-1 text-[9.5px] font-bold',
            noteOpen ? 'border-[#e9967a] bg-[#e9967a]/20 text-[#ffe3d8]' : 'border-white/15 bg-black/25 text-[#e6d5c3]',
          )}
        >
          <MessageSquarePlus size={10} /> + Note
        </button>

        <button
          type="button"
          onClick={onWrapScene}
          className="ml-auto inline-flex items-center gap-0.5 rounded-lg border border-white/15 bg-black/30 px-2 py-1 text-[9.5px] font-bold text-[#d8c4b0]"
          title="Player-initiated scene wrap / skip"
        >
          <X size={10} /> Wrap
        </button>
      </div>

      {/* Position Preset Strip */}
      {posOpen && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 rounded-xl border border-white/10 bg-black/25 p-1.5">
          {EXPLICIT_POSITION_PRESETS.filter((p) => p.id !== 'custom').map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                onSetPosition(preset.id);
                setPosOpen(false);
              }}
              className={cn(
                'rounded-md border px-2 py-0.5 text-[9.5px] font-bold',
                scene.position === preset.id
                  ? 'border-[#e9967a] bg-[#c95b3c] text-white'
                  : 'border-white/10 bg-white/[0.04] text-[#e6d5c3]',
              )}
            >
              {preset.label}
            </button>
          ))}
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (!customPos.trim()) return;
              onSetPosition('custom', customPos.trim());
              setPosOpen(false);
            }}
          >
            <input
              value={customPos}
              onChange={(e) => setCustomPos(e.target.value)}
              placeholder="Custom…"
              className="h-6 w-24 rounded-md border border-white/15 bg-black/35 px-1.5 text-[9.5px] text-white placeholder:text-white/40"
            />
            <button type="submit" className="rounded-md bg-[#c95b3c] px-1.5 py-0.5 text-[9px] font-bold text-white">
              Set
            </button>
          </form>
        </div>
      )}

      {/* Optional Note Box (attaches to next 1-tap act) */}
      {noteOpen && (
        <input
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          placeholder="Optional note attached to your next command tap…"
          className="mt-1.5 h-7 w-full rounded-lg border border-[#e9967a]/35 bg-black/30 px-2.5 text-[10.5px] text-white placeholder:text-white/45"
        />
      )}

      {/* Rows 2–3: 1-tap reactive explicit commands */}
      <div className="mt-1.5 flex max-h-[82px] flex-wrap gap-1 overflow-y-auto">
        {commands.map((cmd) => (
          <button
            key={cmd.id}
            type="button"
            disabled={llmBusy}
            onClick={() => fireCommand(cmd)}
            title={llmReady ? `${cmd.promptHint} (1-tap sends)` : `${cmd.promptHint} (updates bars offline)`}
            className={cn(
              'pressable inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold transition disabled:opacity-40',
              cmd.pool === 'role_chip'
                ? 'border-amber-300/50 bg-amber-500/20 text-amber-100'
                : cmd.isFinish
                  ? 'border-rose-400/60 bg-rose-600/35 text-rose-50'
                  : cmd.isRound2
                    ? 'border-orange-300/50 bg-orange-500/25 text-orange-100'
                    : cmd.isAftercare || cmd.isWrap
                      ? 'border-emerald-300/35 bg-emerald-500/15 text-emerald-100'
                      : 'border-[#e9967a]/30 bg-[#3a2520]/85 text-[#f7e7dc]',
              cmd.disliked && 'opacity-45 line-through',
            )}
          >
            {cmd.liked && <Star size={9} className="fill-amber-300 text-amber-300" />}
            {cmd.pool === 'role_chip' && <Sparkles size={9} />}
            {cmd.isFinish && <Flame size={9} />}
            <span>{cmd.label}</span>
            {cmd.repeatMult && cmd.repeatMult < 1 && (
              <span className="font-mono text-[8.5px] opacity-75">×{cmd.repeatMult}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
