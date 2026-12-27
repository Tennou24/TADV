import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db, GlobalAssetRecord } from '../store/db';
import { GameState } from '../types/game';
import { ApiProfile, LlmGlobalSettings } from '../types/llm';
import { Ruleset } from '../types/ruleset';
import { migrateGameState } from './gameEngine';

export interface ExportBundleOptions {
  state: GameState;
  ruleset: Ruleset;
  llmSettings: LlmGlobalSettings;
  includeProfiles: boolean;
  stripApiKeys: boolean;
}

export interface ImportedBundleResult {
  state: GameState;
  importedPortraits: number;
  importedProfiles?: ApiProfile[];
  strippedKeysDetected: boolean;
}

function stripKeyFromProfile(profile: ApiProfile, stripApiKeys: boolean): ApiProfile {
  return stripApiKeys ? { ...profile, apiKey: '' } : { ...profile };
}

/** Builds a portable single `.zip` bundle (`campaign.json + ruleset.json + portraits/*.webp + optional api_profiles.json`). */
export async function buildCampaignExportZip(
  options: ExportBundleOptions,
): Promise<{ bytes: Uint8Array; filename: string; portraitCount: number }> {
  const files: Record<string, Uint8Array> = {
    'campaign.json': strToU8(JSON.stringify(options.state, null, 2)),
    'ruleset.json': strToU8(JSON.stringify(options.ruleset, null, 2)),
  };

  if (options.includeProfiles) {
    const profiles = options.llmSettings.profiles.map((p) =>
      stripKeyFromProfile(p, options.stripApiKeys),
    );
    files['api_profiles.json'] = strToU8(
      JSON.stringify({ stripApiKeys: options.stripApiKeys, profiles }, null, 2),
    );
  }

  let portraitCount = 0;
  try {
    const assets = await db.assets.toArray();
    for (const asset of assets) {
      const ext = asset.mimeType.includes('png') ? 'png' : 'webp';
      const buf = new Uint8Array(await asset.blob.arrayBuffer());
      const folder = asset.kind === 'background' ? 'backgrounds' : 'portraits';
      files[`${folder}/${asset.assetId}.${ext}`] = buf;
      portraitCount++;
    }
  } catch {
    // Allow export to proceed even in environments without IndexedDB blobs (e.g. unit tests)
  }

  const bytes = zipSync(files, { level: 6 });
  const safeName = options.state.campaignName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'maverick-world';
  const filename = `${safeName}-day${options.state.clock.day}.zip`;
  return { bytes, filename, portraitCount };
}

export async function importCampaignFromZipBytes(
  bytes: Uint8Array,
  existingProfiles?: ApiProfile[],
): Promise<ImportedBundleResult> {
  const files = unzipSync(bytes);
  const campaignBytes = files['campaign.json'];
  if (!campaignBytes) {
    throw new Error('Zip bundle is missing campaign.json.');
  }

  const rawCampaign = JSON.parse(strFromU8(campaignBytes)) as Partial<GameState> &
    Pick<GameState, 'campaignId' | 'rulesetId' | 'version'>;
  if (!rawCampaign || !rawCampaign.campaignId || !rawCampaign.rulesetId) {
    throw new Error('campaign.json is invalid or missing campaignId/rulesetId.');
  }
  const state = migrateGameState(rawCampaign);

  let importedPortraits = 0;
  for (const [path, content] of Object.entries(files)) {
    const isPortrait = path.startsWith('portraits/');
    const isBackground = path.startsWith('backgrounds/');
    if (!isPortrait && !isBackground) continue;
    const prefix = isPortrait ? 'portraits/' : 'backgrounds/';
    const filename = path.slice(prefix.length);
    const dot = filename.lastIndexOf('.');
    if (dot <= 0) continue;
    const assetId = filename.slice(0, dot);
    const ext = filename.slice(dot + 1).toLowerCase();
    const mimeType = ext === 'png' ? 'image/png' : 'image/webp';
    const blob = new Blob([content.slice()], { type: mimeType });
    const rec: GlobalAssetRecord = {
      assetId,
      kind: isBackground ? 'background' : 'portrait',
      mimeType,
      blob,
      createdAt: Date.now(),
    };
    try {
      await db.assets.put(rec);
      importedPortraits++;
    } catch {
      // Ignore in test environments without IndexedDB
    }
  }

  let importedProfiles: ApiProfile[] | undefined;
  let strippedKeysDetected = false;
  const profilesBytes = files['api_profiles.json'];
  if (profilesBytes) {
    const parsed = JSON.parse(strFromU8(profilesBytes)) as {
      stripApiKeys?: boolean;
      profiles?: ApiProfile[];
    };
    if (Array.isArray(parsed.profiles)) {
      strippedKeysDetected = Boolean(parsed.stripApiKeys);
      const existingById = new Map((existingProfiles ?? []).map((p) => [p.id, p.apiKey]));
      importedProfiles = parsed.profiles.map((p) => ({
        ...p,
        apiKey: p.apiKey || existingById.get(p.id) || '',
      }));
    }
  }

  return { state, importedPortraits, importedProfiles, strippedKeysDetected };
}

export function triggerBrowserZipDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes.slice()], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
