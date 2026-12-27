import { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Coins,
  LoaderCircle,
  MapPin,
  Package,
  Plus,
  ScrollText,
  Sparkles,
  Star,
  Target,
  X,
} from 'lucide-react';
import { findWorldNode, getItemDef } from '../../engine';
import { percent } from '../../lib/utils';
import { StoryArc } from '../../types/game';
import { ActionButton, Badge, EmptyState } from '../ui/AppUI';
import { PanelCard, PanelSectionTitle, PanelTabs } from './PanelShared';
import { DrawerProps } from './types';

type JournalTab = 'Story arcs' | 'Contracts';
type AdvanceMode = 'llm' | 'offline';
type OperationResult = { ok: boolean; message: string };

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

export function JournalPanel(props: DrawerProps) {
  const [tab, setTab] = useState<JournalTab>('Story arcs');
  const [newArcOpen, setNewArcOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [premise, setPremise] = useState('');
  const [objective, setObjective] = useState('');
  const [resolutionText, setResolutionText] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<{ arcId: string; mode: AdvanceMode } | null>(null);
  const [messages, setMessages] = useState<Record<string, OperationResult>>({});

  const arcs = props.state.storyArcs ?? [];
  const bounties = props.state.bounties ?? [];
  const node = findWorldNode(props.pack, props.state, props.state.currentNodeId);
  const activeArcs = arcs.filter((arc) => arc.status === 'active');
  const trackedContracts = bounties.filter(
    (quest) => quest.status === 'active' || quest.status === 'completed',
  );
  const objectiveCount =
    activeArcs.filter((arc) => arc.currentStage).length + trackedContracts.length;
  const visibleContracts = bounties.filter((quest) => quest.status !== 'turned_in');
  const canTurnIn = Boolean(node?.hasBountyBoard);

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
          message: error instanceof Error ? error.message : 'The story beat could not be advanced. Please try again.',
        },
      }));
    } finally {
      setBusy(null);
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
              Create a story arc or accept a contract to add a lead here.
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
                      <Badge tone="purple">Story arc</Badge>
                      <span className="text-xs font-semibold text-slate-400">{arc.title}</span>
                    </div>
                    <p className="mt-2 text-sm font-bold text-slate-100">{arc.currentStage.title}</p>
                    <p className="mt-1 text-xs leading-5 text-amber-100/80">{arc.currentStage.objective}</p>
                  </div>
                  <ChevronRight size={17} className="shrink-0 text-slate-600" />
                </button>
              );
            })}
            {trackedContracts.map((quest) => (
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
                      ? canTurnIn
                        ? `Turn in at ${node?.name ?? 'this bounty board'}.`
                        : 'Return to a bounty board to claim the rewards.'
                      : `${quest.progress}/${quest.requiredCount} ${quest.targetLabel}`}
                  </p>
                </div>
                <ChevronRight size={17} className="shrink-0 text-slate-600" />
              </button>
            ))}
          </div>
        )}
      </PanelCard>

      <div className="[&_button]:min-h-11">
        <PanelTabs
          value={tab}
          options={[
            { id: 'Story arcs', label: 'Story arcs' },
            { id: 'Contracts', label: 'Contracts' },
          ]}
          onChange={setTab}
        />
      </div>

      {tab === 'Story arcs' ? (
        <div className="space-y-3">
          <PanelSectionTitle
            title="Story arcs"
            detail="Resolve each stage in your own words, then let the Director continue the story."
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
              description="Story arcs track multi-stage objectives, resolutions, and consequences as your campaign develops."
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
                      <h3 className="font-serif text-xl font-semibold leading-7 text-white">{arc.title}</h3>
                      <p className="mt-2 text-sm leading-6 text-slate-400">{arc.premise}</p>
                    </div>
                    <Badge tone={arc.status === 'completed' ? 'green' : 'purple'} className="shrink-0">
                      {arc.status === 'completed' ? 'Completed' : 'Active'}
                    </Badge>
                  </div>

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
                      <p className="mt-1.5 text-xs leading-5 text-slate-600">
                        If left blank, the stage is recorded as “Resolved the lead.”
                      </p>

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
                      {props.llmBusy && arcBusy !== 'llm' && (
                        <p className="mt-2 text-xs leading-5 text-slate-500">Another AI request is in progress. Offline beats remain available.</p>
                      )}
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
      ) : (
        <div className="space-y-3">
          <PanelSectionTitle
            title="Repeatable contracts"
            detail="Contracts reset daily at 06:00 and require no API tokens."
          />

          <div className={`flex items-start gap-2.5 rounded-xl border px-3 py-3 text-xs leading-5 ${canTurnIn ? 'border-emerald-400/15 bg-emerald-400/[0.04] text-emerald-100/70' : 'border-amber-300/15 bg-amber-300/[0.04] text-amber-100/70'}`}>
            <MapPin size={16} className="mt-0.5 shrink-0" />
            <p>
              {canTurnIn
                ? `${node?.name} has a bounty board. Completed contracts can be turned in here.`
                : 'This location has no bounty board. Return to a bounty board, such as the one at the Guild Hall, to turn in completed contracts.'}
            </p>
          </div>

          {visibleContracts.length === 0 ? (
            <EmptyState
              icon={<ScrollText size={21} />}
              title={bounties.length > 0 ? 'All contracts are turned in' : 'No contracts available'}
              description="New repeatable contracts appear with the daily 06:00 refresh. Check back after resting or continuing your journey."
            />
          ) : (
            visibleContracts.map((quest) => {
              const rewardItem = quest.rewardItemId
                ? getItemDef(props.pack, quest.rewardItemId)?.name ?? quest.rewardItemId
                : null;
              return (
                <PanelCard key={quest.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold leading-6 text-slate-100">{quest.title}</h3>
                      <p className="mt-1.5 text-sm leading-6 text-slate-400">{quest.description}</p>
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
                        {quest.rewardGold} gold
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
                      Progress updates automatically as you play.
                    </p>
                  )}
                  {quest.status === 'completed' && (
                    <div className="mt-4">
                      <ActionButton
                        variant="primary"
                        className="w-full"
                        disabled={!canTurnIn}
                        onClick={() => props.dispatch({ type: 'TURN_IN_BOUNTY', questId: quest.id })}
                      >
                        <CheckCircle2 size={16} />
                        Turn In
                      </ActionButton>
                      {!canTurnIn && (
                        <p className="mt-2 text-center text-xs leading-5 text-amber-200/70">
                          Turn-in is unavailable until you reach a bounty board.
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
