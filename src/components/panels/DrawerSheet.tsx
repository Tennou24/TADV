import { formatClockShort } from '../../engine';
import { BottomSheet } from '../ui/AppUI';
import { CharacterPanel } from './CharacterPanel';
import { InventoryPanel } from './InventoryPanel';
import { JournalPanel } from './JournalPanel';
import { PartyPanel } from './PartyPanel';
import { SettingsPanel } from './SettingsPanel';
import { DrawerProps } from './types';
import { WorldPanel } from './WorldPanel';

const titles: Record<Exclude<DrawerProps['tab'], null>, string> = {
  character: 'Your adventurer',
  party: 'Party & companions',
  bag: 'Inventory',
  quests: 'Quest journal',
  map: 'The world',
  shop: 'Inventory & trade',
  codex: 'World & Codex',
  settings: 'Settings',
};

export function DrawerSheet(props: DrawerProps) {
  if (!props.tab) return null;
  const tab = props.tab;
  return (
    <BottomSheet
      title={titles[tab]}
      subtitle={props.isLandingSettings ? 'Global Maverick settings' : `${formatClockShort(props.state.clock)} · ${props.state.campaignName}`}
      onClose={props.onClose}
      tall
    >
      {tab === 'character' && <CharacterPanel {...props} />}
      {tab === 'party' && <PartyPanel {...props} />}
      {(tab === 'bag' || tab === 'shop') && <InventoryPanel {...props} />}
      {tab === 'quests' && <JournalPanel {...props} />}
      {(tab === 'map' || tab === 'codex') && <WorldPanel {...props} />}
      {tab === 'settings' && <SettingsPanel {...props} />}
    </BottomSheet>
  );
}

export type { DrawerTab, SettingsSection } from './types';
