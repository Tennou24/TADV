import { CSSProperties, useEffect, useRef, useState } from 'react';
import {
  BookOpenText,
  Building2,
  Castle,
  ChevronDown,
  ImagePlus,
  LoaderCircle,
  Mountain,
  ShieldCheck,
  Store,
  Trees,
} from 'lucide-react';
import { useAssetUrl } from '../../store/assets';
import { FeedEntry, PortraitRef, SpeechStyle, StoryArc, WorldNode } from '../../types/game';
import { FeedMessage } from '../FeedMessage';
import { Badge } from '../ui/AppUI';

const nodeIcons = {
  town: Castle,
  guild: Building2,
  shop: Store,
  field: Trees,
  dungeon: Mountain,
};

const nodeGlows = {
  town: 'rgba(202, 154, 75, 0.42)',
  guild: 'rgba(147, 92, 54, 0.4)',
  shop: 'rgba(191, 116, 64, 0.38)',
  field: 'rgba(118, 143, 71, 0.4)',
  dungeon: 'rgba(45, 123, 105, 0.42)',
};

function SceneCard({
  node,
  day,
  activeArc,
  backgroundId,
  onEditBackground,
}: {
  node?: WorldNode;
  day: number;
  activeArc?: StoryArc;
  backgroundId?: string;
  onEditBackground?: () => void;
}) {
  const bgUrl = useAssetUrl(backgroundId ?? node?.backgroundId);
  if (!node) return null;
  const Icon = nodeIcons[node.nodeType];
  return (
    <section className="scene-vignette fade-enter relative mb-3.5 mt-3 overflow-hidden rounded-[22px] border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.28)]" style={{ '--scene-glow': nodeGlows[node.nodeType] } as CSSProperties}>
      {bgUrl && (
        <>
          <img src={bgUrl} alt={node.name} className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080b11]/95 via-[#090d14]/65 to-[#090d14]/25" />
        </>
      )}
      <div className="relative z-10 flex min-h-[156px] flex-col justify-between gap-5 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Badge tone={node.safeZone ? 'gold' : 'red'} className="shrink-0">
              {node.safeZone ? <ShieldCheck size={10} /> : <Mountain size={10} />}
              {node.safeZone ? 'Safe haven' : 'Danger zone'}
            </Badge>
            <span className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-white/65">Day {day}</span>
          </div>
          {onEditBackground && (
            <button
              type="button"
              onClick={onEditBackground}
              aria-label="Set or generate scene background"
              className="pressable inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-black/45 px-2 text-[10px] font-semibold text-slate-200 backdrop-blur-sm hover:border-amber-200/35"
            >
              <ImagePlus size={12} />{bgUrl ? 'Art' : 'Backdrop'}
            </button>
          )}
        </div>
        {!bgUrl && <Icon size={40} strokeWidth={1} className="pointer-events-none absolute right-4 top-12 text-white/15" />}
        <div className="min-w-0">
          <div className="truncate text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-100/70">{node.region}</div>
          <h2 className="mt-0.5 text-balance font-serif text-[23px] font-semibold leading-7 tracking-[-0.02em] text-white">{node.name}</h2>
          <p className="mt-1.5 line-clamp-3 font-serif text-[13.5px] leading-[1.5] text-slate-200/90">{node.description}</p>
        </div>
      </div>
      {activeArc?.currentStage && (
        <div className="relative z-10 flex items-center gap-2.5 border-t border-white/[0.08] bg-black/35 px-4 py-2.5 backdrop-blur-sm">
          <BookOpenText size={14} className="shrink-0 text-amber-200/75" />
          <div className="min-w-0">
            <div className="truncate text-[9px] font-extrabold uppercase tracking-[0.14em] text-amber-200/65">{activeArc.title}</div>
            <div className="truncate text-[10px] font-semibold text-slate-200">{activeArc.currentStage.objective}</div>
          </div>
        </div>
      )}
    </section>
  );
}

