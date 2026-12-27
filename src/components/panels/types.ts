import { CodexDraftInput, GameAction } from '../../engine';
import { SavedCampaignRecord } from '../../store/db';
import { AutoBackupEntry, GameState, NodeExit, Role, StoryArc, WorldPack } from '../../types/game';
import { ApiProfile, LlmGlobalSettings, RequestInspectorRecord } from '../../types/llm';
import { Ruleset } from '../../types/ruleset';
import { PortraitTargetInfo } from '../PortraitUploader';

export type DrawerTab = 'character' | 'party' | 'bag' | 'quests' | 'map' | 'shop' | 'codex' | 'settings' | null;
export type SettingsSection = 'general' | 'apis' | 'prompts' | 'schema' | 'usage' | 'backups';

export interface DrawerProps {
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
  onInspectRecord: (record: RequestInspectorRecord) => void;
  onTestProfile: (profile: ApiProfile) => Promise<{ ok: boolean; message: string }>;
  onAdvanceStoryArc: (arc: StoryArc, resolutionText: string, mode: 'llm' | 'offline') => Promise<{ ok: boolean; message: string }>;
  onRecruitCompanion: (params: { name: string; role: Role; concept: string; addToParty: boolean; mode: 'llm' | 'offline' }) => Promise<{ ok: boolean; message: string }>;
  onRequestCompact: (keepRecent: number, mode: 'llm' | 'offline') => Promise<{ ok: boolean; message: string }>;
  rollingBackups: AutoBackupEntry[];
  savedCopies: SavedCampaignRecord[];
  onExportZip: (options: { includeProfiles: boolean; stripApiKeys: boolean }) => Promise<string>;
  onImportZip: (file: File) => Promise<{ ok: boolean; message: string }>;
  onSaveManualCopy: (label?: string) => Promise<string>;
  onRestoreBackup: (snapshot: GameState | AutoBackupEntry['state']) => void;
  onOpenCampaigns: () => void;
  onTravelExit: (exit: NodeExit) => void;
  textScale: 'small' | 'normal' | 'large';
  onTextScaleChange: (scale: 'small' | 'normal' | 'large') => void;
  reduceMotion: boolean;
  onReduceMotionChange: (reduce: boolean) => void;
  llmBusy?: boolean;
}
