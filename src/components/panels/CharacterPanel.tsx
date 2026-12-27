import { useState } from 'react';
import { UserRound } from 'lucide-react';
import { EmptyState } from '../ui/AppUI';
import { AttributeGrid, DerivedStats, DynamicEntityFields, EntityHero, EquipmentGrid, PanelCard, PanelSectionTitle, PanelTabs, SkillList } from './PanelShared';
import { DrawerProps } from './types';

export function CharacterPanel(props: DrawerProps) {
  const [section, setSection] = useState<'overview' | 'identity'>('overview');
  const player = props.state.partyIds.map((id) => props.state.entities[id]).find((entity) => entity?.isPlayer);
  if (!player) return <EmptyState icon={<UserRound size={20} />} title="No active hero" description="Your active player character will appear here when a campaign begins." />;
  return (
    <div className="space-y-4">
      <PanelCard><EntityHero props={props} entity={player} /></PanelCard>
      <PanelTabs value={section} onChange={setSection} options={[{ id: 'overview', label: 'Adventurer' }, { id: 'identity', label: 'Voice & identity' }]} />
      {section === 'overview' ? (
        <>
          {(player.race || player.className || player.age || player.pronouns || player.appearance || player.background) && (
            <PanelCard>
              <PanelSectionTitle title="Protagonist profile" />
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {player.race && <span className="rounded-lg border border-amber-200/20 bg-amber-200/[0.08] px-2.5 py-1 font-semibold text-amber-100">{player.race}</span>}
                {player.className && <span className="rounded-lg border border-sky-300/20 bg-sky-300/[0.08] px-2.5 py-1 font-semibold text-sky-100">{player.className}</span>}
                {player.age && <span className="rounded-lg border border-white/10 bg-black/25 px-2.5 py-1 text-slate-300">Age {player.age}</span>}
                {player.pronouns && <span className="rounded-lg border border-white/10 bg-black/25 px-2.5 py-1 text-slate-300">{player.pronouns}</span>}
              </div>
              {player.appearance && (
                <div className="mt-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Appearance</div>
                  <p className="mt-1 font-serif text-[13.5px] leading-5 text-slate-300">{player.appearance}</p>
                </div>
              )}
              {player.background && (
                <div className="mt-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Background</div>
                  <p className="mt-1 font-serif text-[13.5px] leading-5 text-slate-300">{player.background}</p>
                </div>
              )}
            </PanelCard>
          )}
          <PanelCard><PanelSectionTitle title="Attributes" /><AttributeGrid props={props} entity={player} /></PanelCard>
          <PanelCard><PanelSectionTitle title="Derived statistics" detail="Calculated by the active ruleset and equipped gear." /><DerivedStats entity={player} /></PanelCard>
          <PanelCard><PanelSectionTitle title="Equipment" detail={`Default range band: ${player.defaultBand}`} /><EquipmentGrid props={props} entity={player} /></PanelCard>
          <PanelCard><PanelSectionTitle title="Skills & abilities" /><SkillList props={props} entity={player} /></PanelCard>
        </>
      ) : (
        <PanelCard><PanelSectionTitle title="Roleplay sheet" detail="These fields shape the narrator’s portrayal. Changes save immediately without resetting your campaign." /><DynamicEntityFields props={props} entity={player} /></PanelCard>
      )}
    </div>
  );
}
