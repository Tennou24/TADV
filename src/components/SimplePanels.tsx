import { useState } from 'react';
import {
  canCraftRecipe,
  CodexDraftInput,
  findWorldNode,
  formatClockShort,
  GameAction,
  getAllWorldNodes,
  getItemDef,
  getItemPrice,
  getSellPrice,
  getSkillDef,
  getXpToNextLevel,
} from '../engine';
import { SavedCampaignRecord } from '../store/db';
import { AutoBackupEntry, Entity, GameState, Role, StoryArc, WorldPack } from '../types/game';
import { ApiProfile, LlmGlobalSettings, RequestInspectorRecord } from '../types/llm';
import { Ruleset } from '../types/ruleset';
import { BackupsPanel } from './BackupsPanel';
import { CodexPanel } from './CodexPanel';
import { LlmSettingsPanels } from './LlmSettingsPanels';
import { PortraitFrame } from './PortraitFrame';
import { PortraitTargetInfo } from './PortraitUploader';

export type DrawerTab =
  | 'character'
  | 'party'
  | 'bag'
  | 'quests'
  | 'map'
  | 'shop'
  | 'codex'
  | 'settings'
  | null;

export type SettingsSection = 'general' | 'apis' | 'prompts' | 'schema' | 'usage' | 'backups';

interface DrawerProps {
  tab: DrawerTab;
  settingsSection: SettingsSection;
  onChangeSettingsSection: (section: SettingsSection) => void;
  onClose: () => void;
  onSwitchTab: (tab: DrawerTab) => void;
  state: GameState;
  ruleset: Ruleset;
  pack: WorldPack;
  dispatch: (action: GameAction) => void;
  onOpenPortrait: (target: PortraitTargetInfo) => void;
  codexPrefill?: CodexDraftInput | null;
  onClearCodexPrefill?: () => void;
  onSetTarget?: (targetId: string) => void;
  llmSettings: LlmGlobalSettings;
  onUpdateLlmSettings: (updater: (prev: LlmGlobalSettings) => LlmGlobalSettings) => void;
  onResetAllTimeUsage: () => void;
  inspectorLogs: RequestInspectorRecord[];
  onClearInspectorLogs: () => void;
  onInspectRecord: (rec: RequestInspectorRecord) => void;
  onTestProfile: (profile: ApiProfile) => Promise<{ ok: boolean; message: string }>;
  onAdvanceStoryArc: (arc: StoryArc, resolutionText: string, mode: 'llm' | 'offline') => Promise<{ ok: boolean; message: string }>;
  onRecruitCompanion: (params: {
    name: string;
    role: Role;
    concept: string;
    addToParty: boolean;
    mode: 'llm' | 'offline';
  }) => Promise<{ ok: boolean; message: string }>;
  onRequestCompact: (keepRecent: number, mode: 'llm' | 'offline') => Promise<{ ok: boolean; message: string }>;
  rollingBackups: AutoBackupEntry[];
  savedCopies: SavedCampaignRecord[];
  onExportZip: (opts: { includeProfiles: boolean; stripApiKeys: boolean }) => Promise<string>;
  onImportZip: (file: File) => Promise<{ ok: boolean; message: string }>;
  onSaveManualCopy: (label?: string) => Promise<string>;
  onRestoreBackup: (snap: GameState | AutoBackupEntry['state']) => void;
  llmBusy?: boolean;
}

function getRarityColor(ruleset: Ruleset, rarityKey: string): string {
  return ruleset.rarityTiers.find((r) => r.key === rarityKey)?.color ?? '#cbd5e1';
}

