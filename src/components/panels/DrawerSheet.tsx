import { formatClockShort, formatLifeDateStamp, SLOT_META } from '../../engine';
import { AffectionToastData } from '../life/AdviseModal';
import { BondsPanel } from '../life/BondsPanel';
import { LifePanel } from '../life/LifePanel';
import {
  MePanel,
  SolBagPanel,
  SolTownPanel,
} from '../life/MePanel';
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

const solTitles: Record<Exclude<DrawerProps['tab'], null>, string> = {
  character: 'Me',
  party: 'Bonds',
  bag: 'Bag',
  quests: 'Life',
  map: 'Town Map',
  shop: 'Bag & Counter',
  codex: 'Town Map',
  settings: 'Settings',
};

export function DrawerSheet(
  props: DrawerProps & {
    solTheme?: 'cream' | 'lamp';
    onOpenAdvise?: (npcId: string) => void;
    onSolToast?: (toast: AffectionToastData) => void;
    onOpenEvent?: (eventId: string) => void;
    onStartDate?: (entityIds: string[], venueNodeId: string) => void;
  },
) {
  if (!props.tab) return null;
  const tab = props.tab;
  const isSol = !props.isLandingSettings && (props.state.gameMode ?? 'rpg') === 'slice_of_life';
  const useCozyChrome = isSol && tab !== 'settings';
  const subtitle = props.isLandingSettings
    ? 'Global Maverick settings'
    : isSol && props.state.lifeSim
      ? `${formatLifeDateStamp(props.state.lifeSim)} · ${SLOT_META[props.state.lifeSim.slot].label}`
      : `${formatClockShort(props.state.clock)} · ${props.state.campaignName}`;

  const sheet = (
    <BottomSheet
      title={(isSol ? solTitles : titles)[tab]}
      subtitle={subtitle}
      onClose={props.onClose}
      tall
    >
      {tab === 'character' && (isSol ? <MePanel {...props} /> : <CharacterPanel {...props} />)}
      {tab === 'party' && (isSol ? <BondsPanel {...props} onOpenAdvise={props.onOpenAdvise} onToast={props.onSolToast} onOpenEvent={props.onOpenEvent} onStartDate={props.onStartDate} /> : <PartyPanel {...props} />)}
      {(tab === 'bag' || tab === 'shop') && (isSol ? <SolBagPanel {...props} /> : <InventoryPanel {...props} />)}
      {tab === 'quests' && (isSol ? <LifePanel {...props} onOpenEvent={props.onOpenEvent} onStartDate={props.onStartDate} /> : <JournalPanel {...props} />)}
      {(tab === 'map' || tab === 'codex') && (isSol ? <SolTownPanel {...props} /> : <WorldPanel {...props} />)}
      {tab === 'settings' && <SettingsPanel {...props} />}
    </BottomSheet>
  );

  if (useCozyChrome) {
    return (
      <div className={`sol-shell sol-theme-${props.solTheme ?? 'cream'}`}>
        {sheet}
      </div>
    );
  }
  return sheet;
}

export type { DrawerTab, SettingsSection } from './types';
