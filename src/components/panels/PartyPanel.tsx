import { useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  AtSign,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  LoaderCircle,
  MessageCircle,
  Plus,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { findWorldNode, getSkillDef } from '../../engine';
import { Entity, Role } from '../../types/game';
import { PortraitFrame } from '../PortraitFrame';
import { ActionButton, Badge, EmptyState, IconButton } from '../ui/AppUI';
import {
  AttributeGrid,
  DerivedStats,
  DynamicEntityFields,
  EntityHero,
  EquipmentGrid,
  PanelCard,
  PanelSectionTitle,
  PhysicalProfileGrid,
  StatAllocator,
} from './PanelShared';
import { SkillTreePanel } from './SkillTreePanel';
import { DrawerProps } from './types';

type OperationResult = { ok: boolean; message: string };
type RecruitMode = 'llm' | 'offline';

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

function lowestHealthPartyMemberId(props: DrawerProps, fallback: string): string {
  const members = props.state.partyIds
    .map((id) => props.state.entities[id])
    .filter((entity): entity is Entity => Boolean(entity && !entity.dead));

  return (
    [...members].sort(
      (a, b) =>
        a.pools.hp / (a.derived.max_hp || 1) - b.pools.hp / (b.derived.max_hp || 1),
    )[0]?.id ?? fallback
  );
}

function PartyMemberCard({
  props,
  entity,
  expanded,
  onToggleDetails,
}: {
  props: DrawerProps;
  entity: Entity;
  expanded: boolean;
  onToggleDetails: () => void;
}) {
  const inCombat = Boolean(props.state.combat?.active);
  const detailsId = `party-member-details-${entity.id}`;
  const outOfCombatSkills = (entity.equippedSkillIds?.length ? entity.equippedSkillIds : entity.skillIds)
    .map((skillId) => getSkillDef(props.pack, skillId, null, entity))
    .filter((skill) => skill?.canUseOutOfCombat);

  return (
    <PanelCard>
      <EntityHero
        props={props}
        entity={entity}
        rightSlot={
          <Badge tone={entity.isPlayer ? 'gold' : 'blue'}>
            {entity.isPlayer ? 'You' : 'Active'}
          </Badge>
        }
      />

      {!entity.isPlayer && (
        <div className="mt-3 flex flex-wrap gap-2">
          {props.onSetTarget && (
            <ActionButton
              className="flex-1"
              onClick={() => {
                props.onSetTarget?.(entity.id);
                props.onClose();
              }}
              aria-label={`Set ${entity.name} as target`}
            >
              <AtSign size={15} />
              Set target
            </ActionButton>
          )}
          {!inCombat && (
            <ActionButton
              className="flex-1"
              onClick={() =>
                props.dispatch({ type: 'TOGGLE_COMPANION', entityId: entity.id })
              }
            >
              Bench
            </ActionButton>
          )}
        </div>
      )}

      <ActionButton
        variant="ghost"
        className="mt-3 w-full justify-between border border-white/[0.07] bg-black/15"
        onClick={onToggleDetails}
        aria-expanded={expanded}
        aria-controls={detailsId}
      >
        <span>{expanded ? 'Hide character details' : 'Show character details'}</span>
        {expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
      </ActionButton>

      {expanded && (
        <div id={detailsId} className="mt-4 space-y-5 border-t border-white/[0.07] pt-4">
          <div>
            <PanelSectionTitle
              title="Attributes"
              detail="Base attributes before equipment and effects."
              action={
                !entity.isPlayer ? (
                  <button
                    type="button"
                    onClick={() =>
                      props.dispatch({
                        type: 'SET_ENTITY_BUILD_MODE',
                        entityId: entity.id,
                        mode: (entity.buildMode ?? 'auto') === 'auto' ? 'manual' : 'auto',
                      })
                    }
                    className="rounded-lg border border-white/15 bg-black/30 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-slate-200 hover:border-amber-300/40"
                  >
                    Build: {(entity.buildMode ?? 'auto') === 'auto' ? 'Auto' : 'Manual'}
                  </button>
                ) : undefined
              }
            />
            <AttributeGrid props={props} entity={entity} />
            <StatAllocator props={props} entity={entity} />
          </div>

          <div>
            <PanelSectionTitle
              title="Derived stats"
              action={<Badge>Band: {entity.defaultBand}</Badge>}
            />
            <DerivedStats entity={entity} />
          </div>

          <div>
            <PanelSectionTitle title="Equipment" detail="Unequip an item to return it to the inventory." />
            <EquipmentGrid props={props} entity={entity} />
          </div>

          <div>
            <PanelSectionTitle
              title="Skills & Tree"
              detail={
                (entity.buildMode ?? 'auto') === 'auto'
                  ? 'Auto-build enabled (spends SP on level-up). Switch Build above to Manual to customize.'
                  : 'Manual build — unlock nodes & arrange active loadout.'
              }
            />
            <SkillTreePanel props={props} entity={entity} />
          </div>

          <div>
            <PanelSectionTitle
              title="Out-of-combat skills"
              detail={inCombat ? 'These skills become usable again after combat.' : 'The party member with the lowest health percentage is targeted automatically.'}
            />
            {outOfCombatSkills.length === 0 ? (
              <p className="rounded-xl bg-black/20 px-3 py-3 text-xs leading-5 text-slate-500">
                No out-of-combat skills are available for this character.
              </p>
            ) : (
              <div className="space-y-2">
                {outOfCombatSkills.map((skill) => {
                  if (!skill) return null;
                  const lacksMp = entity.pools.mp < skill.mpCost;
                  return (
                    <div key={skill.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-sm font-bold text-sky-200">
                          <Sparkles size={14} />
                          {skill.name}
                        </span>
                        <Badge tone="blue">{skill.mpCost} MP</Badge>
                      </div>
                      <p className="mt-2 text-xs leading-5 text-slate-400">{skill.description}</p>
                      <ActionButton
                        className="mt-3 w-full"
                        disabled={inCombat || lacksMp}
                        onClick={() =>
                          props.dispatch({
                            type: 'USE_SKILL_OOC',
                            actorId: entity.id,
                            skillId: skill.id,
                            targetId: lowestHealthPartyMemberId(props, entity.id),
                          })
                        }
                      >
                        Use {skill.name}
                      </ActionButton>
                      {!inCombat && lacksMp && (
                        <p className="mt-2 text-center text-xs text-amber-200/70">Not enough MP.</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <PanelSectionTitle
              title="Gambit priority"
              detail="Highest priority first. Select a rule to enable or disable it."
            />
            {entity.gambits.length === 0 ? (
              <p className="rounded-xl bg-black/20 px-3 py-3 text-xs leading-5 text-slate-500">
                No combat gambits are configured for this character.
              </p>
            ) : (
              <div className="space-y-2">
                {entity.gambits.map((gambit, index) => (
                  <div
                    key={gambit.id}
                    className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-black/20 p-2"
                  >
                    <button
                      type="button"
                      aria-pressed={gambit.enabled}
                      onClick={() =>
                        props.dispatch({
                          type: 'TOGGLE_GAMBIT',
                          entityId: entity.id,
                          gambitId: gambit.id,
                        })
                      }
                      className="pressable flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-left"
                    >
                      <span className="shrink-0 font-mono text-xs font-bold text-slate-600">
                        {index + 1}
                      </span>
                      <span className={`min-w-0 flex-1 text-xs font-semibold leading-5 ${gambit.enabled ? 'text-slate-200' : 'text-slate-500 line-through'}`}>
                        {gambit.label}
                      </span>
                      <Badge tone={gambit.enabled ? 'green' : 'neutral'}>
                        {gambit.enabled ? 'On' : 'Off'}
                      </Badge>
                    </button>
                    <div className="flex shrink-0 gap-1">
                      <IconButton
                        label={`Move ${gambit.label} up`}
                        disabled={index === 0}
                        onClick={() =>
                          props.dispatch({
                            type: 'MOVE_GAMBIT',
                            entityId: entity.id,
                            gambitId: gambit.id,
                            direction: 'up',
                          })
                        }
                      >
                        <ArrowUp size={16} />
                      </IconButton>
                      <IconButton
                        label={`Move ${gambit.label} down`}
                        disabled={index === entity.gambits.length - 1}
                        onClick={() =>
                          props.dispatch({
                            type: 'MOVE_GAMBIT',
                            entityId: entity.id,
                            gambitId: gambit.id,
                            direction: 'down',
                          })
                        }
                      >
                        <ArrowDown size={16} />
                      </IconButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {!entity.isPlayer && (
            <>
              <div>
                <PanelSectionTitle
                  title="Physical profile"
                  detail="Neutral reference facts injected cleanly into prompts and portrait tags."
                />
                <PhysicalProfileGrid props={props} entity={entity} />
              </div>
              <div>
                <PanelSectionTitle
                  title="Companion sheet"
                  detail="Editable roleplay fields and memories from this location."
                />
                <DynamicEntityFields props={props} entity={entity} />
              </div>
            </>
          )}
        </div>
      )}
    </PanelCard>
  );
}

function RecruitCompanion({ props }: { props: DrawerProps }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('DPS');
  const [concept, setConcept] = useState('');
  const [addToParty, setAddToParty] = useState(true);
  const [busy, setBusy] = useState<RecruitMode | null>(null);
  const [result, setResult] = useState<OperationResult | null>(null);

  const recruit = async (mode: RecruitMode) => {
    setBusy(mode);
    setResult(null);
    try {
      const response = await props.onRecruitCompanion({
        name: name.trim(),
        role,
        concept: concept.trim(),
        addToParty,
        mode,
      });
      setResult(response);
      if (response.ok) {
        setName('');
        setConcept('');
      }
    } catch (error) {
      setResult({
        ok: false,
        message: error instanceof Error ? error.message : 'Companion recruitment failed. Please try again.',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <PanelCard>
      <PanelSectionTitle
        title="Recruit companion"
        detail="Create a fully developed companion with AI, or make an offline draft without an API call."
        action={
          open ? (
            <ActionButton variant="ghost" onClick={() => setOpen(false)} aria-label="Close recruit companion form">
              <X size={16} />
              Close
            </ActionButton>
          ) : undefined
        }
      />

      {!open ? (
        <ActionButton className="w-full" disabled={Boolean(props.state.combat?.active)} onClick={() => setOpen(true)}>
          <UserPlus size={17} />
          {props.state.combat?.active ? 'Recruit unavailable in combat' : 'Recruit a companion'}
        </ActionButton>
      ) : (
        <div className="space-y-3 border-t border-white/[0.07] pt-4">
          <div className="grid grid-cols-1 gap-3 min-[390px]:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-300">
              Name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Companion name"
                autoComplete="off"
                disabled={busy !== null}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm font-normal text-slate-100 placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none disabled:opacity-50"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-300">
              Role
              <select
                value={role}
                onChange={(event) => setRole(event.target.value as Role)}
                disabled={busy !== null}
                className="mt-1.5 min-h-11 w-full rounded-xl border border-white/10 bg-[#151a23] px-3 py-2 text-sm font-normal text-slate-100 focus:border-amber-200/40 focus:outline-none disabled:opacity-50"
              >
                <option value="DPS">DPS</option>
                <option value="Tank">Tank</option>
                <option value="Healer">Healer</option>
                <option value="Support">Support</option>
              </select>
            </label>
          </div>

          <label className="block text-xs font-semibold text-slate-300">
            Concept
            <textarea
              value={concept}
              onChange={(event) => setConcept(event.target.value)}
              placeholder="Background, personality, appearance, or a story hook"
              rows={3}
              disabled={busy !== null}
              className="mt-1.5 w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm font-normal leading-6 text-slate-100 placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none disabled:opacity-50"
            />
          </label>

          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-black/20 px-3 py-2 text-xs leading-5 text-slate-300">
            <input
              type="checkbox"
              checked={addToParty}
              onChange={(event) => setAddToParty(event.target.checked)}
              disabled={busy !== null}
              className="h-5 w-5 shrink-0 accent-amber-300"
            />
            <span>
              Join the active party immediately
              <span className="block text-slate-500">Otherwise, the companion is added to the bench.</span>
            </span>
          </label>

          <div className="flex flex-col gap-2 min-[390px]:flex-row">
            <ActionButton
              variant="primary"
              className="flex-1"
              disabled={!name.trim() || busy !== null || props.llmBusy}
              onClick={() => void recruit('llm')}
            >
              {busy === 'llm' ? <LoaderCircle size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {busy === 'llm' ? 'Recruiting...' : 'Recruit with AI'}
            </ActionButton>
            <ActionButton
              className="flex-1"
              disabled={!name.trim() || busy !== null}
              onClick={() => void recruit('offline')}
            >
              {busy === 'offline' ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} />}
              {busy === 'offline' ? 'Creating...' : 'Offline draft'}
            </ActionButton>
          </div>

          {props.llmBusy && busy !== 'llm' && (
            <p className="text-xs leading-5 text-slate-500">Another AI request is in progress. Offline drafting remains available.</p>
          )}
          {result && <OperationMessage result={result} />}
        </div>
      )}
    </PanelCard>
  );
}

export function PartyPanel(props: DrawerProps) {
  const { state } = props;
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const node = findWorldNode(props.pack, state, state.currentNodeId);
  const activeParty = state.partyIds
    .map((id) => state.entities[id])
    .filter((entity): entity is Entity => Boolean(entity));
  const allCompanions = Object.values(state.entities).filter(
    (entity) => !entity.isPlayer && !entity.isEnemy,
  );
  const benchedCompanions = allCompanions.filter((entity) =>
    state.benchedCompanionIds.includes(entity.id),
  );
  const inCombat = Boolean(state.combat?.active);

  return (
    <div className="space-y-3">
      <PanelSectionTitle
        title="Active party"
        detail={inCombat ? 'Party changes are unavailable during combat.' : 'Manage targets, companions, equipment, and tactics.'}
        action={<Badge tone="gold">{activeParty.length} traveling</Badge>}
      />

      {activeParty.length === 0 ? (
        <EmptyState
          icon={<Users size={21} />}
          title="No active party members"
          description="Add a benched companion below before continuing the journey."
        />
      ) : (
        activeParty.map((entity) => (
          <PartyMemberCard
            key={entity.id}
            props={props}
            entity={entity}
            expanded={Boolean(expandedIds[entity.id])}
            onToggleDetails={() =>
              setExpandedIds((current) => ({
                ...current,
                [entity.id]: !current[entity.id],
              }))
            }
          />
        ))
      )}

      <PanelCard>
        <PanelSectionTitle
          title="People nearby"
          detail={node ? `NPCs present in ${node.name}. Select a portrait to edit it.` : 'NPCs at the current location.'}
        />
        {!node || node.ambientNpcs.length === 0 ? (
          <EmptyState
            icon={<Users size={21} />}
            title="No other characters are present"
            description="People you meet at this location will appear here for conversation and targeting."
          />
        ) : (
          <div className="space-y-2.5">
            {node.ambientNpcs.map((npc) => (
              <div key={npc.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    title={`Change portrait for ${npc.name}`}
                    aria-label={`Change portrait for ${npc.name}`}
                    onClick={() =>
                      props.onOpenPortrait({
                        targetKind: 'ambient',
                        targetId: npc.id,
                        name: npc.name,
                        role: 'NPC',
                        monogram: npc.name.slice(0, 1).toUpperCase(),
                        accentColor: '#94a3b8',
                      })
                    }
                    className="pressable group relative w-[68px] shrink-0"
                  >
                    <PortraitFrame
                      entity={{
                        id: npc.id,
                        name: npc.name,
                        role: 'NPC',
                        monogram: npc.name.slice(0, 1).toUpperCase(),
                        accentColor: '#94a3b8',
                      }}
                      overrides={state.portraitOverrides}
                      variant="stage"
                      className="no-role-pill group-hover:border-amber-200/60"
                    />
                    <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-[#171c25] text-amber-200">
                      <Camera size={11} />
                    </span>
                  </button>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <h4 className="text-sm font-bold text-slate-100">{npc.name}</h4>
                    <p className="mt-1 text-xs leading-5 text-slate-400">{npc.blurb}</p>
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  <ActionButton
                    className="flex-1"
                    onClick={() => props.dispatch({ type: 'TALK_AMBIENT', npcId: npc.id })}
                  >
                    <MessageCircle size={15} />
                    Talk
                  </ActionButton>
                  {props.onSetTarget && (
                    <ActionButton
                      className="flex-1"
                      aria-label={`Set ${npc.name} as target`}
                      onClick={() => {
                        props.onSetTarget?.(npc.id);
                        props.onClose();
                      }}
                    >
                      <AtSign size={15} />
                      Set target
                    </ActionButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </PanelCard>

      {benchedCompanions.length > 0 && (
        <PanelCard>
          <PanelSectionTitle
            title="Benched companions"
            detail={inCombat ? 'Companions can rejoin after combat.' : 'Add a companion to bring them into the active party.'}
          />
          <div className="space-y-2.5">
            {benchedCompanions.map((companion) => (
              <div key={companion.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="min-w-0 flex-1 text-sm font-bold text-slate-100">{companion.name}</h4>
                  <Badge>{companion.role}</Badge>
                  <Badge tone="blue">Level {companion.level}</Badge>
                </div>
                <ActionButton
                  className="mt-3 w-full"
                  disabled={inCombat}
                  onClick={() =>
                    props.dispatch({ type: 'TOGGLE_COMPANION', entityId: companion.id })
                  }
                >
                  <UserPlus size={16} />
                  Add to Party
                </ActionButton>
              </div>
            ))}
          </div>
        </PanelCard>
      )}

      <RecruitCompanion props={props} />
    </div>
  );
}
