import Dexie, { type Table } from 'dexie';
import { AutoBackupEntry, GameState } from '../types/game';
import { LlmGlobalSettings, RequestInspectorRecord } from '../types/llm';

export interface SavedCampaignRecord {
  campaignId: string;
  name: string;
  updatedAt: number;
  state: GameState;
}

/** Global asset store separated from campaign JSON (WebP portraits & scene backgrounds). */
export interface GlobalAssetRecord {
  assetId: string;
  kind: 'portrait' | 'background';
  mimeType: string;
  blob: Blob;
  createdAt: number;
}

/** Global settings store (API profiles, prompt blocks, NPC schema, all-time usage, rolling backups). */
export interface GlobalSettingRecord {
  key: string;
  value: LlmGlobalSettings | RequestInspectorRecord[] | AutoBackupEntry[] | string;
  updatedAt: number;
}

class TadvDatabase extends Dexie {
  campaigns!: Table<SavedCampaignRecord, string>;
  assets!: Table<GlobalAssetRecord, string>;
  settings!: Table<GlobalSettingRecord, string>;

  constructor() {
    super('tadv_local_db');
    this.version(1).stores({
      campaigns: 'campaignId, updatedAt',
      assets: 'assetId, kind, createdAt',
    });
    this.version(2).stores({
      campaigns: 'campaignId, updatedAt',
      assets: 'assetId, kind, createdAt',
      settings: 'key, updatedAt',
    });
  }
}

export const db = new TadvDatabase();

export const ACTIVE_CAMPAIGN_ID_SETTING_KEY = 'active_campaign_id';

export async function saveCampaignState(state: GameState): Promise<boolean> {
  try {
    await db.campaigns.put({
      campaignId: state.campaignId,
      name: state.campaignName,
      updatedAt: Date.now(),
      state,
    });
    return true;
  } catch (err) {
    console.warn('Could not persist campaign to IndexedDB:', err);
    return false;
  }
}

export async function loadCampaignState(campaignId: string): Promise<GameState | null> {
  try {
    const rec = await db.campaigns.get(campaignId);
    return rec?.state ?? null;
  } catch (err) {
    console.warn('Could not load campaign from IndexedDB:', err);
    return null;
  }
}

export async function deleteCampaignState(campaignId: string): Promise<boolean> {
  try {
    await db.campaigns.delete(campaignId);
    return true;
  } catch (err) {
    console.warn('Could not delete campaign from IndexedDB:', err);
    return false;
  }
}

export async function listSavedCampaignCopies(): Promise<SavedCampaignRecord[]> {
  try {
    const rows = await db.campaigns.toArray();
    return rows.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function loadGlobalSetting<T>(key: string): Promise<T | null> {
  try {
    const rec = await db.settings.get(key);
    return (rec?.value as T) ?? null;
  } catch (err) {
    console.warn(`Could not load global setting "${key}":`, err);
    return null;
  }
}

export async function saveGlobalSetting<T>(key: string, value: T): Promise<void> {
  try {
    await db.settings.put({
      key,
      value: value as GlobalSettingRecord['value'],
      updatedAt: Date.now(),
    });
  } catch (err) {
    console.warn(`Could not save global setting "${key}":`, err);
  }
}
