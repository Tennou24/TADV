import { ReactNode } from 'react';
import { Camera, Heart, Shield, Sparkles } from 'lucide-react';
import { getItemDef, getSkillDef, getXpToNextLevel } from '../../engine';
import { cn, percent } from '../../lib/utils';
import { Entity } from '../../types/game';
import { Badge, ResourceBar } from '../ui/AppUI';
import { PortraitFrame } from '../PortraitFrame';
import { DrawerProps } from './types';

export function getRarityColor(props: DrawerProps, rarity: string): string {
  return props.ruleset.rarityTiers.find((tier) => tier.key === rarity)?.color ?? '#cbd5e1';
}

export function RoleBadge({ entity }: { entity: Pick<Entity, 'role'> }) {
  const tone = entity.role === 'Tank' ? 'blue' : entity.role === 'Healer' ? 'green' : entity.role === 'Mob' ? 'red' : entity.role === 'NPC' || entity.role === 'Merchant' ? 'neutral' : 'gold';
  return <Badge tone={tone}>{entity.role === 'Tank' && <Shield size={9} />}{entity.role === 'Healer' && <Heart size={9} />}{entity.role}</Badge>;
}

export function PanelCard({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('surface-subtle rounded-2xl p-3.5', className)}>{children}</section>;
}