function renderRoleBadge(entity: Pick<Entity, 'role'>) {
  const colors: Record<string, string> = {
    Tank: 'bg-blue-500/20 text-blue-300 border-blue-500/40',
    Healer: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    DPS: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    NPC: 'bg-slate-700/70 text-slate-200 border-slate-600',
    Mob: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  };
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${colors[entity.role] ?? 'bg-slate-700 text-slate-300 border-slate-600'}`}
    >
      {entity.role}
    </span>
  );
}

function EntityHeaderCard({
  entity,
  state,
  ruleset,
  onOpenPortrait,
  rightSlot,
}: {
  entity: Entity;
  state: GameState;
  ruleset: Ruleset;
  onOpenPortrait: (target: PortraitTargetInfo) => void;
  rightSlot?: React.ReactNode;
}) {
  const xpNext = getXpToNextLevel(entity.level, ruleset);
  const xpPct = Math.min(100, Math.round((entity.xp / Math.max(1, xpNext)) * 100));
  return (
    <div className="flex items-start justify-between gap-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() =>
            onOpenPortrait({
              targetKind: 'entity',
              targetId: entity.id,
              name: entity.name,
              role: entity.role,
              monogram: entity.monogram,
              accentColor: entity.accentColor,
              portraitId: entity.portraitId,
              portraitFit: entity.portraitFit,
            })
          }
          className="relative group shrink-0"
          title={`Change portrait for ${entity.name}`}
        >
          <PortraitFrame
            entity={entity}
            overrides={state.portraitOverrides}
            variant="mini"
            className="h-12 w-12 text-sm ring-1 ring-white/15 group-hover:ring-amber-400"
          />
          <span className="absolute -bottom-0.5 -right-0.5 rounded-full border border-slate-800 bg-slate-950 px-1 text-[8px] font-bold text-amber-300">
            📷
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-semibold text-white">{entity.name}</span>
            {renderRoleBadge(entity)}
            <span className="text-[11px] text-slate-400">Lv {entity.level}</span>
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            HP {entity.pools.hp}/{entity.derived.max_hp} · MP {entity.pools.mp}/{entity.derived.max_mp}
            {entity.affinity !== undefined ? ` · Bond ${entity.affinity}` : ''}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full bg-amber-400" style={{ width: `${xpPct}%` }} />
            </div>
            <span className="text-[9px] font-mono text-slate-500">
              XP {entity.xp}/{xpNext}
            </span>
          </div>
        </div>
      </div>
      {rightSlot}
    </div>
  );
}

function getSchemaFieldVal(entity: Entity, key: string, defaultVal: string): string {
  if (key === 'voice') return entity.voice ?? entity.customFields?.voice ?? defaultVal;
  if (key === 'never') return entity.never ?? entity.customFields?.never ?? defaultVal;
  if (key === 'mood') return entity.mood ?? entity.customFields?.mood ?? defaultVal;
  if (key === 'samples') {
    if (entity.samples && entity.samples.length > 0) return entity.samples.join(' | ');
    return entity.customFields?.samples ?? defaultVal;
  }
  return entity.customFields?.[key] ?? defaultVal;
}

function DynamicNpcSchemaEditor({
  entity,
  currentNodeId,
  llmSettings,
  dispatch,
}: {
  entity: Entity;
  currentNodeId: string;
  llmSettings: LlmGlobalSettings;
  dispatch: (action: GameAction) => void;
}) {
  const localNotes = (entity.memoryNotes ?? []).filter((m) => m.nodeId === currentNodeId);
  return (
    <div className="space-y-1.5 rounded-xl border border-indigo-500/25 bg-indigo-950/15 p-2.5 text-[10px]">
      <div className="font-semibold uppercase tracking-wider text-indigo-300">
        Sheet &amp; Anti-Bleed Fields (Live Schema)
      </div>
      {llmSettings.npcSheetSchema.map((field) => {
        const val = getSchemaFieldVal(entity, field.key, field.defaultValue);
        return (
          <label key={field.key} className="block space-y-0.5">
            <span className="flex items-center justify-between text-slate-400">
              <span>{field.label}</span>
              <span className="rounded bg-slate-900 px-1 text-[8px] uppercase text-slate-500">
                {field.cacheTier}
              </span>
            </span>
            {field.type === 'textarea' ? (
              <textarea
                rows={2}
                value={val}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_ENTITY_FIELD',
                    entityId: entity.id,
                    key: field.key,
                    value: e.target.value,
                  })
                }
                className="w-full rounded border border-slate-700/80 bg-slate-950/80 px-2 py-1 text-[11px] text-slate-100 focus:border-indigo-400 focus:outline-none"
              />
            ) : (
              <input
                type={field.type === 'number' ? 'number' : 'text'}
                value={val}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_ENTITY_FIELD',
                    entityId: entity.id,
                    key: field.key,
                    value: e.target.value,
                  })
                }
                className="w-full rounded border border-slate-700/80 bg-slate-950/80 px-2 py-1 text-[11px] text-slate-100 focus:border-indigo-400 focus:outline-none"
              />
            )}
          </label>
        );
      })}
      {localNotes.length > 0 && (
        <div className="pt-1 space-y-0.5">
          <div className="text-[9px] font-semibold uppercase tracking-wider text-emerald-300">
            Local Room Memories
          </div>
          {localNotes.map((m) => (
            <div key={m.id} className="rounded bg-slate-950/60 px-2 py-1 text-[10px] text-slate-300">
              • {m.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RecruitCompanionBox({
  onRecruit,
  llmBusy,
}: {
  onRecruit: DrawerProps['onRecruitCompanion'];
  llmBusy?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('DPS');
  const [concept, setConcept] = useState('');
  const [addToParty, setAddToParty] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full rounded-xl border border-dashed border-indigo-500/50 bg-indigo-500/10 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/20"
      >
        + Recruit Tier 2 Companion (Auto-Fills Live Schema)
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-indigo-500/40 bg-slate-900/90 p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-bold text-indigo-200">Recruit Companion</span>
        <button type="button" onClick={() => setOpen(false)} className="text-[10px] text-slate-400">
          Close
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Name (e.g. Lyra)"
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
        >
          <option value="DPS">DPS</option>
          <option value="Tank">Tank</option>
          <option value="Healer">Healer</option>
          <option value="Support">Support</option>
        </select>
      </div>
      <input
        value={concept}
        onChange={(e) => setConcept(e.target.value)}
        placeholder="Concept (e.g. Ex-lantern guard who dislikes caverns)"
        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
      />
      <label className="flex items-center gap-2 text-[10px] text-slate-300">
        <input
          type="checkbox"
          checked={addToParty}
          onChange={(e) => setAddToParty(e.target.checked)}
          className="accent-indigo-500"
        />
        Join active party immediately (unchecked = bench)
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!name.trim() || llmBusy}
          onClick={async () => {
            const res = await onRecruit({ name, role, concept, addToParty, mode: 'llm' });
            setMsg(res.message);
            if (res.ok) {
              setName('');
              setConcept('');
            }
          }}
          className="flex-1 rounded-lg bg-indigo-500 py-1.5 font-bold text-white disabled:opacity-40"
        >
          Generate w/ AI
        </button>
        <button
          type="button"
          disabled={!name.trim()}
          onClick={async () => {
            const res = await onRecruit({ name, role, concept, addToParty, mode: 'offline' });
            setMsg(res.message);
            if (res.ok) {
              setName('');
              setConcept('');
            }
          }}
          className="rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 font-semibold text-slate-100 disabled:opacity-40"
        >
          Offline Draft
        </button>
      </div>
      {msg && <div className="text-[10px] text-emerald-200">{msg}</div>}
    </div>
  );
}

function StoryArcsBox({
  arcs,
  dispatch,
  onAdvanceArc,
  llmBusy,
}: {
  arcs: StoryArc[];
  dispatch: (action: GameAction) => void;
  onAdvanceArc: DrawerProps['onAdvanceStoryArc'];
  llmBusy?: boolean;
}) {
  const [resolutionText, setResolutionText] = useState<Record<string, string>>({});
  const [newOpen, setNewOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [premise, setPremise] = useState('');
  const [objective, setObjective] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-purple-300">
          Dynamic Story Arcs (Director Beat)
        </span>
        <button
          type="button"
          onClick={() => setNewOpen((v) => !v)}
          className="rounded-full border border-purple-500/40 bg-purple-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-purple-200"
        >
          {newOpen ? 'Cancel' : '+ New Arc'}
        </button>
      </div>

      {newOpen && (
        <div className="rounded-xl border border-purple-500/40 bg-slate-900/90 p-2.5 space-y-1.5 text-xs">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Arc title"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-white"
          />
          <input
            value={premise}
            onChange={(e) => setPremise(e.target.value)}
            placeholder="Premise"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-white"
          />
          <input
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder="Opening stage objective"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-white"
          />
          <button
            type="button"
            disabled={!title.trim()}
            onClick={() => {
              dispatch({ type: 'CREATE_STORY_ARC', title, premise, firstObjective: objective });
              setTitle('');
              setPremise('');
              setObjective('');
              setNewOpen(false);
            }}
            className="w-full rounded-lg bg-purple-500 py-1.5 font-bold text-white disabled:opacity-40"
          >
            Create Arc
          </button>
        </div>
      )}

      {arcs.map((arc) => (
        <div
          key={arc.id}
          className="rounded-xl border border-purple-500/30 bg-purple-950/15 p-3 space-y-2 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-white">{arc.title}</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase ${
                arc.status === 'completed'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-purple-500/25 text-purple-200'
              }`}
            >
              {arc.status}
            </span>
          </div>
          <div className="text-[11px] text-slate-300">{arc.premise}</div>

          {arc.completedStageSummaries.length > 0 && (
            <div className="space-y-1">
              {arc.completedStageSummaries.map((s, i) => (
                <div key={i} className="rounded bg-slate-950/60 px-2 py-1 text-[10px] text-slate-400">
                  ✓ {s}
                </div>
              ))}
            </div>
          )}

          {arc.currentStage && (
            <div className="rounded-lg border border-purple-400/25 bg-slate-950/70 p-2 space-y-1">
              <div className="text-[10px] font-semibold text-purple-200">
                Current Stage: {arc.currentStage.title}
              </div>
              <div className="text-[10px] text-slate-300">{arc.currentStage.summary}</div>
              <div className="text-[10px] font-medium text-amber-200">
                Objective: {arc.currentStage.objective}
              </div>
              <input
                value={resolutionText[arc.id] ?? ''}
                onChange={(e) =>
                  setResolutionText((prev) => ({ ...prev, [arc.id]: e.target.value }))
                }
                placeholder="How did you resolve this stage?"
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-white"
              />
              <div className="flex gap-1.5 pt-0.5">
                <button
                  type="button"
                  disabled={llmBusy}
                  onClick={async () => {
                    const res = await onAdvanceArc(arc, resolutionText[arc.id] ?? 'Resolved the lead.', 'llm');
                    setMsg(res.message);
                    setResolutionText((prev) => ({ ...prev, [arc.id]: '' }));
                  }}
                  className="flex-1 rounded-lg bg-purple-500 py-1 text-[10px] font-bold text-white disabled:opacity-40"
                >
                  Director Beat (AI)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await onAdvanceArc(arc, resolutionText[arc.id] ?? 'Resolved the lead.', 'offline');
                    setMsg(res.message);
                    setResolutionText((prev) => ({ ...prev, [arc.id]: '' }));
                  }}
                  className="rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-[10px] text-slate-200"
                >
                  Offline Beat
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
      {msg && <div className="text-[10px] text-purple-200">{msg}</div>}
    </div>
  );
}

