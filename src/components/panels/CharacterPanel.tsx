import { useState } from 'react';
import { UserRound } from 'lucide-react';
import { EmptyState } from '../ui/AppUI';
import { AttributeGrid, DerivedStats, DynamicEntityFields, EntityHero, EquipmentGrid, PanelCard, PanelSectionTitle, PanelTabs, PhysicalProfileGrid, SkillList, StatAllocator } from './PanelShared';
import { SkillTreePanel } from './SkillTreePanel';
import { DrawerProps } from './types';

export function CharacterPanel(props: DrawerProps) {
  const [section, setSection] = useState<'overview' | 'skills' | 'identity'>('overview');
  const player = props.state.partyIds.map((id) => props.state.entities[id]).find((entity) => entity?.isPlayer);
  if (!player) return <EmptyState icon={<UserRound size={20} />} title="No active hero" description="Your active player character will appear here when a campaign begins." />;
  return (
    <div className="space-y-4">
      <PanelCard><EntityHero props={props} entity={player} /></PanelCard>
      <PanelTabs
        value={section}
        onChange={setSection}
        options={[
          { id: 'overview', label: 'Adventurer' },
          { id: 'skills', label: `Skills${(player.unspentSkillPoints ?? 0) > 0 ? ` (+${player.unspentSkillPoints})` : ''}` },
          { id: 'identity', label: 'Identity' },
        ]}
      />
      {section === 'overview' ? (
        <>
          <PanelCard>
            <PanelSectionTitle title="Physical profile" detail="Direct reference facts injected cleanly into prompts and portrait tags." />
            {(player.race || player.className || player.pronouns) && (
              <div className="mb-3 flex flex-wrap gap-1.5 text-[11px]">
                {player.race && <span className="rounded-lg border border-amber-200/20 bg-amber-200/[0.08] px-2.5 py-1 font-semibold text-amber-100">{player.race}</span>}
                {player.className && <span className="rounded-lg border border-sky-300/20 bg-sky-300/[0.08] px-2.5 py-1 font-semibold text-sky-100">{player.className}</span>}
                {player.pronouns && <span className="rounded-lg border border-white/10 bg-black/25 px-2.5 py-1 text-slate-300">{player.pronouns}</span>}
              </div>
            )}
            <PhysicalProfileGrid props={props} entity={player} />
            {player.background && (
              <div className="mt-3 border-t border-white/[0.06] pt-2.5">
                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Background</div>
                <p className="mt-1 text-xs leading-5 text-slate-300">{player.background}</p>
              </div>
            )}
          </PanelCard>
          <PanelCard><PanelSectionTitle title="Attributes" /><AttributeGrid props={props} entity={player} /><StatAllocator props={props} entity={player} /></PanelCard>
          <PanelCard><PanelSectionTitle title="Derived statistics" detail="Calculated by the active ruleset and equipped gear." /><DerivedStats entity={player} /></PanelCard>
          <PanelCard><PanelSectionTitle title="Equipment" detail={`Default range band: ${player.defaultBand}`} /><EquipmentGrid props={props} entity={player} /></PanelCard>
          <PanelCard><PanelSectionTitle title="Skills & abilities" /><SkillList props={props} entity={player} /></PanelCard>
        </>
      ) : section === 'skills' ? (
        <PanelCard>
          <PanelSectionTitle title="Skills & Tree" detail="Unlock actives & passives across 3 paths × 10 tiers. Active loadout drives combat." />
          <SkillTreePanel props={props} entity={player} />
        </PanelCard>
      ) : (
        <div className="space-y-4">
          <PanelCard><PanelSectionTitle title="Physical profile" detail="Changes update immediately without resetting your campaign." /><PhysicalProfileGrid props={props} entity={player} /></PanelCard>
          <PanelCard><PanelSectionTitle title="Roleplay sheet" detail="These fields shape the narrator’s portrayal. Changes save immediately without resetting your campaign." /><DynamicEntityFields props={props} entity={player} /></PanelCard>
        </div>
      )}
    </div>
  );
}
