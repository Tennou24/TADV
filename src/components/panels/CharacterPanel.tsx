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
