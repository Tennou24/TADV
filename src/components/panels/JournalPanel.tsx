import { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  Compass,
  LoaderCircle,
  MapPin,
  Minus,
  Package,
  Plus,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Star,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { DEFAULT_STORY_DIRECTOR, findWorldNode, getItemDef } from '../../engine';
import { percent } from '../../lib/utils';
import {
  DangerLevel,
  DirectorNudge,
  ProseLengthPref,
  StoryArc,
  StoryClock,
  StoryPacingMode,
} from '../../types/game';
import { ActionButton, Badge, EmptyState } from '../ui/AppUI';
import { PanelCard, PanelSectionTitle, PanelTabs } from './PanelShared';
import { DrawerProps } from './types';

type JournalTab = 'Director' | 'Story arcs' | 'Contracts';
type AdvanceMode = 'llm' | 'offline';
type OperationResult = { ok: boolean; message: string };

const NUDGE_CHIPS: { id: DirectorNudge; label: string }[] = [
  { id: 'introduce_hook', label: '+ Introduce Hook' },
  { id: 'escalate', label: '↑ Escalate Tension' },
  { id: 'breathing_room', label: 'Quiet Moment' },
  { id: 'plot_twist', label: 'Plot Twist' },
  { id: 'advance_arc', label: '→ Advance Arc' },
];

function OperationMessage({ result }: { result: OperationResult }) {
  return (
    <div
      role="status"
      className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-5 ${
        result.ok
          ? 'border-emerald-400/20 bg-emerald-400/[0.06] text-emerald-200'
          : 'border-rose-400/20 bg-rose-400/[0.06] text-rose-200'
      }`}
    >
      {result.ok ? (
        <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
      ) : (
        <AlertCircle size={16} className="mt-0.5 shrink-0" />
      )}
      <span>{result.message}</span>
    </div>
  );
}

function SegmentedPills<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (next: T) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
        {label}
      </div>
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.07] bg-black/25 p-1">
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`min-h-9 rounded-lg px-2 text-xs font-semibold transition ${
              value === opt.id
                ? 'bg-amber-300/20 text-amber-100 ring-1 ring-amber-300/35'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function JournalPanel(props: DrawerProps) {
  const [tab, setTab] = useState<JournalTab>('Story arcs');
  const [newArcOpen, setNewArcOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [premise, setPremise] = useState('');
  const [objective, setObjective] = useState('');
  const [resolutionText, setResolutionText] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<{ arcId: string; mode: AdvanceMode } | null>(null);
  const [genBusy, setGenBusy] = useState<'arc_llm' | 'arc_offline' | 'contract_llm' | 'contract_offline' | null>(null);
  const [genMsg, setGenMsg] = useState<OperationResult | null>(null);
  const [contractMsg, setContractMsg] = useState<OperationResult | null>(null);
  const [messages, setMessages] = useState<Record<string, OperationResult>>({});

  // Clock creation form state
  const [clockLabel, setClockLabel] = useState('');
  const [clockKind, setClockKind] = useState<StoryClock['kind']>('threat');
  const [clockSegments, setClockSegments] = useState<4 | 6 | 8>(4);
  const [clockHint, setClockHint] = useState('');

  const director = props.state.storyDirector ?? DEFAULT_STORY_DIRECTOR;
  const clocks = props.state.storyClocks ?? [];
  const arcs = props.state.storyArcs ?? [];
  const bounties = props.state.bounties ?? [];
  const node = findWorldNode(props.pack, props.state, props.state.currentNodeId);
  const currLabel = props.ruleset.currencies[0]?.label?.toLowerCase() ?? 'gold';
  const activeArcs = arcs.filter((arc) => arc.status === 'active');
  const trackedContracts = bounties.filter(
    (quest) => quest.status === 'active' || quest.status === 'completed',
  );
  const objectiveCount =
    activeArcs.filter((arc) => arc.currentStage).length + trackedContracts.length;
  const visibleContracts = bounties.filter((quest) => quest.status !== 'turned_in');
  const boardHere = Boolean(node?.hasBountyBoard);

  const canTurnInQuest = (quest: typeof bounties[number]) =>
    quest.turnInMode === 'anywhere' ||
    (quest.turnInMode === 'giver_node' && quest.giverNodeId === props.state.currentNodeId) ||
    (!quest.giverNodeId && boardHere);

  const createArc = () => {
    if (!title.trim()) return;
    props.dispatch({
      type: 'CREATE_STORY_ARC',
      title,
      premise,
      firstObjective: objective,
    });
    setTitle('');
    setPremise('');
    setObjective('');
    setNewArcOpen(false);
  };

  const addClock = () => {
    if (!clockLabel.trim()) return;
    props.dispatch({
      type: 'ADD_STORY_CLOCK',
      label: clockLabel,
      kind: clockKind,
      segments: clockSegments,
      onCompleteHint: clockHint.trim() || `${clockLabel.trim()} reaches its breaking point.`,
    });
    setClockLabel('');
    setClockHint('');
  };

  const advanceArc = async (arc: StoryArc, mode: AdvanceMode) => {
    const resolution = resolutionText[arc.id]?.trim() || 'Resolved the lead.';
    setBusy({ arcId: arc.id, mode });
    setMessages((current) => {
      const next = { ...current };
      delete next[arc.id];
      return next;
    });

    try {
      const result = await props.onAdvanceStoryArc(arc, resolution, mode);
      setMessages((current) => ({ ...current, [arc.id]: result }));
      if (result.ok) {
        setResolutionText((current) => ({ ...current, [arc.id]: '' }));
      }
    } catch (error) {
      setMessages((current) => ({
        ...current,
        [arc.id]: {
          ok: false,
          message: error instanceof Error ? error.message : 'The story beat could not be advanced.',
        },
      }));
    } finally {
      setBusy(null);
    }
  };

  const generateArc = async (mode: AdvanceMode) => {
    if (!props.onGenerateArcHook) return;
    setGenBusy(mode === 'llm' ? 'arc_llm' : 'arc_offline');
    setGenMsg(null);
    try {
      const res = await props.onGenerateArcHook(mode);
      setGenMsg(res);
    } catch (error) {
      setGenMsg({ ok: false, message: error instanceof Error ? error.message : 'Could not generate arc hook.' });
    } finally {
      setGenBusy(null);
    }
  };

  const generateContracts = async (mode: AdvanceMode) => {
    if (!props.onGenerateLocalContracts) return;
    setGenBusy(mode === 'llm' ? 'contract_llm' : 'contract_offline');
    setContractMsg(null);
    try {
      const res = await props.onGenerateLocalContracts(mode);
      setContractMsg(res);
    } catch (error) {
      setContractMsg({ ok: false, message: error instanceof Error ? error.message : 'Could not generate contracts.' });
    } finally {
      setGenBusy(null);
    }
  };

  return (
    <div>
      <PanelCard className="mb-4 border-amber-200/15">
        <PanelSectionTitle
          title="Active objectives"
          detail="Current story and contract leads, collected in one place."
          action={
            <Badge tone={objectiveCount > 0 ? 'gold' : 'neutral'}>
              {objectiveCount} {objectiveCount === 1 ? 'lead' : 'leads'}
            </Badge>
          }
        />

        {objectiveCount === 0 ? (
          <div className="rounded-xl bg-black/20 px-3 py-4 text-center">
            <Target size={19} className="mx-auto text-slate-600" />
            <p className="mt-2 text-sm font-semibold text-slate-300">No active objectives</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Generate an arc hook or local contracts below to add leads right away.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {activeArcs.map((arc) => {
              if (!arc.currentStage) return null;
              return (
                <button
                  key={arc.id}
                  type="button"
                  onClick={() => setTab('Story arcs')}
                  className="pressable flex min-h-11 w-full items-center gap-3 rounded-xl border border-violet-300/10 bg-violet-300/[0.035] px-3 py-3 text-left hover:border-violet-300/25"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="purple">{arc.arcType ? `${arc.arcType} arc` : 'Story arc'}</Badge>
                      <span className="text-xs font-semibold text-slate-400">{arc.title}</span>
                      {arc.deadlineDay !== undefined && (
                        <Badge tone="gold">Due D{arc.deadlineDay}</Badge>
                      )}
                    </div>
                    <p className="mt-2 text-sm font-bold text-slate-100">{arc.currentStage.title}</p>
                    <p className="mt-1 text-xs leading-5 text-amber-100/80">{arc.currentStage.objective}</p>
                  </div>
                  <ChevronRight size={17} className="shrink-0 text-slate-600" />
                </button>
              );
            })}
            {trackedContracts.map((quest) => {
              const turnInOk = canTurnInQuest(quest);
              return (
                <button
                  key={quest.id}
                  type="button"
                  onClick={() => setTab('Contracts')}
                  className="pressable flex min-h-11 w-full items-center gap-3 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-3 text-left hover:border-white/20"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={quest.status === 'completed' ? 'green' : 'gold'}>
                        {quest.status === 'completed' ? 'Ready to turn in' : 'Contract'}
                      </Badge>
                      <span className="text-sm font-bold text-slate-100">{quest.title}</span>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-slate-400">
                      {quest.status === 'completed'
                        ? turnInOk
                          ? 'Ready to turn in right here.'
                          : quest.giverName
                            ? `Return to ${quest.giverName} to claim rewards.`
                            : 'Return to a bounty board to claim rewards.'
                        : `${quest.progress}/${quest.requiredCount} ${quest.targetLabel}`}
                    </p>
                  </div>
                  <ChevronRight size={17} className="shrink-0 text-slate-600" />
                </button>
              );
            })}
          </div>
        )}
      </PanelCard>

      <div className="[&_button]:min-h-11">
        <PanelTabs
          value={tab}
          options={[
            { id: 'Director', label: 'Director' },
            { id: 'Story arcs', label: 'Story arcs' },
            { id: 'Contracts', label: 'Contracts' },
          ]}
          onChange={setTab}
        />
      </div>

      {tab === 'Director' && (
        <div className="space-y-3">
          <PanelCard className="space-y-4">
            <PanelSectionTitle
              title="Story director"
              detail="Controls pacing, prose length, danger, and live scene direction in the volatile prompt tail without breaking cache."
              action={
                <Badge tone="neutral">
                  <SlidersHorizontal size={11} className="mr-1 inline" />
                  {director.tensionPhase}
                </Badge>
              }
            />

            <SegmentedPills<StoryPacingMode>
              label="Pacing"
              value={director.pacing}
              options={[
                { id: 'slow_burn', label: 'Slow Burn' },
                { id: 'balanced', label: 'Balanced' },
                { id: 'fast_paced', label: 'Fast' },
              ]}
              onChange={(pacing) => props.dispatch({ type: 'UPDATE_STORY_DIRECTOR', patch: { pacing } })}
            />

            <SegmentedPills<ProseLengthPref>
              label="Response length"
              value={director.proseLength}
              options={[
                { id: 'short', label: 'Short' },
                { id: 'medium', label: 'Medium' },
                { id: 'detailed', label: 'Detailed' },
              ]}
              onChange={(proseLength) => props.dispatch({ type: 'UPDATE_STORY_DIRECTOR', patch: { proseLength } })}
            />

            <SegmentedPills<DangerLevel>
              label="Danger level"
              value={director.dangerLevel}
              options={[
                { id: 'story', label: 'Story' },
                { id: 'standard', label: 'Standard' },
                { id: 'hardcore', label: 'Hardcore' },
              ]}
              onChange={(dangerLevel) => props.dispatch({ type: 'UPDATE_STORY_DIRECTOR', patch: { dangerLevel } })}
            />

            <div>
              <label className="block text-xs font-semibold text-slate-300">
                Scene Direction / Author&apos;s Note
                <textarea
                  value={director.authorNote}
                  onChange={(e) =>
                    props.dispatch({ type: 'UPDATE_STORY_DIRECTOR', patch: { authorNote: e.target.value } })
                  }
                  rows={2}
                  placeholder="e.g., Keep the tavern tense; have the informant test the player's loyalty."
                  className="mt-1.5 w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm font-normal leading-5 text-slate-100 placeholder:text-slate-600 focus:border-amber-300/40 focus:outline-none"
                />
              </label>
              <p className="mt-1 text-[11px] text-slate-500">
                Arc beat cadence: {director.turnsSinceArcBeat} turn(s) since last beat · {director.turnsSinceEncounter} since encounter.
              </p>
            </div>

            <div>
              <div className="mb-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500">
                One-shot pacing nudge (next AI turn)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {NUDGE_CHIPS.map((chip) => {
                  const active = director.pendingNudge === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() =>
                        props.dispatch({
                          type: 'SET_DIRECTOR_NUDGE',
                          nudge: active ? null : chip.id,
                        })
                      }
                      className={`min-h-8 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'border-violet-300/50 bg-violet-400/20 text-violet-100'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </PanelCard>

          <PanelCard className="space-y-3">
            <PanelSectionTitle
              title="Story clocks"
              detail="Track escalating threats, mysteries, and opportunities. Filled clocks trigger an immediate director cue."
              action={<Badge tone="neutral">{clocks.length}</Badge>}
            />

            {clocks.length === 0 ? (
              <p className="rounded-xl bg-black/20 px-3 py-3 text-xs text-slate-500">
                No active clocks yet. Add one below or let the narrator emit `start_clock`.
              </p>
            ) : (
              <div className="space-y-2">
                {clocks.map((clock) => (
                  <div
                    key={clock.id}
                    className={`rounded-xl border px-3 py-2.5 ${
                      clock.completed
                        ? 'border-rose-400/35 bg-rose-400/[0.07]'
                        : 'border-white/[0.08] bg-black/20'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Clock size={12} className="text-amber-300" />
                          <span className="text-xs font-bold text-slate-100">{clock.label}</span>
                          <Badge tone={clock.kind === 'threat' ? 'red' : clock.kind === 'opportunity' ? 'green' : 'purple'}>
                            {clock.kind}
                          </Badge>
                          {clock.completed && <Badge tone="red">Triggered</Badge>}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1">
                          {Array.from({ length: clock.segments }).map((_, i) => (
                            <span
                              key={`${clock.id}_seg_${i}`}
                              className={`h-2.5 w-2.5 rounded-full border ${
                                i < clock.filled
                                  ? clock.kind === 'threat'
                                    ? 'border-rose-300 bg-rose-400'
                                    : clock.kind === 'opportunity'
                                      ? 'border-emerald-300 bg-emerald-400'
                                      : 'border-violet-300 bg-violet-400'
                                  : 'border-white/20 bg-transparent'
                              }`}
                            />
                          ))}
                          <span className="ml-1.5 font-mono text-[11px] font-bold text-slate-300">
                            {clock.filled}/{clock.segments}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400">{clock.onCompleteHint}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Decrement ${clock.label}`}
                          onClick={() => props.dispatch({ type: 'TICK_STORY_CLOCK', clockId: clock.id, delta: -1 })}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-200 hover:border-white/25"
                        >
                          <Minus size={13} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Increment ${clock.label}`}
                          onClick={() => props.dispatch({ type: 'TICK_STORY_CLOCK', clockId: clock.id, delta: 1 })}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-200 hover:border-white/25"
                        >
                          <Plus size={13} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${clock.label}`}
                          onClick={() => props.dispatch({ type: 'DELETE_STORY_CLOCK', clockId: clock.id })}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-400 hover:border-rose-400/35 hover:text-rose-200"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 rounded-xl border border-white/[0.06] bg-black/15 p-3">
              <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-500">Add clock</div>
              <input
                value={clockLabel}
                onChange={(e) => setClockLabel(e.target.value)}
                placeholder="Clock label (e.g., City Watch Suspicion)"
                className="min-h-9 w-full rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-amber-300/40 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={clockKind}
                  onChange={(e) => setClockKind(e.target.value as StoryClock['kind'])}
                  className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100 focus:outline-none"
                >
                  <option value="threat">Threat</option>
                  <option value="mystery">Mystery</option>
                  <option value="opportunity">Opportunity</option>
                </select>
                <select
                  value={clockSegments}
                  onChange={(e) => setClockSegments(Number(e.target.value) as 4 | 6 | 8)}
                  className="min-h-9 rounded-lg border border-white/10 bg-black/25 px-2 text-xs text-slate-100 focus:outline-none"
                >
                  <option value={4}>4 segments</option>
                  <option value={6}>6 segments</option>
                  <option value={8}>8 segments</option>
                </select>
              </div>
              <input
                value={clockHint}
                onChange={(e) => setClockHint(e.target.value)}
                placeholder="What happens when full?"
                className="min-h-9 w-full rounded-lg border border-white/10 bg-black/25 px-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-amber-300/40 focus:outline-none"
              />
              <ActionButton className="w-full" disabled={!clockLabel.trim()} onClick={addClock}>
                <Plus size={14} />
                Add Clock
              </ActionButton>
            </div>
          </PanelCard>
        </div>
      )}

      {tab === 'Story arcs' && (
        <div className="space-y-3">
          <PanelSectionTitle
            title="Story arcs"
            detail="Resolve each stage in your own words, or generate a new hook from current world context."
            action={
              <ActionButton
                variant={newArcOpen ? 'ghost' : 'secondary'}
                onClick={() => setNewArcOpen((open) => !open)}
                aria-expanded={newArcOpen}
                aria-controls="new-story-arc-form"
              >
                {newArcOpen ? <X size={16} /> : <Plus size={16} />}
                {newArcOpen ? 'Cancel' : 'New Arc'}
              </ActionButton>
            }
          />

          {props.onGenerateArcHook && (
            <div className="flex flex-col gap-2 min-[390px]:flex-row">
              <ActionButton
                variant="secondary"
                className="flex-1"
                disabled={genBusy !== null || props.llmBusy}
                onClick={() => void generateArc('llm')}
              >
                {genBusy === 'arc_llm' ? <LoaderCircle size={15} className="animate-spin" /> : <Sparkles size={15} />}
                Generate Arc Hook (AI)
              </ActionButton>
              <ActionButton
                className="flex-1"
                disabled={genBusy !== null}
                onClick={() => void generateArc('offline')}
              >
                {genBusy === 'arc_offline' ? <LoaderCircle size={15} className="animate-spin" /> : <Compass size={15} />}
                Offline Arc Hook
              </ActionButton>
            </div>
          )}
          {genMsg && <OperationMessage result={genMsg} />}

          {newArcOpen && (
            <PanelCard className="border-violet-300/20">
              <div id="new-story-arc-form" className="space-y-3">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-slate-100">Create a story arc</h3>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Only a title is required. Empty premise and objective fields receive useful defaults.
                  </p>
                </div>
                <label className="block text-xs font-semibold text-slate-300">
                  Title
                  <input
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="Arc title"
                    autoComplete="off"
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm font-normal text-slate-100 placeholder:text-slate-600 focus:border-violet-300/40 focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-300">
                  Premise <span className="font-normal text-slate-600">(optional)</span>
                  <textarea
                    value={premise}
                    onChange={(event) => setPremise(event.target.value)}
                    placeholder="What is this story about?"
                    rows={3}
                    className="mt-1.5 w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm font-normal leading-6 text-slate-100 placeholder:text-slate-600 focus:border-violet-300/40 focus:outline-none"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-300">
                  Opening objective <span className="font-normal text-slate-600">(optional)</span>
                  <input
                    value={objective}
                    onChange={(event) => setObjective(event.target.value)}
                    placeholder="What should the party do first?"
                    className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm font-normal text-slate-100 placeholder:text-slate-600 focus:border-violet-300/40 focus:outline-none"
                  />
                </label>
                <ActionButton variant="primary" className="w-full" disabled={!title.trim()} onClick={createArc}>
                  <Plus size={16} />
                  Create Arc
                </ActionButton>
              </div>
            </PanelCard>
          )}

          {arcs.length === 0 ? (
            <EmptyState
              icon={<BookOpen size={21} />}
              title="No story arcs yet"
              description="Generate a hook above or let the narrator introduce one during play."
              action={
                !newArcOpen ? (
                  <ActionButton onClick={() => setNewArcOpen(true)}>
                    <Plus size={16} />
                    Create your first arc
                  </ActionButton>
                ) : undefined
              }
            />
          ) : (
            arcs.map((arc) => {
              const arcBusy = busy?.arcId === arc.id ? busy.mode : null;
              return (
                <PanelCard key={arc.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {arc.arcType && <Badge tone="neutral">{arc.arcType}</Badge>}
                        {arc.deadlineDay !== undefined && (
                          <Badge tone="gold">Deadline D{arc.deadlineDay}</Badge>
                        )}
                      </div>
                      <h3 className="mt-1 font-serif text-xl font-semibold leading-7 text-white">{arc.title}</h3>
                      <p className="mt-1.5 text-sm leading-6 text-slate-400">{arc.premise}</p>
                    </div>
                    <Badge tone={arc.status === 'completed' ? 'green' : 'purple'} className="shrink-0">
                      {arc.status === 'completed' ? 'Completed' : 'Active'}
                    </Badge>
                  </div>

                  {arc.clues && arc.clues.length > 0 && (
                    <div className="mt-3 rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-3">
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-amber-200/70">
                        Discovered clues
                      </div>
                      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-300">
                        {arc.clues.map((clue, idx) => (
                          <li key={`${arc.id}-clue-${idx}`}>{clue}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {arc.completedStageSummaries.length > 0 && (
                    <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/20 p-3">
                      <PanelSectionTitle
                        title="Completed stages"
                        detail={`${arc.completedStageSummaries.length} ${arc.completedStageSummaries.length === 1 ? 'resolution' : 'resolutions'} recorded`}
                      />
                      <ol className="space-y-2.5">
                        {arc.completedStageSummaries.map((summary, index) => (
                          <li key={`${arc.id}-stage-${index}`} className="flex items-start gap-2.5 text-xs leading-5 text-slate-400">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-400/10 text-emerald-300">
                              <Check size={12} />
                            </span>
                            <span>{summary}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {arc.currentStage ? (
                    <div className="mt-4 rounded-xl border border-violet-300/15 bg-violet-300/[0.035] p-3">
                      <Badge tone="purple">Current stage</Badge>
                      <h4 className="mt-2.5 text-base font-bold text-slate-100">{arc.currentStage.title}</h4>
                      <p className="mt-1.5 text-sm leading-6 text-slate-400">{arc.currentStage.summary}</p>
                      <div className="mt-3 flex items-start gap-2 rounded-xl bg-black/25 px-3 py-2.5">
                        <Target size={16} className="mt-0.5 shrink-0 text-amber-200/80" />
                        <div>
                          <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-amber-200/60">Objective</div>
                          <p className="mt-1 text-sm leading-6 text-amber-50/90">{arc.currentStage.objective}</p>
                        </div>
                      </div>

                      <label className="mt-4 block text-xs font-semibold text-slate-300">
                        How did you resolve this stage?
                        <textarea
                          value={resolutionText[arc.id] ?? ''}
                          onChange={(event) =>
                            setResolutionText((current) => ({
                              ...current,
                              [arc.id]: event.target.value,
                            }))
                          }
                          placeholder="Describe the outcome, important choices, and consequences"
                          rows={3}
                          disabled={arcBusy !== null}
                          className="mt-1.5 w-full resize-none rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm font-normal leading-6 text-slate-100 placeholder:text-slate-600 focus:border-violet-300/40 focus:outline-none disabled:opacity-50"
                        />
                      </label>
                      <div className="mt-3 flex flex-col gap-2 min-[390px]:flex-row">
                        <ActionButton
                          variant="primary"
                          className="flex-1"
                          disabled={busy !== null || props.llmBusy}
                          onClick={() => void advanceArc(arc, 'llm')}
                        >
                          {arcBusy === 'llm' ? <LoaderCircle size={16} className="animate-spin" /> : <Sparkles size={16} />}
                          {arcBusy === 'llm' ? 'Directing...' : 'Director Beat AI'}
                        </ActionButton>
                        <ActionButton
                          className="flex-1"
                          disabled={busy !== null}
                          onClick={() => void advanceArc(arc, 'offline')}
                        >
                          {arcBusy === 'offline' ? <LoaderCircle size={16} className="animate-spin" /> : <BookOpen size={16} />}
                          {arcBusy === 'offline' ? 'Advancing...' : 'Offline Beat'}
                        </ActionButton>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-4 rounded-xl bg-black/20 px-3 py-3 text-xs leading-5 text-slate-500">
                      {arc.status === 'completed'
                        ? 'This arc is complete. Its resolutions remain here as a campaign record.'
                        : 'No current stage is available for this arc.'}
                    </p>
                  )}

                  {messages[arc.id] && (
                    <div className="mt-3">
                      <OperationMessage result={messages[arc.id]} />
                    </div>
                  )}
                </PanelCard>
              );
            })
          )}
        </div>
      )}

      {tab === 'Contracts' && (
        <div className="space-y-3">
          <PanelSectionTitle
            title="Contracts & bounties"
            detail="Generate local jobs grounded in your current location or track board postings."
          />

          {props.onGenerateLocalContracts && (
            <div className="flex flex-col gap-2 min-[390px]:flex-row">
              <ActionButton
                variant="secondary"
                className="flex-1"
                disabled={genBusy !== null || props.llmBusy}
                onClick={() => void generateContracts('llm')}
              >
                {genBusy === 'contract_llm' ? <LoaderCircle size={15} className="animate-spin" /> : <Sparkles size={15} />}
                Generate Local Contracts (AI)
              </ActionButton>
              <ActionButton
                className="flex-1"
                disabled={genBusy !== null}
                onClick={() => void generateContracts('offline')}
              >
                {genBusy === 'contract_offline' ? <LoaderCircle size={15} className="animate-spin" /> : <Compass size={15} />}
                Offline Contracts
              </ActionButton>
            </div>
          )}
          {contractMsg && <OperationMessage result={contractMsg} />}

          <div className={`flex items-start gap-2.5 rounded-xl border px-3 py-3 text-xs leading-5 ${boardHere ? 'border-emerald-400/15 bg-emerald-400/[0.04] text-emerald-100/70' : 'border-white/[0.08] bg-white/[0.03] text-slate-300'}`}>
            <MapPin size={16} className="mt-0.5 shrink-0" />
            <p>
              {boardHere
                ? `${node?.name} has a bounty board. Completed contracts can be turned in here.`
                : 'Dynamic contracts marked "anywhere" can be turned in directly from this Journal; board bounties require a bounty board.'}
            </p>
          </div>

          {visibleContracts.length === 0 ? (
            <EmptyState
              icon={<ScrollText size={21} />}
              title={bounties.length > 0 ? 'All contracts are turned in' : 'No contracts available'}
              description="Generate local contracts above, or check back after the daily 06:00 refresh."
            />
          ) : (
            visibleContracts.map((quest) => {
              const rewardItem = quest.rewardItemId
                ? getItemDef(props.pack, quest.rewardItemId)?.name ?? quest.rewardItemId
                : null;
              const turnInOk = canTurnInQuest(quest);
              return (
                <PanelCard key={quest.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        {quest.isDynamic && <Badge tone="purple">Dynamic</Badge>}
                        {quest.difficulty && <Badge tone="neutral">{quest.difficulty}</Badge>}
                        {quest.category && <Badge tone="neutral">{quest.category}</Badge>}
                        {quest.expiresOnDay !== undefined && (
                          <Badge tone="gold">Due D{quest.expiresOnDay}</Badge>
                        )}
                      </div>
                      <h3 className="text-base font-bold leading-6 text-slate-100">{quest.title}</h3>
                      <p className="mt-1.5 text-sm leading-6 text-slate-400">{quest.description}</p>
                      {quest.giverName && (
                        <p className="mt-1 text-xs text-slate-500">Giver: {quest.giverName}</p>
                      )}
                    </div>
                    <Badge
                      tone={quest.status === 'completed' ? 'green' : quest.status === 'active' ? 'gold' : 'neutral'}
                      className="shrink-0"
                    >
                      {quest.status === 'available'
                        ? 'Available'
                        : quest.status === 'active'
                          ? 'In progress'
                          : quest.status === 'completed'
                            ? 'Ready'
                            : 'Turned in'}
                    </Badge>
                  </div>

                  <div className="mt-4 rounded-xl bg-black/20 p-3">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-semibold text-slate-400">Progress</span>
                      <span className="font-mono font-bold text-slate-200">
                        {quest.progress}/{quest.requiredCount}
                      </span>
                    </div>
                    <div
                      className="mt-2 h-1.5 overflow-hidden rounded-full bg-black/40"
                      role="progressbar"
                      aria-label={`${quest.title} progress`}
                      aria-valuemin={0}
                      aria-valuemax={quest.requiredCount}
                      aria-valuenow={Math.min(quest.progress, quest.requiredCount)}
                    >
                      <div
                        className={`h-full rounded-full ${quest.status === 'completed' ? 'bg-emerald-400' : 'bg-amber-300'}`}
                        style={{ width: `${percent(quest.progress, quest.requiredCount)}%` }}
                      />
                    </div>
                    <p className="mt-2 text-xs leading-5 text-slate-500">{quest.targetLabel}</p>
                  </div>

                  <div className="mt-3">
                    <div className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.15em] text-slate-600">Rewards</div>
                    <div className="flex flex-wrap gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-300/[0.07] px-2.5 py-1.5 text-xs font-semibold text-amber-200">
                        <Coins size={13} />
                        {quest.rewardGold} {currLabel}
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-sky-300/[0.07] px-2.5 py-1.5 text-xs font-semibold text-sky-200">
                        <Star size={13} />
                        {quest.rewardXp} XP per member
                      </span>
                      {rewardItem && (
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-300/[0.07] px-2.5 py-1.5 text-xs font-semibold text-emerald-200">
                          <Package size={13} />
                          {quest.rewardItemQty ?? 1} {rewardItem}
                        </span>
                      )}
                    </div>
                  </div>

                  {quest.status === 'available' && (
                    <ActionButton
                      variant="primary"
                      className="mt-4 w-full"
                      onClick={() => props.dispatch({ type: 'ACCEPT_BOUNTY', questId: quest.id })}
                    >
                      <Plus size={16} />
                      Accept Contract
                    </ActionButton>
                  )}
                  {quest.status === 'active' && (
                    <p className="mt-4 text-center text-xs leading-5 text-slate-500">
                      Progress updates automatically during play and combat.
                    </p>
                  )}
                  {quest.status === 'completed' && (
                    <div className="mt-4">
                      <ActionButton
                        variant="primary"
                        className="w-full"
                        disabled={!turnInOk}
                        onClick={() => props.dispatch({ type: 'TURN_IN_BOUNTY', questId: quest.id })}
                      >
                        <CheckCircle2 size={16} />
                        Turn In
                      </ActionButton>
                      {!turnInOk && (
                        <p className="mt-2 text-center text-xs leading-5 text-amber-200/70">
                          {quest.giverName
                            ? `Return to ${quest.giverName} to claim this reward.`
                            : 'Turn-in requires a bounty board.'}
                        </p>
                      )}
                    </div>
                  )}
                </PanelCard>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