interface StoryFeedProps {
  entries: FeedEntry[];
  node?: WorldNode;
  day: number;
  activeArc?: StoryArc;
  sceneBackgroundId?: string;
  onEditSceneBackground?: () => void;
  speechStyle: SpeechStyle;
  portraitOverrides: Record<string, PortraitRef>;
  playerId?: string;
  llmBusy: boolean;
  narratorName: string;
  reduceMotion: boolean;
  onInspectSpeaker: (speakerId: string) => void;
  onSaveToCodex: (entry: FeedEntry) => void;
  onInspectRequest: (inspectorId: string) => void;
  onEditEntry?: (entryId: string, text: string) => void;
  onSwipeEntry?: (entryId: string, direction: 'prev' | 'next') => void;
}

export function StoryFeed({
  entries,
  node,
  day,
  activeArc,
  sceneBackgroundId,
  onEditSceneBackground,
  speechStyle,
  portraitOverrides,
  playerId,
  llmBusy,
  narratorName,
  reduceMotion,
  onInspectSpeaker,
  onSaveToCodex,
  onInspectRequest,
  onEditEntry,
  onSwipeEntry,
}: StoryFeedProps) {
  const scrollRef = useRef<HTMLElement>(null);
  const nearBottomRef = useRef(true);
  const previousCountRef = useRef(entries.length);
  const [newMessages, setNewMessages] = useState(0);

  const scrollToBottom = (smooth = true) => {
    const element = scrollRef.current;
    if (!element) return;
    element.scrollTo({ top: element.scrollHeight, behavior: smooth && !reduceMotion ? 'smooth' : 'auto' });
    nearBottomRef.current = true;
    setNewMessages(0);
  };

  useEffect(() => {
    const added = Math.max(0, entries.length - previousCountRef.current);
    previousCountRef.current = entries.length;
    if (entries.length <= 1 && !llmBusy) return;
    if (nearBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom(added > 0));
    } else if (added > 0) {
      setNewMessages((count) => count + added);
    }
  }, [entries.length, llmBusy]);

  return (
    <div className="relative min-h-0 flex-1">
      <main
        ref={scrollRef}
        aria-label="Story timeline"
        className="h-full overflow-y-auto overscroll-contain px-3.5 pb-4"
        onScroll={(event) => {
          const element = event.currentTarget;
          const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 90;
          nearBottomRef.current = nearBottom;
          if (nearBottom) setNewMessages(0);
        }}
      >
        <SceneCard
          node={node}
          day={day}
          activeArc={activeArc}
          backgroundId={sceneBackgroundId}
          onEditBackground={onEditSceneBackground}
        />
        <div className="mb-1 flex items-center gap-3">
          <span className="gold-rule h-px flex-1" />
          <span className="text-[9px] font-extrabold uppercase tracking-[0.22em] text-slate-600">Story log</span>
          <span className="gold-rule h-px flex-1" />
        </div>
        <div className="divide-y divide-white/[0.045]">
          {entries.map((entry) => (
            <FeedMessage
              key={entry.id}
              entry={entry}
              speechStyle={speechStyle}
              portraitOverrides={portraitOverrides}
              playerId={playerId}
              onInspectSpeaker={onInspectSpeaker}
              onSaveToCodex={onSaveToCodex}
              onInspectRequest={onInspectRequest}
              onEditEntry={onEditEntry}
              onSwipeEntry={onSwipeEntry}
            />
          ))}
        </div>
        {llmBusy && (
          <div className="fade-enter mt-4 flex items-center gap-3 pl-1 text-xs text-slate-500">
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-indigo-300/15 bg-indigo-300/[0.06]"><LoaderCircle size={15} className="animate-spin text-indigo-300" /></span>
            <span><strong className="font-semibold text-slate-300">{narratorName}</strong> is shaping the next moment…</span>
          </div>
        )}
      </main>
      {newMessages > 0 && (
        <button type="button" onClick={() => scrollToBottom()} className="dialog-enter absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-amber-200/25 bg-[#1a1d24]/95 px-3.5 py-2 text-[10px] font-bold text-amber-100 shadow-xl backdrop-blur">
          <ChevronDown size={14} />{newMessages} new {newMessages === 1 ? 'message' : 'messages'}
        </button>
      )}
    </div>
  );
}