export function DrawerSheet({
  tab,
  settingsSection,
  onChangeSettingsSection,
  onClose,
  onSwitchTab,
  state,
  ruleset,
  pack,
  dispatch,
  onOpenPortrait,
  codexPrefill,
  onClearCodexPrefill,
  onSetTarget,
  llmSettings,
  onUpdateLlmSettings,
  onResetAllTimeUsage,
  inspectorLogs,
  onClearInspectorLogs,
  onInspectRecord,
  onTestProfile,
  onAdvanceStoryArc,
  onRecruitCompanion,
  onRequestCompact,
  rollingBackups,
  savedCopies,
  onExportZip,
  onImportZip,
  onSaveManualCopy,
  onRestoreBackup,
  llmBusy,
}: DrawerProps) {
  if (!tab) return null;

  const allNodes = getAllWorldNodes(pack, state);
  const node = findWorldNode(pack, state, state.currentNodeId);
  const player = state.partyIds.map((id) => state.entities[id]).find((e) => e?.isPlayer);
  const allCompanions = Object.values(state.entities).filter((e) => !e.isPlayer && !e.isEnemy);
  const shopStock = state.shopStock[state.currentNodeId] ?? [];
  const allAmbientNpcs = allNodes.flatMap((n) =>
    n.ambientNpcs.map((npc) => ({ ...npc, nodeName: n.name })),
  );

  const titleMap: Record<Exclude<DrawerTab, null>, string> = {
    character: 'Character Sheet',
    party: 'Party, NPCs & Gambits',
    bag: 'Inventory & Equipment',
    quests: 'Contracts & Bounties',
    map: 'World Map & Clock',
    shop: 'Shop & Crafting',
    codex: 'World Codex (Lorebook)',
    settings: 'Settings, Portraits & Context',
  };

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col justify-end bg-black/60 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="mx-auto flex max-h-[82vh] w-full max-w-2xl flex-col rounded-t-3xl border-t border-slate-700 bg-[#121620] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-white">{titleMap[tab]}</h2>
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
              {formatClockShort(state.clock)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-700"
          >
            Done
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 pb-safe">
          {/* CHARACTER SHEET */}
          {tab === 'character' && player && (
            <>
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-3">
                <EntityHeaderCard
                  entity={player}
                  state={state}
                  ruleset={ruleset}
                  onOpenPortrait={onOpenPortrait}
                  rightSlot={
                    <button
                      type="button"
                      onClick={() => onSwitchTab('settings')}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] text-slate-200"
                    >
                      All Portraits
                    </button>
                  }
                />

                <p className="text-xs text-slate-300">{player.blurb}</p>

                <div className="grid grid-cols-5 gap-1 text-center text-[10px]">
                  {ruleset.attributes.map((attr) => (
                    <div key={attr.key} className="rounded-lg bg-slate-800/70 py-1.5">
                      <div className="text-slate-400">{attr.shortLabel}</div>
                      <div className="text-xs font-bold text-slate-100">
                        {player.baseAttributes[attr.key]}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                  <span className="rounded bg-slate-800 px-2 py-0.5">ATK {player.derived.atk}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">MAG {player.derived.mag}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">DEF {player.derived.def}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">MDEF {player.derived.mdef}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">DC {player.derived.evasion}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">Hit +{player.derived.hit_bonus}</span>
                  <span className="rounded bg-slate-800 px-2 py-0.5">Band: {player.defaultBand}</span>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Equipment
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ruleset.equipmentSlots.map((slot) => {
                      const eqId = player.equipment[slot.key];
                      const eqItem = getItemDef(pack, eqId);
                      return (
                        <div
                          key={slot.key}
                          className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-2 py-1.5 text-[11px]"
                        >
                          <div className="truncate">
                            <span className="text-slate-500">{slot.label}: </span>
                            <span
                              style={{
                                color: eqItem ? getRarityColor(ruleset, eqItem.rarity) : '#64748b',
                              }}
                            >
                              {eqItem?.name ?? 'Empty'}
                            </span>
                          </div>
                          {eqItem && (
                            <button
                              type="button"
                              onClick={() =>
                                dispatch({
                                  type: 'UNEQUIP_SLOT',
                                  entityId: player.id,
                                  slot: slot.key,
                                })
                              }
                              className="ml-1 text-[10px] text-rose-400 hover:text-rose-300"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Skills
                  </div>
                  <div className="space-y-1.5">
                    {player.skillIds.map((sid) => {
                      const skill = getSkillDef(pack, sid);
                      if (!skill) return null;
                      return (
                        <div
                          key={sid}
                          className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2 text-[11px]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-sky-200">{skill.name}</span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {skill.mpCost} MP · CD {skill.cooldown}t · {skill.range}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400">{skill.description}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <DynamicNpcSchemaEditor
                  entity={player}
                  currentNodeId={state.currentNodeId}
                  llmSettings={llmSettings}
                  dispatch={dispatch}
                />
              </div>
            </>
          )}

          {/* PARTY & ACTIVE SCENE NPCS */}
          {tab === 'party' && (
            <>
              {state.partyIds.map((id) => {
                const ent = state.entities[id];
                if (!ent) return null;
                return (
                  <div
                    key={ent.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5"
                  >
                    <EntityHeaderCard
                      entity={ent}
                      state={state}
                      ruleset={ruleset}
                      onOpenPortrait={onOpenPortrait}
                      rightSlot={
                        <div className="flex flex-col gap-1 items-end">
                          {!ent.isPlayer && onSetTarget && (
                            <button
                              type="button"
                              onClick={() => {
                                onSetTarget(ent.id);
                                onClose();
                              }}
                              className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-200"
                            >
                              @{ent.name}
                            </button>
                          )}
                          {!ent.isPlayer && !state.combat?.active && (
                            <button
                              type="button"
                              onClick={() => dispatch({ type: 'TOGGLE_COMPANION', entityId: ent.id })}
                              className="rounded-lg border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
                            >
                              Bench
                            </button>
                          )}
                        </div>
                      }
                    />

                    <div className="grid grid-cols-5 gap-1 text-center text-[10px]">
                      {ruleset.attributes.map((attr) => (
                        <div key={attr.key} className="rounded-lg bg-slate-800/70 py-1">
                          <div className="text-slate-400">{attr.shortLabel}</div>
                          <div className="font-semibold text-slate-100">
                            {ent.baseAttributes[attr.key]}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                      <span className="rounded bg-slate-800 px-2 py-0.5">ATK {ent.derived.atk}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5">MAG {ent.derived.mag}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5">DEF {ent.derived.def}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5">MDEF {ent.derived.mdef}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5">DC {ent.derived.evasion}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5">Hit +{ent.derived.hit_bonus}</span>
                      <span className="rounded bg-slate-800 px-2 py-0.5">Band: {ent.defaultBand}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      {ruleset.equipmentSlots.map((slot) => {
                        const eqId = ent.equipment[slot.key];
                        const eqItem = getItemDef(pack, eqId);
                        return (
                          <div
                            key={slot.key}
                            className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-2 py-1 text-[11px]"
                          >
                            <div className="truncate">
                              <span className="text-slate-500">{slot.label}: </span>
                              <span
                                style={{
                                  color: eqItem ? getRarityColor(ruleset, eqItem.rarity) : '#64748b',
                                }}
                              >
                                {eqItem?.name ?? 'Empty'}
                              </span>
                            </div>
                            {eqItem && (
                              <button
                                type="button"
                                onClick={() =>
                                  dispatch({
                                    type: 'UNEQUIP_SLOT',
                                    entityId: ent.id,
                                    slot: slot.key,
                                  })
                                }
                                className="ml-1 text-[10px] text-rose-400 hover:text-rose-300"
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {ent.gambits.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          AI Combat Gambits (top priority first)
                        </div>
                        {ent.gambits.map((g, idx) => (
                          <div
                            key={g.id}
                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2 py-1.5 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                dispatch({
                                  type: 'TOGGLE_GAMBIT',
                                  entityId: ent.id,
                                  gambitId: g.id,
                                })
                              }
                              className={`flex flex-1 items-center gap-2 text-left ${g.enabled ? 'text-slate-100' : 'text-slate-500 line-through'}`}
                            >
                              <span
                                className={`inline-block h-2.5 w-2.5 rounded-full ${g.enabled ? 'bg-emerald-400' : 'bg-slate-600'}`}
                              />
                              <span>
                                {idx + 1}. {g.label}
                              </span>
                            </button>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  dispatch({
                                    type: 'MOVE_GAMBIT',
                                    entityId: ent.id,
                                    gambitId: g.id,
                                    direction: 'up',
                                  })
                                }
                                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 disabled:opacity-30"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                disabled={idx === ent.gambits.length - 1}
                                onClick={() =>
                                  dispatch({
                                    type: 'MOVE_GAMBIT',
                                    entityId: ent.id,
                                    gambitId: g.id,
                                    direction: 'down',
                                  })
                                }
                                className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 disabled:opacity-30"
                              >
                                ↓
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {!state.combat?.active &&
                      ent.skillIds
                        .map((sid) => pack.skills.find((s) => s.id === sid))
                        .filter((s) => s?.canUseOutOfCombat)
                        .map((skill) =>
                          skill ? (
                            <button
                              key={skill.id}
                              type="button"
                              disabled={ent.pools.mp < skill.mpCost}
                              onClick={() =>
                                dispatch({
                                  type: 'USE_SKILL_OOC',
                                  actorId: ent.id,
                                  skillId: skill.id,
                                  targetId:
                                    state.partyIds
                                      .map((pid) => state.entities[pid])
                                      .sort(
                                        (a, b) =>
                                          a.pools.hp / (a.derived.max_hp || 1) -
                                          b.pools.hp / (b.derived.max_hp || 1),
                                      )[0]?.id ?? ent.id,
                                })
                              }
                              className="mr-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-200 disabled:opacity-40"
                            >
                              Cast {skill.name} ({skill.mpCost} MP)
                            </button>
                          ) : null,
                        )}
                    {!ent.isPlayer && (
                      <DynamicNpcSchemaEditor
                        entity={ent}
                        currentNodeId={state.currentNodeId}
                        llmSettings={llmSettings}
                        dispatch={dispatch}
                      />
                    )}
                  </div>
                );
              })}

              {node && node.ambientNpcs.length > 0 && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-3 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    NPCs Present in {node.name}
                  </div>
                  {node.ambientNpcs.map((npc) => (
                    <div
                      key={npc.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenPortrait({
                              targetKind: 'ambient',
                              targetId: npc.id,
                              name: npc.name,
                              role: 'NPC',
                              monogram: npc.name.slice(0, 1).toUpperCase(),
                              accentColor: '#94a3b8',
                            })
                          }
                          className="relative shrink-0"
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
                            variant="mini"
                            className="h-9 w-9 text-xs"
                          />
                        </button>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{npc.name}</div>
                          <div className="text-[10px] text-slate-400 truncate">{npc.blurb}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'TALK_AMBIENT', npcId: npc.id })}
                          className="rounded-lg bg-slate-800 px-2 py-1 text-[10px] text-slate-100"
                        >
                          Talk
                        </button>
                        {onSetTarget && (
                          <button
                            type="button"
                            onClick={() => {
                              onSetTarget(npc.id);
                              onClose();
                            }}
                            className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-2 py-1 text-[10px] text-indigo-200"
                          >
                            @
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {allCompanions.some((c) => state.benchedCompanionIds.includes(c.id)) && (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-3 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Benched Companions
                  </div>
                  {allCompanions
                    .filter((c) => state.benchedCompanionIds.includes(c.id))
                    .map((c) => (
                      <div key={c.id} className="flex items-center justify-between text-xs">
                        <span>
                          {c.name} ({c.role}, Lv {c.level})
                        </span>
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'TOGGLE_COMPANION', entityId: c.id })}
                          className="rounded-lg border border-blue-500/40 bg-blue-500/20 px-2.5 py-1 text-blue-200"
                        >
                          Add to Party
                        </button>
                      </div>
                    ))}
                </div>
              )}

              <RecruitCompanionBox onRecruit={onRecruitCompanion} llmBusy={llmBusy} />
            </>
          )}

          {/* BAG / INVENTORY */}
          {tab === 'bag' && (
            <>
              <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs">
                <div>
                  <span className="text-slate-400">Gold Pouch: </span>
                  <span className="font-bold text-amber-300">{state.currencies.gold ?? 0}g</span>
                </div>
                <button
                  type="button"
                  onClick={() => onSwitchTab('shop')}
                  className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold text-amber-200"
                >
                  🛒 Shop / Craft
                </button>
              </div>
              {state.inventory.length === 0 && (
                <div className="py-6 text-center text-xs text-slate-500">Your pack is empty.</div>
              )}
              <div className="space-y-2">
                {state.inventory.map((entry, idx) => {
                  const item = getItemDef(pack, entry.itemId);
                  if (!item) return null;
                  const canUseNow =
                    item.consumableEffect &&
                    (state.combat?.active
                      ? item.consumableEffect.usableInCombat
                      : item.consumableEffect.usableOutOfCombat);
                  return (
                    <div
                      key={`${entry.itemId}-${idx}`}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="text-xs font-semibold"
                            style={{ color: getRarityColor(ruleset, item.rarity) }}
                          >
                            {item.name}
                          </span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                            ×{entry.qty}
                          </span>
                          <span className="text-[10px] uppercase text-slate-500">{item.type}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{item.description}</div>
                        {item.statModifiers && (
                          <div className="mt-1 flex flex-wrap gap-1 text-[10px] text-sky-300">
                            {Object.entries(item.statModifiers).map(([k, v]) => (
                              <span key={k} className="rounded bg-sky-500/10 px-1.5 py-0.5">
                                {k.toUpperCase()} {v >= 0 ? `+${v}` : v}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col gap-1">
                        {canUseNow && player && (
                          <button
                            type="button"
                            onClick={() =>
                              dispatch({ type: 'USE_ITEM', itemId: item.id, targetId: player.id })
                            }
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-200"
                          >
                            Use
                          </button>
                        )}
                        {item.slot && !state.combat?.active && (
                          <div className="flex flex-col gap-1">
                            {state.partyIds.map((pid) => {
                              const ent = state.entities[pid];
                              if (!ent) return null;
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() =>
                                    dispatch({
                                      type: 'EQUIP_ITEM',
                                      entityId: pid,
                                      itemId: item.id,
                                    })
                                  }
                                  className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200"
                                >
                                  Equip {ent.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {node?.hasShop && !state.combat?.active && (
                          <button
                            type="button"
                            onClick={() => dispatch({ type: 'SELL_ITEM', itemId: item.id })}
                            className="rounded-lg bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                          >
                            Sell +{getSellPrice(item, ruleset)}g
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* QUESTS & STORY ARCS */}
          {tab === 'quests' && (
            <>
              <StoryArcsBox
                arcs={state.storyArcs ?? []}
                dispatch={dispatch}
                onAdvanceArc={onAdvanceStoryArc}
                llmBusy={llmBusy}
              />

              <div className="border-t border-slate-800 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Repeatable Contracts (0 API Tokens)
              </div>
              <div className="text-[11px] text-slate-400">
                Contracts reset daily at 06:00.
                {!node?.hasBountyBoard &&
                  ' Visit Adventurers’ Guild Hall to turn in finished contracts.'}
              </div>
              <div className="space-y-2">
                {state.bounties
                  .filter((q) => q.status !== 'turned_in')
                  .map((q) => (
                    <div
                      key={q.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-white">{q.title}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                              q.status === 'completed'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : q.status === 'active'
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {q.status === 'completed' ? 'Ready' : q.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">{q.description}</div>
                        <div className="flex flex-wrap gap-1.5 text-[10px]">
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-200">
                            {q.progress}/{q.requiredCount} {q.targetLabel}
                          </span>
                          <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
                            +{q.rewardGold}g
                          </span>
                          <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-sky-300">
                            +{q.rewardXp} XP
                          </span>
                          {q.rewardItemId && (
                            <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
                              +{q.rewardItemQty ?? 1} {getItemDef(pack, q.rewardItemId)?.name}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0">
                        {q.status === 'available' && (
                          <button
                            type="button"
                            onClick={() => dispatch({ type: 'ACCEPT_BOUNTY', questId: q.id })}
                            className="rounded-lg bg-amber-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950"
                          >
                            Accept
                          </button>
                        )}
                        {q.status === 'completed' && node?.hasBountyBoard && (
                          <button
                            type="button"
                            onClick={() => dispatch({ type: 'TURN_IN_BOUNTY', questId: q.id })}
                            className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-slate-950"
                          >
                            Turn In
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </>
          )}

          {/* SHOP & CRAFTING */}
          {tab === 'shop' && (
            <>
              <div className="flex items-center justify-between rounded-xl bg-slate-900 px-3 py-2 text-xs">
                <span className="text-slate-400">Gold Available</span>
                <span className="font-bold text-amber-300">{state.currencies.gold ?? 0}g</span>
              </div>
              {!node?.hasShop ? (
                <div className="py-4 text-xs text-slate-400">
                  Travel to Ironworks &amp; Apothecary to buy, sell, or craft.
                </div>
              ) : (
                <>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Shop Stock
                  </div>
                  <div className="space-y-1.5">
                    {shopStock.map((entry) => {
                      const item = getItemDef(pack, entry.itemId);
                      if (!item) return null;
                      const price = getItemPrice(item, ruleset, entry.priceOverride);
                      return (
                        <div
                          key={entry.itemId}
                          className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0 pr-2">
                            <div
                              className="font-medium"
                              style={{ color: getRarityColor(ruleset, item.rarity) }}
                            >
                              {item.name}{' '}
                              <span className="text-[10px] text-slate-400">
                                (stock {entry.currentQty})
                              </span>
                            </div>
                            <div className="truncate text-[10px] text-slate-400">
                              {item.description}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={entry.currentQty <= 0 || (state.currencies.gold ?? 0) < price}
                            onClick={() => dispatch({ type: 'BUY_ITEM', itemId: entry.itemId })}
                            className="shrink-0 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 disabled:opacity-35"
                          >
                            Buy {price}g
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Anvil Crafting
                  </div>
                  <div className="space-y-1.5">
                    {pack.craftingRecipes.map((recipe) => {
                      const out = getItemDef(pack, recipe.outputItemId);
                      const craftable = canCraftRecipe(
                        recipe,
                        state.inventory,
                        state.currencies.gold ?? 0,
                      );
                      return (
                        <div
                          key={recipe.id}
                          className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs"
                        >
                          <div>
                            <div className="font-medium text-white">
                              {recipe.outputQty}× {out?.name ?? recipe.outputItemId}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Needs:{' '}
                              {recipe.ingredients
                                .map(
                                  (ing) =>
                                    `${ing.qty}× ${getItemDef(pack, ing.itemId)?.name ?? ing.itemId}`,
                                )
                                .join(', ')}
                              {recipe.goldCost > 0 ? ` + ${recipe.goldCost}g` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!craftable}
                            onClick={() => dispatch({ type: 'CRAFT_RECIPE', recipeId: recipe.id })}
                            className="rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 disabled:opacity-35"
                          >
                            Craft
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}

          {/* WORLD MAP & CLOCK */}
          {tab === 'map' && (
            <>
              <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">World Clock</span>
                  <span className="font-mono text-amber-300">
                    Day {state.clock.day} · {String(state.clock.hour).padStart(2, '0')}:
                    {String(state.clock.minute).padStart(2, '0')} · {state.clock.totalRounds} rounds
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={Boolean(state.combat?.active)}
                    onClick={() => dispatch({ type: 'WAIT_MINUTES', minutes: 60 })}
                    className="flex-1 rounded-lg bg-slate-800 py-1.5 text-xs text-slate-200 disabled:opacity-40"
                  >
                    +1 Hour
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(state.combat?.active)}
                    onClick={() => dispatch({ type: 'WAIT_MINUTES', minutes: 360 })}
                    className="flex-1 rounded-lg bg-slate-800 py-1.5 text-xs text-slate-200 disabled:opacity-40"
                  >
                    +6 Hours
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(state.combat?.active)}
                    onClick={() => dispatch({ type: 'WAIT_MINUTES', minutes: 1440 })}
                    className="flex-1 rounded-lg bg-slate-800 py-1.5 text-xs text-slate-200 disabled:opacity-40"
                  >
                    +1 Day (Reset)
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {allNodes.map((n) => {
                  const isCurrent = n.id === state.currentNodeId;
                  const visited = state.visitedNodeIds.includes(n.id);
                  const exitFromHere = node?.exits.find((e) => e.toNodeId === n.id);
                  const isDynamic = (state.dynamicNodes ?? []).some((dn) => dn.id === n.id);
                  return (
                    <div
                      key={n.id}
                      className={`flex items-center justify-between rounded-xl border p-2.5 text-xs ${
                        isCurrent
                          ? 'border-amber-500/60 bg-amber-500/10'
                          : 'border-slate-800 bg-slate-900/60'
                      }`}
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-white">{n.name}</span>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            {n.safeZone ? 'Safe' : 'Danger'}
                          </span>
                          {isDynamic && (
                            <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[9px] text-purple-200">
                              Expanded
                            </span>
                          )}
                          {isCurrent && (
                            <span className="rounded bg-amber-500/30 px-1.5 py-0.5 text-[10px] text-amber-200">
                              Here
                            </span>
                          )}
                          {!visited && !isCurrent && (
                            <span className="text-[10px] text-slate-500">Unvisited</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400">{n.region}</div>
                      </div>
                      {exitFromHere && !state.combat?.active && (
                        <button
                          type="button"
                          onClick={() => {
                            dispatch({ type: 'TRAVEL', toNodeId: n.id });
                            onClose();
                          }}
                          className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-slate-700"
                        >
                          Go ({exitFromHere.travelMinutes}m)
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSwitchTab('settings')}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    ⚙ Settings / Portraits
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      dispatch({ type: 'NEW_CAMPAIGN' });
                      onClose();
                    }}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300"
                  >
                    Reset
                  </button>
                </div>
                <span className="text-[10px] text-slate-500">Seed: {state.rngSeed}</span>
              </div>
            </>
          )}

          {/* CODEX */}
          {tab === 'codex' && (
            <CodexPanel
              state={state}
              pack={pack}
              dispatch={dispatch}
              prefill={codexPrefill}
              onClearPrefill={onClearCodexPrefill}
            />
          )}

          {/* SETTINGS, APIS, PROMPTS, SCHEMA, PORTRAITS & USAGE */}
          {tab === 'settings' && (
            <>
              <div className="grid grid-cols-6 gap-1 rounded-xl bg-slate-950 p-1 text-[9px] border border-slate-800">
                {(
                  [
                    ['general', 'Gen'],
                    ['apis', 'APIs'],
                    ['prompts', 'Prompt'],
                    ['schema', 'Schema'],
                    ['usage', 'Usage'],
                    ['backups', 'Backup'],
                  ] as const
                ).map(([sec, label]) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onChangeSettingsSection(sec)}
                    className={`rounded-lg py-1.5 font-semibold transition ${
                      settingsSection === sec
                        ? 'bg-amber-500 text-slate-950'
                        : 'text-slate-400 hover:bg-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {settingsSection === 'backups' ? (
                <BackupsPanel
                  state={state}
                  dispatch={dispatch}
                  llmSettings={llmSettings}
                  onUpdateLlmSettings={onUpdateLlmSettings}
                  rollingBackups={rollingBackups}
                  savedCopies={savedCopies}
                  onExportZip={onExportZip}
                  onImportZip={onImportZip}
                  onSaveManualCopy={onSaveManualCopy}
                  onRestoreBackup={onRestoreBackup}
                />
              ) : settingsSection !== 'general' ? (
                <LlmSettingsPanels
                  section={settingsSection}
                  state={state}
                  pack={pack}
                  dispatch={dispatch}
                  llmSettings={llmSettings}
                  onUpdateLlmSettings={onUpdateLlmSettings}
                  onResetAllTimeUsage={onResetAllTimeUsage}
                  inspectorLogs={inspectorLogs}
                  onClearInspectorLogs={onClearInspectorLogs}
                  onInspectRecord={onInspectRecord}
                  onTestProfile={onTestProfile}
                  onRequestCompact={onRequestCompact}
                  llmBusy={llmBusy}
                />
              ) : (
                <>
                  {/* Display & UI Prefs */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      UI &amp; Display Preferences
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-medium text-white">Battle View</div>
                        <div className="text-[10px] text-slate-400">JRPG portrait stage or slim feed bar</div>
                      </div>
                      <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-800 text-[11px]">
                        {(['stage', 'feed'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() =>
                              dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode: mode } })
                            }
                            className={`rounded-md px-2.5 py-1 font-semibold capitalize ${
                              (state.uiPrefs?.battleViewMode ?? 'stage') === mode
                                ? 'bg-amber-500 text-slate-950'
                                : 'text-slate-400'
                            }`}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-medium text-white">Speech Style</div>
                        <div className="text-[10px] text-slate-400">Inline mini-portrait tag vs chat bubble</div>
                      </div>
                      <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-800 text-[11px]">
                        {(
                          [
                            ['inline_tag', 'Inline Tag'],
                            ['avatar_bubble', 'Bubble'],
                          ] as const
                        ).map(([style, label]) => (
                          <button
                            key={style}
                            type="button"
                            onClick={() =>
                              dispatch({ type: 'SET_UI_PREFS', patch: { speechStyle: style } })
                            }
                            className={`rounded-md px-2 py-1 font-semibold ${
                              (state.uiPrefs?.speechStyle ?? 'inline_tag') === style
                                ? 'bg-indigo-500 text-white'
                                : 'text-slate-400'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div>
                        <div className="font-medium text-white">Play Speed</div>
                        <div className="text-[10px] text-slate-400">Terse MUD (0 LLM) vs Narrative RP</div>
                      </div>
                      <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-800 text-[11px]">
                        {(
                          [
                            ['terse', 'Terse'],
                            ['narrative', 'Narrative'],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => dispatch({ type: 'SET_PLAY_MODE', mode })}
                            className={`rounded-md px-2.5 py-1 font-semibold ${
                              state.playMode === mode
                                ? 'bg-sky-500 text-slate-950'
                                : 'text-slate-400'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Global Portrait Gallery Manager (Party + NPCs + Monsters) */}
                  <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-3">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        Global Portraits (WebP Vault)
                      </div>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        Tap any Party member, NPC, or Monster to upload art. Stored in IndexedDB outside campaign saves and aligned inside the 4:5 Battle Stage &amp; speech badges.
                      </p>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold text-amber-300">Party &amp; Companions</div>
                      <div className="grid grid-cols-3 gap-2">
                        {Object.values(state.entities)
                          .filter((e) => !e.isEnemy)
                          .map((ent) => (
                            <button
                              key={ent.id}
                              type="button"
                              onClick={() =>
                                onOpenPortrait({
                                  targetKind: 'entity',
                                  targetId: ent.id,
                                  name: ent.name,
                                  role: ent.role,
                                  monogram: ent.monogram,
                                  accentColor: ent.accentColor,
                                  portraitId: ent.portraitId,
                                  portraitFit: ent.portraitFit,
                                })
                              }
                              className="rounded-xl border border-slate-800 bg-slate-950/70 p-1.5 text-center hover:border-amber-400/70"
                            >
                              <PortraitFrame
                                entity={ent}
                                overrides={state.portraitOverrides}
                                variant="stage"
                              />
                              <div className="mt-1 truncate text-[10px] font-semibold text-white">
                                {ent.name}
                              </div>
                            </button>
                          ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold text-rose-300">Monsters (JRPG Stage)</div>
                      <div className="grid grid-cols-3 gap-2">
                        {pack.mobs.map((mob) => (
                          <button
                            key={mob.id}
                            type="button"
                            onClick={() =>
                              onOpenPortrait({
                                targetKind: 'mob',
                                targetId: mob.id,
                                name: mob.name,
                                role: mob.role,
                                monogram: mob.monogram,
                                accentColor: mob.accentColor,
                                portraitId: mob.portraitId,
                                portraitFit: mob.portraitFit,
                                isEnemy: true,
                              })
                            }
                            className="rounded-xl border border-slate-800 bg-slate-950/70 p-1.5 text-center hover:border-rose-400/70"
                          >
                            <PortraitFrame
                              entity={mob}
                              overrides={state.portraitOverrides}
                              variant="stage"
                            />
                            <div className="mt-1 truncate text-[10px] font-semibold text-white">
                              {mob.name}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold text-slate-300">Town &amp; Ambient NPCs</div>
                      <div className="grid grid-cols-3 gap-2">
                        {allAmbientNpcs.map((npc) => (
                          <button
                            key={npc.id}
                            type="button"
                            onClick={() =>
                              onOpenPortrait({
                                targetKind: 'ambient',
                                targetId: npc.id,
                                name: npc.name,
                                role: 'NPC',
                                monogram: npc.name.slice(0, 1).toUpperCase(),
                                accentColor: '#94a3b8',
                              })
                            }
                            className="rounded-xl border border-slate-800 bg-slate-950/70 p-1.5 text-center hover:border-indigo-400/70"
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
                            />
                            <div className="mt-1 truncate text-[10px] font-semibold text-white">
                              {npc.name.split(' ').at(-1) ?? npc.name}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
