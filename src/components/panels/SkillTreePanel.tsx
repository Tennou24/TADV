import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Lock,
  Maximize2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  canUnlockSkillNode,
  ensureEntitySkillTree,
  getMaxActiveSkillSlots,
  getSkillDef,
} from '../../engine';
import { cn } from '../../lib/utils';
import { CombatVisualElement, Entity, SkillTreeNode } from '../../types/game';
import { ActionButton, Badge } from '../ui/AppUI';
import { DrawerProps } from './types';

function elementDotColor(el?: CombatVisualElement): string {
  switch (el) {
    case 'fire':
      return '#fb923c';
    case 'ice':
      return '#67e8f9';
    case 'lightning':
      return '#fde047';
    case 'cyber':
      return '#22d3ee';
    case 'void':
      return '#a855f7';
    case 'bleed':
      return '#fb7185';
    case 'acid':
      return '#84cc16';
    case 'radiant':
      return '#fde047';
    case 'heal':
      return '#34d399';
    case 'shield':
      return '#60a5fa';
    case 'buff':
      return '#fbbf24';
    case 'debuff':
      return '#c084fc';
    default:
      return '#cbd5e1';
  }
}

export function SkillTreePanel({ props, entity }: { props: DrawerProps; entity: Entity }) {
  const readyEntity = useMemo(() => ensureEntitySkillTree(entity), [entity]);
  const tree = readyEntity.skillTree!;
  const maxSlots = readyEntity.maxActiveSkillSlots ?? getMaxActiveSkillSlots(readyEntity.level);
  const equippedIds = readyEntity.equippedSkillIds ?? [];
  const unspentSp = readyEntity.unspentSkillPoints ?? 0;

  const [activePathIdx, setActivePathIdx] = useState<0 | 1 | 2>(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(tree.paths[0].nodes[0].id);
  const [fullViewOpen, setFullViewOpen] = useState(false);
  const [aiStatus, setAiStatus] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);

  const selectedNode: SkillTreeNode = useMemo(() => {
    for (const p of tree.paths) {
      const found = p.nodes.find((n) => n.id === selectedNodeId);
      if (found) return found;
    }
    return tree.paths[activePathIdx].nodes[0];
  }, [tree, selectedNodeId, activePathIdx]);

  const activePath = tree.paths[activePathIdx];
  const unlockCheck = canUnlockSkillNode(readyEntity, selectedNode.id);
  const isSelectedEquipped =
    selectedNode.kind === 'active' &&
    Boolean(selectedNode.skillDef && equippedIds.includes(selectedNode.skillDef.id));

  const handlePersonalize = async () => {
    if (!props.onPersonalizeSkillTree) return;
    setAiBusy(true);
    setAiStatus(null);
    try {
      const res = await props.onPersonalizeSkillTree(readyEntity.id);
      setAiStatus(res.message);
    } finally {
      setAiBusy(false);
    }
  };

  const renderNodeButton = (node: SkillTreeNode, themeColor: string, compact = false) => {
    const check = canUnlockSkillNode(readyEntity, node.id);
    const equipped = Boolean(node.skillDef && equippedIds.includes(node.skillDef.id));
    const selected = selectedNode.id === node.id;
    const isCapstone = node.tier === 10;
    const isPassive = node.kind === 'passive';

    return (
      <button
        key={node.id}
        type="button"
        onClick={() => {
          setSelectedNodeId(node.id);
          setActivePathIdx(node.pathIndex);
        }}
        className={cn(
          'pressable relative flex items-center gap-2 border text-left transition',
          compact ? 'w-full rounded-xl p-1.5' : 'w-full px-3 py-2',
          isPassive ? 'rounded-full' : 'rounded-xl',
          isCapstone && 'ring-1 ring-amber-300/60',
          selected
            ? 'border-amber-200 bg-amber-200/[0.12]'
            : node.unlocked
              ? equipped
                ? 'border-emerald-300/50 bg-emerald-500/12'
                : 'border-white/20 bg-white/[0.06]'
              : check.ok
                ? 'border-sky-300/50 bg-sky-500/[0.08]'
                : 'border-white/[0.06] bg-black/30 opacity-60',
        )}
      >
        <span
          className={cn(
            'flex shrink-0 items-center justify-center border text-[9px] font-black',
            compact ? 'h-6 w-6' : 'h-7 w-7',
            isPassive ? 'rounded-full' : 'rounded-lg',
          )}
          style={{
            borderColor: node.unlocked ? themeColor : 'rgba(255,255,255,0.18)',
            backgroundColor: node.unlocked ? `${themeColor}22` : 'rgba(0,0,0,0.35)',
            color: node.unlocked ? themeColor : '#94a3b8',
          }}
        >
          {node.unlocked ? `T${node.tier}` : check.ok ? node.spCost : <Lock size={10} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1">
            <span className={cn('truncate font-bold text-slate-100', compact ? 'text-[9px]' : 'text-[11px]')}>
              {node.name}
            </span>
            {equipped && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />}
          </div>
          {!compact && (
            <div className="flex items-center gap-1.5 text-[9px] text-slate-400">
              <span className="uppercase">{isCapstone ? 'Capstone' : node.kind}</span>
              {node.skillDef && (
                <span>
                  · {node.skillDef.mpCost} MP · {node.skillDef.cooldown}t · {node.skillDef.range}
                </span>
              )}
              {!node.unlocked && <span className="text-amber-200/80">· {node.spCost} SP</span>}
            </div>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-3">
      {/* Header + SP Counter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone={unspentSp > 0 ? 'gold' : 'neutral'}>{unspentSp} SP Available</Badge>
          <Badge tone="blue">{equippedIds.length}/{maxSlots} Equipped</Badge>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setFullViewOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[9px] font-bold text-slate-200 hover:border-amber-200/40"
          >
            <Maximize2 size={10} />3-Path View
          </button>
          <button
            type="button"
            onClick={() => props.dispatch({ type: 'RESPEC_SKILL_TREE', entityId: readyEntity.id })}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/25 px-2 py-1 text-[9px] font-bold text-slate-300 hover:border-rose-300/40 hover:text-rose-200"
          >
            <RotateCcw size={10} />Respec
          </button>
        </div>
      </div>

      {/* Pinned Active Loadout Bar */}
      <div className="rounded-xl border border-white/[0.08] bg-black/25 p-2.5">
        <div className="mb-1.5 text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
          Active Loadout Bar ({equippedIds.length}/{maxSlots} slots)
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {equippedIds.map((sid, idx) => {
            const skill = getSkillDef(props.pack, sid, props.state.combat, readyEntity);
            if (!skill) return null;
            return (
              <div
                key={sid}
                className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.04] px-2 py-1.5"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: elementDotColor(skill.element) }}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] font-bold text-slate-100">{skill.name}</div>
                  <div className="font-mono text-[8.5px] text-slate-400">
                    {skill.mpCost} MP · {skill.cooldown}t CD · {skill.range}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() =>
                      props.dispatch({
                        type: 'REORDER_EQUIPPED_SKILL',
                        entityId: readyEntity.id,
                        skillId: sid,
                        direction: 'left',
                      })
                    }
                    className="rounded p-1 text-slate-400 hover:bg-white/10 disabled:opacity-25"
                    aria-label="Move skill earlier"
                  >
                    <ArrowLeft size={11} />
                  </button>
                  <button
                    type="button"
                    disabled={idx === equippedIds.length - 1}
                    onClick={() =>
                      props.dispatch({
                        type: 'REORDER_EQUIPPED_SKILL',
                        entityId: readyEntity.id,
                        skillId: sid,
                        direction: 'right',
                      })
                    }
                    className="rounded p-1 text-slate-400 hover:bg-white/10 disabled:opacity-25"
                    aria-label="Move skill later"
                  >
                    <ArrowRight size={11} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      props.dispatch({
                        type: 'UNEQUIP_SKILL',
                        entityId: readyEntity.id,
                        skillId: sid,
                      })
                    }
                    className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-200"
                    aria-label={`Unequip ${skill.name}`}
                  >
                    <X size={11} />
                  </button>
                </div>
              </div>
            );
          })}
          {equippedIds.length === 0 && (
            <div className="py-1 text-center text-[10px] text-slate-500">
              No active skills equipped. Select an unlocked active node below to equip.
            </div>
          )}
        </div>
      </div>

      {/* Path Tabs (Mobile) */}
      <div className="grid grid-cols-3 gap-1.5">
        {tree.paths.map((path, idx) => {
          const unlockedCount = path.nodes.filter((n) => n.unlocked).length;
          const active = activePathIdx === idx;
          return (
            <button
              key={path.id}
              type="button"
              onClick={() => {
                setActivePathIdx(idx as 0 | 1 | 2);
                setSelectedNodeId(path.nodes[0].id);
              }}
              className={cn(
                'pressable rounded-xl border px-2 py-2 text-center transition',
                active ? 'border-amber-200/50 bg-white/[0.08]' : 'border-white/[0.06] bg-black/20 opacity-75',
              )}
            >
              <div className="truncate text-[10px] font-bold" style={{ color: path.themeColor }}>
                {path.name}
              </div>
              <div className="font-mono text-[8.5px] text-slate-400">{unlockedCount}/10</div>
            </button>
          );
        })}
      </div>

      {/* Connected 10-Tier Vertical Rail */}
      <div className="relative space-y-1.5 pl-2">
        <div
          className="pointer-events-none absolute bottom-4 left-[29px] top-4 w-px opacity-35"
          style={{ backgroundColor: activePath.themeColor }}
        />
        <p className="mb-1 text-[10px] text-slate-400">{activePath.tagline}</p>
        {activePath.nodes.map((node) => renderNodeButton(node, activePath.themeColor))}
      </div>

      {/* Selected Node Inspector Card */}
      <div className="rounded-xl border border-amber-200/20 bg-[#121620] p-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-extrabold text-white">{selectedNode.name}</span>
              <Badge tone={selectedNode.tier === 10 ? 'gold' : selectedNode.kind === 'active' ? 'blue' : 'green'}>
                T{selectedNode.tier} {selectedNode.kind}
              </Badge>
            </div>
            <p className="mt-1 text-[10.5px] leading-4 text-slate-300">{selectedNode.description}</p>
          </div>
          <span className="shrink-0 font-mono text-[10px] font-bold text-amber-200">
            {selectedNode.unlocked ? 'Unlocked' : `${selectedNode.spCost} SP`}
          </span>
        </div>

        {selectedNode.skillDef && (
          <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[9px] text-slate-300">
            <span className="rounded bg-black/35 px-1.5 py-0.5">{selectedNode.skillDef.mpCost} MP</span>
            <span className="rounded bg-black/35 px-1.5 py-0.5">{selectedNode.skillDef.cooldown}t CD</span>
            <span className="rounded bg-black/35 px-1.5 py-0.5">{selectedNode.skillDef.range}</span>
            {selectedNode.skillDef.damageMult && (
              <span className="rounded bg-black/35 px-1.5 py-0.5">
                {selectedNode.skillDef.damageMult}× {selectedNode.skillDef.powerStat.toUpperCase()} + {selectedNode.skillDef.damageDice ?? '1d4'}
              </span>
            )}
            {selectedNode.skillDef.healBase && (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-200">
                Heal {selectedNode.skillDef.healBase} + {selectedNode.skillDef.healDice ?? ''}
              </span>
            )}
            {selectedNode.skillDef.applyStatus && (
              <span className="rounded bg-purple-500/15 px-1.5 py-0.5 text-purple-200">
                {selectedNode.skillDef.applyStatus.key} ({selectedNode.skillDef.applyStatus.duration}t)
              </span>
            )}
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap gap-2">
          {!selectedNode.unlocked ? (
            <ActionButton
              variant="primary"
              className="flex-1"
              disabled={!unlockCheck.ok}
              onClick={() =>
                props.dispatch({
                  type: 'UNLOCK_SKILL_NODE',
                  entityId: readyEntity.id,
                  nodeId: selectedNode.id,
                })
              }
            >
              {unlockCheck.ok ? `Unlock (${selectedNode.spCost} SP)` : unlockCheck.reason}
            </ActionButton>
          ) : selectedNode.kind === 'active' && selectedNode.skillDef ? (
            isSelectedEquipped ? (
              <ActionButton
                variant="ghost"
                className="flex-1 border border-white/10"
                onClick={() =>
                  props.dispatch({
                    type: 'UNEQUIP_SKILL',
                    entityId: readyEntity.id,
                    skillId: selectedNode.skillDef!.id,
                  })
                }
              >
                Unequip
              </ActionButton>
            ) : (
              <ActionButton
                variant="primary"
                className="flex-1"
                disabled={equippedIds.length >= maxSlots}
                onClick={() =>
                  props.dispatch({
                    type: 'EQUIP_SKILL',
                    entityId: readyEntity.id,
                    skillId: selectedNode.skillDef!.id,
                  })
                }
              >
                Equip to Slot
              </ActionButton>
            )
          ) : (
            <span className="flex-1 rounded-xl border border-emerald-400/20 bg-emerald-500/10 py-2 text-center text-[10px] font-bold text-emerald-200">
              Passive Active
            </span>
          )}

          {props.onPersonalizeSkillTree && (
            <ActionButton
              className="shrink-0"
              disabled={aiBusy || props.llmBusy}
              onClick={() => void handlePersonalize()}
            >
              <Sparkles size={13} />
              {aiBusy ? 'Skinning...' : 'Personalize (AI)'}
            </ActionButton>
          )}
        </div>
        {aiStatus && <div className="mt-2 text-[10px] text-amber-200">{aiStatus}</div>}
      </div>

      {/* Expandable Full 3-Path View Modal */}
      {fullViewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Full 3-path skill tree"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm"
        >
          <div className="flex max-h-[88dvh] w-full max-w-[920px] flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0e121a] p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="font-serif text-lg font-bold text-white">{readyEntity.name} — Skill Tree</h3>
                <p className="text-[10px] text-slate-400">{unspentSp} SP available · 3 paths × 10 tiers</p>
              </div>
              <button
                type="button"
                onClick={() => setFullViewOpen(false)}
                className="rounded-lg border border-white/10 p-1.5 text-slate-300 hover:bg-white/10"
                aria-label="Close full tree view"
              >
                <X size={16} />
              </button>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-3 gap-2 overflow-y-auto pr-1">
              {tree.paths.map((path) => (
                <div key={path.id} className="space-y-1.5 rounded-xl border border-white/[0.06] bg-black/20 p-2">
                  <div className="text-center text-[10px] font-extrabold uppercase tracking-wider" style={{ color: path.themeColor }}>
                    {path.name}
                  </div>
                  {path.nodes.map((node) => renderNodeButton(node, path.themeColor, true))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
