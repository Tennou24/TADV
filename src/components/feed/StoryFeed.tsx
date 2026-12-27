import { CSSProperties, useEffect, useRef, useState } from 'react';
import {
  BookOpenText,
  Building2,
  Castle,
  ChevronDown,
  LoaderCircle,
  Mountain,
  ShieldCheck,
  Store,
  Trees,
} from 'lucide-react';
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

function SceneCard({ node, day, activeArc }: { node?: WorldNode; day: number; activeArc?: StoryArc }) {
  if (!node) return null;
  const Icon = nodeIcons[node.nodeType];
  return (
    <section className="scene-vignette fade-enter relative mb-5 mt-4 overflow-hidden rounded-[22px] border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.25)]" style={{ '--scene-glow': nodeGlows[node.nodeType] } as CSSProperties}>
      <div className="relative z-10 flex min-h-[176px] flex-col justify-end p-4">
        <div className="absolute left-4 top-4 flex items-center gap-2">
          <Badge tone={node.safeZone ? 'gold' : 'red'}>
            {node.safeZone ? <ShieldCheck size={10} /> : <Mountain size={10} />}
            {node.safeZone ? 'Safe haven' : 'Danger zone'}
          </Badge>
          <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/45">Day {day}</span>
        </div>
        <Icon size={44} strokeWidth={1} className="absolute right-5 top-6 text-white/15" />
        <div className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-amber-100/55">{node.region}</div>
        <h2 className="mt-1 font-serif text-[27px] font-semibold leading-8 tracking-[-0.025em] text-white">{node.name}</h2>
        <p className="mt-2 line-clamp-3 font-serif text-[14px] leading-[1.5] text-slate-300/85">{node.description}</p>
      </div>
      {activeArc?.currentStage && (
        <div className="relative z-10 flex items-center gap-2.5 border-t border-white/[0.08] bg-black/25 px-4 py-2.5">
          <BookOpenText size={14} className="shrink-0 text-amber-200/70" />
          <div className="min-w-0">
            <div className="truncate text-[9px] font-extrabold uppercase tracking-[0.14em] text-amber-200/55">{activeArc.title}</div>
            <div className="truncate text-[10px] font-semibold text-slate-300">{activeArc.currentStage.objective}</div>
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
  speechStyle: SpeechStyle;
  portraitOverrides: Record<string, PortraitRef>;
  playerId?: string;
  llmBusy: boolean;
  narratorName: string;
  reduceMotion: boolean;
  onInspectSpeaker: (speakerId: string) => void;
  onSaveToCodex: (entry: FeedEntry) => void;
  onInspectRequest: (inspectorId: string) => void;
}

export function StoryFeed({
  entries,
  node,
  day,
  activeArc,
  speechStyle,
  portraitOverrides,
  playerId,
  llmBusy,
  narratorName,
  reduceMotion,
  onInspectSpeaker,
  onSaveToCodex,
  onInspectRequest,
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
        className="h-full overflow-y-auto overscroll-contain px-4 pb-5"
        onScroll={(event) => {
          const element = event.currentTarget;
          const nearBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 90;
          nearBottomRef.current = nearBottom;
          if (nearBottom) setNewMessages(0);
        }}
      >
        <SceneCard node={node} day={day} activeArc={activeArc} />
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