export function PanelSectionTitle({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return <div className="mb-2.5 flex items-center justify-between gap-3"><div><h3 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-500">{title}</h3>{detail && <p className="mt-1 text-[10px] leading-4 text-slate-600">{detail}</p>}</div>{action}</div>;
}

export function EntityHero({ props, entity, rightSlot, showBlurb = true }: { props: DrawerProps; entity: Entity; rightSlot?: ReactNode; showBlurb?: boolean }) {
  const { state, ruleset, onOpenPortrait } = props;
  const xpNext = getXpToNextLevel(entity.level, ruleset);
  return (
    <div>
      <div className="flex items-start gap-3">
        <button type="button" onClick={() => onOpenPortrait({ targetKind: 'entity', targetId: entity.id, name: entity.name, role: entity.role, monogram: entity.monogram, accentColor: entity.accentColor, portraitId: entity.portraitId, portraitFit: entity.portraitFit })} className="pressable group relative w-[96px] shrink-0" title={`Change ${entity.name}'s portrait`}>
          <PortraitFrame entity={entity} overrides={state.portraitOverrides} variant="stage" />
          <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full border border-white/15 bg-[#171c25] text-amber-200 shadow-lg"><Camera size={11} /></span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0"><h3 className="truncate font-serif text-xl font-semibold text-white">{entity.name}</h3><div className="mt-1 flex flex-wrap items-center gap-1.5"><RoleBadge entity={entity} /><span className="text-[10px] font-bold text-slate-500">Level {entity.level}</span></div></div>
            {rightSlot}
          </div>
          <div className="mt-3 flex gap-3"><ResourceBar compact label="HP" value={entity.pools.hp} max={entity.derived.max_hp ?? 1} tone="hp" /><ResourceBar compact label="MP" value={entity.pools.mp} max={entity.derived.max_mp ?? 1} tone="mp" /></div>
          <div className="mt-2 flex items-center gap-2"><div className="h-1 flex-1 overflow-hidden rounded-full bg-black/40"><div className="h-full rounded-full bg-amber-300/70" style={{ width: `${percent(entity.xp, xpNext)}%` }} /></div><span className="font-mono text-[9px] text-slate-600">{entity.xp}/{xpNext} XP</span></div>
          {entity.affinity !== undefined && <div className="mt-1.5 text-[10px] font-semibold text-rose-300/70">Bond {entity.affinity}</div>}
        </div>
      </div>
      {showBlurb && <p className="mt-3 font-serif text-[14px] leading-6 text-slate-400">{entity.blurb}</p>}
    </div>
  );
}

export function AttributeGrid({ props, entity }: { props: DrawerProps; entity: Entity }) {
  return <div className="grid grid-cols-5 gap-1.5">{props.ruleset.attributes.map((attribute) => <div key={attribute.key} className="rounded-xl border border-white/[0.06] bg-black/20 py-2 text-center"><div className="text-[9px] font-bold uppercase tracking-wider text-slate-600">{attribute.shortLabel}</div><div className="mt-0.5 text-sm font-extrabold text-slate-200">{entity.baseAttributes[attribute.key]}</div></div>)}</div>;
}

const statLabels: Record<string, string> = { atk: 'Attack', mag: 'Magic', def: 'Defense', mdef: 'Magic defense', evasion: 'Evasion', hit_bonus: 'Hit bonus' };
export function DerivedStats({ entity }: { entity: Entity }) {
  return <div className="grid grid-cols-3 gap-1.5">{Object.entries(statLabels).map(([key, label]) => <div key={key} className="rounded-lg bg-black/20 px-2 py-1.5"><div className="text-[8px] font-bold uppercase tracking-wider text-slate-600">{label}</div><div className="mt-0.5 font-mono text-xs font-bold text-slate-300">{key === 'hit_bonus' && '+'}{entity.derived[key] ?? 0}</div></div>)}</div>;
}

export function EquipmentGrid({ props, entity }: { props: DrawerProps; entity: Entity }) {
  return <div className="grid grid-cols-2 gap-2">{props.ruleset.equipmentSlots.map((slot) => {
    const item = getItemDef(props.pack, entity.equipment[slot.key]);
    return <div key={slot.key} className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-black/20 px-2.5 py-2"><div className="min-w-0"><div className="text-[8px] font-bold uppercase tracking-wider text-slate-600">{slot.label}</div><div className="truncate text-[10px] font-semibold" style={{ color: item ? getRarityColor(props, item.rarity) : '#596273' }}>{item?.name ?? 'Empty'}</div></div>{item && <button type="button" onClick={() => props.dispatch({ type: 'UNEQUIP_SLOT', entityId: entity.id, slot: slot.key })} className="pressable flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-rose-400/10 hover:text-rose-300" aria-label={`Unequip ${item.name}`}>×</button>}</div>;
  })}</div>;
}

export function SkillList({ props, entity }: { props: DrawerProps; entity: Entity }) {
  return <div className="space-y-2">{entity.skillIds.map((skillId) => {
    const skill = getSkillDef(props.pack, skillId);
    if (!skill) return null;
    return <div key={skillId} className="rounded-xl border border-white/[0.06] bg-black/20 p-2.5"><div className="flex items-start justify-between gap-2"><span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-200"><Sparkles size={12} />{skill.name}</span><span className="shrink-0 font-mono text-[9px] text-slate-500">{skill.mpCost} MP · {skill.cooldown}t CD</span></div><p className="mt-1 text-[10px] leading-4 text-slate-500">{skill.description}</p><div className="mt-1.5 text-[9px] font-semibold text-slate-600">{skill.range} range</div></div>;
  })}</div>;
}

function schemaValue(entity: Entity, key: string, fallback: string): string {
  if (key === 'voice') return entity.voice ?? entity.customFields?.voice ?? fallback;
  if (key === 'never') return entity.never ?? entity.customFields?.never ?? fallback;
  if (key === 'mood') return entity.mood ?? entity.customFields?.mood ?? fallback;
  if (key === 'samples') return entity.samples?.length ? entity.samples.join(' | ') : entity.customFields?.samples ?? fallback;
  return entity.customFields?.[key] ?? fallback;
}

export function DynamicEntityFields({ props, entity }: { props: DrawerProps; entity: Entity }) {
  const notes = (entity.memoryNotes ?? []).filter((memory) => memory.nodeId === props.state.currentNodeId);
  return <div className="space-y-2.5">{props.llmSettings.npcSheetSchema.map((field) => {
    const value = schemaValue(entity, field.key, field.defaultValue);
    const update = (next: string) => props.dispatch({ type: 'SET_ENTITY_FIELD', entityId: entity.id, key: field.key, value: next });
    return <label key={field.key} className="block"><span className="mb-1 flex items-center justify-between text-[10px] font-semibold text-slate-500"><span>{field.label}</span><span className="text-[8px] uppercase tracking-wider text-slate-700">{field.cacheTier}</span></span>{field.type === 'textarea' ? <textarea rows={2} value={value} onChange={(event) => update(event.target.value)} className="w-full resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs leading-5 text-slate-200 focus:border-indigo-300/40 focus:outline-none" /> : <input type={field.type === 'number' ? 'number' : 'text'} value={value} onChange={(event) => update(event.target.value)} className="min-h-11 w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs text-slate-200 focus:border-indigo-300/40 focus:outline-none" />}</label>;
  })}{notes.length > 0 && <div className="rounded-xl border border-emerald-300/10 bg-emerald-300/[0.035] p-3"><div className="mb-2 text-[9px] font-extrabold uppercase tracking-wider text-emerald-300/60">Memories from this location</div>{notes.map((note) => <p key={note.id} className="mt-1 text-[11px] leading-5 text-slate-400">• {note.text}</p>)}</div>}</div>;
}

export function PanelTabs<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (value: T) => void }) {
  return <div className="mb-4 flex rounded-xl border border-white/[0.07] bg-black/20 p-1">{options.map((option) => <button type="button" key={option.id} onClick={() => onChange(option.id)} aria-pressed={value === option.id} className={cn('pressable min-h-11 flex-1 rounded-lg px-2 text-[10px] font-bold', value === option.id ? 'bg-white/[0.09] text-amber-100 shadow-sm' : 'text-slate-500')}>{option.label}</button>)}</div>;
}
