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
  importedBackgrounds: number;
  importedProfiles?: ApiProfile[];
  strippedKeysDetected: boolean;
}

export const MAX_ZIP_BYTES = 50 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 500;
export const MAX_UNCOMPRESSED_BYTES = 120 * 1024 * 1024;
const CURRENT_CAMPAIGN_VERSION = 1;

function stripKeyFromProfile(profile: ApiProfile, stripApiKeys: boolean): ApiProfile {
  return stripApiKeys ? { ...profile, apiKey: '' } : { ...profile };
}

function rewriteAssetRefs(state: GameState, idMap: Map<string, string>): GameState {
  if (idMap.size === 0) return state;
  const remap = (id?: string) => (id ? idMap.get(id) ?? id : id);
  const remapSnap = <T extends Pick<GameState, 'portraitOverrides' | 'nodeBackgroundOverrides' | 'entities' | 'dynamicNodes'>>(snap: T): T => ({
    ...snap,
    portraitOverrides: Object.fromEntries(
      Object.entries(snap.portraitOverrides ?? {}).map(([k, ref]) => [
        k,
        { ...ref, portraitId: remap(ref.portraitId) ?? ref.portraitId },
      ]),
    ),
    nodeBackgroundOverrides: snap.nodeBackgroundOverrides
      ? Object.fromEntries(
          Object.entries(snap.nodeBackgroundOverrides).map(([k, bgId]) => [k, remap(bgId) ?? bgId]),
        )
      : snap.nodeBackgroundOverrides,
    entities: Object.fromEntries(
      Object.entries(snap.entities ?? {}).map(([k, ent]) => [
        k,
        ent?.portraitId ? { ...ent, portraitId: remap(ent.portraitId) } : ent,
      ]),
    ),
    dynamicNodes: (snap.dynamicNodes ?? []).map((n) =>
      n.backgroundId ? { ...n, backgroundId: remap(n.backgroundId) } : n,
    ),
  });
  return {
    ...remapSnap(state),
    previousState: state.previousState ? remapSnap(state.previousState) : null,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function validateRawCampaignShape(raw: unknown, expectedRulesetId?: string): Partial<GameState> & Pick<GameState, 'campaignId' | 'rulesetId' | 'version'> {
  if (!isPlainObject(raw)) {
    throw new Error('campaign.json must be a JSON object.');
  }
  if (typeof raw.campaignId !== 'string' || !raw.campaignId.trim()) {
    throw new Error('campaign.json is invalid or missing campaignId.');
  }
  if (typeof raw.rulesetId !== 'string' || !raw.rulesetId.trim()) {
    throw new Error('campaign.json is invalid or missing rulesetId.');
  }
  if (expectedRulesetId && raw.rulesetId !== expectedRulesetId) {
    throw new Error(`Incompatible ruleset "${raw.rulesetId}" (expected "${expectedRulesetId}").`);
  }
  const version = raw.version === undefined ? CURRENT_CAMPAIGN_VERSION : raw.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1 || version > CURRENT_CAMPAIGN_VERSION) {
    throw new Error(`Unsupported campaign save version: ${String(raw.version)}.`);
  }
  if (raw.entities !== undefined && !isPlainObject(raw.entities)) {
    throw new Error('campaign.json has invalid entities map.');
  }
  for (const arrayKey of ['partyIds', 'feed', 'bounties', 'inventory'] as const) {
    if (raw[arrayKey] !== undefined && !Array.isArray(raw[arrayKey])) {
      throw new Error(`campaign.json has invalid ${arrayKey} list.`);
    }
  }
  if (raw.clock !== undefined && (!isPlainObject(raw.clock) || typeof raw.clock.day !== 'number')) {
    throw new Error('campaign.json has invalid clock object.');
  }
  return { ...(raw as Record<string, unknown>), version } as Partial<GameState> & Pick<GameState, 'campaignId' | 'rulesetId' | 'version'>;
}

/** Builds a portable single `.zip` bundle (`campaign.json + ruleset.json + portraits/*.webp + optional api_profiles.json`). */
export async function buildCampaignExportZip(
  options: ExportBundleOptions,
): Promise<{ bytes: Uint8Array; filename: string; portraitCount: number; backgroundCount: number }> {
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
  let backgroundCount = 0;
  try {
    const assets = await db.assets.toArray();
    for (const asset of assets) {
      const ext = asset.mimeType.includes('png') ? 'png' : 'webp';
      const buf = new Uint8Array(await asset.blob.arrayBuffer());
      const folder = asset.kind === 'background' ? 'backgrounds' : 'portraits';
      files[`${folder}/${asset.assetId}.${ext}`] = buf;
      if (asset.kind === 'background') backgroundCount++;
      else portraitCount++;
    }
  } catch {
    // Allow export to proceed even in environments without IndexedDB blobs (e.g. unit tests)
  }

  const bytes = zipSync(files, { level: 6 });
  const safeName = options.state.campaignName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'maverick-world';
  const filename = `${safeName}-day${options.state.clock.day}.zip`;
  return { bytes, filename, portraitCount, backgroundCount };
}

export async function importCampaignFromZipBytes(
  bytes: Uint8Array,
  existingProfiles?: ApiProfile[],
  options?: { expectedRulesetId?: string },
): Promise<ImportedBundleResult> {
  if (bytes.byteLength > MAX_ZIP_BYTES) {
    throw new Error(`Zip bundle exceeds maximum size (${Math.round(MAX_ZIP_BYTES / (1024 * 1024))} MB).`);
  }

  let entryCount = 0;
  let totalUncompressed = 0;
  const files = unzipSync(bytes, {
    filter: (file) => {
      entryCount += 1;
      if (entryCount > MAX_ZIP_ENTRIES) {
        throw new Error(`Zip bundle contains too many entries (max ${MAX_ZIP_ENTRIES}).`);
      }
      totalUncompressed += Math.max(0, file.originalSize || 0);
      if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
        throw new Error(`Zip bundle exceeds uncompressed size limit (${Math.round(MAX_UNCOMPRESSED_BYTES / (1024 * 1024))} MB).`);
      }
      return true;
    },
  });

  const campaignBytes = files['campaign.json'];
  if (!campaignBytes) {
    throw new Error('Zip bundle is missing campaign.json.');
  }

  let parsedCampaign: unknown;
  try {
    parsedCampaign = JSON.parse(strFromU8(campaignBytes));
  } catch {
    throw new Error('campaign.json contains invalid JSON.');
  }
  const rawCampaign = validateRawCampaignShape(parsedCampaign, options?.expectedRulesetId);
  let state = migrateGameState(rawCampaign);

  let importedPortraits = 0;
  let importedBackgrounds = 0;
  const assetIdMap = new Map<string, string>();
  const importTag = Date.now().toString(36);

  for (const [path, content] of Object.entries(files)) {
    const isPortrait = path.startsWith('portraits/');
    const isBackground = path.startsWith('backgrounds/');
    if (!isPortrait && !isBackground) continue;
    const prefix = isPortrait ? 'portraits/' : 'backgrounds/';
    const filename = path.slice(prefix.length);
    if (filename.includes('/') || filename.includes('..')) continue;
    const dot = filename.lastIndexOf('.');
    if (dot <= 0) continue;
    const rawAssetId = filename.slice(0, dot).replace(/[^a-zA-Z0-9_-]/g, '_');
    if (!rawAssetId) continue;
    const ext = filename.slice(dot + 1).toLowerCase();
    const mimeType = ext === 'png' ? 'image/png' : 'image/webp';
    const blob = new Blob([content.slice()], { type: mimeType });

    let finalAssetId = rawAssetId;
    try {
      const existing = await db.assets.get(rawAssetId);
      if (existing) {
        finalAssetId = `${rawAssetId}_imp_${importTag}`;
        assetIdMap.set(rawAssetId, finalAssetId);
      }
      const rec: GlobalAssetRecord = {
        assetId: finalAssetId,
        kind: isBackground ? 'background' : 'portrait',
        mimeType,
        blob,
        createdAt: Date.now(),
      };
      await db.assets.put(rec);
      if (isBackground) importedBackgrounds++;
      else importedPortraits++;
    } catch {
      // Ignore in test environments without IndexedDB
    }
  }

  state = rewriteAssetRefs(state, assetIdMap);

  let importedProfiles: ApiProfile[] | undefined;
  let strippedKeysDetected = false;
  const profilesBytes = files['api_profiles.json'];
  if (profilesBytes) {
    let parsed: { stripApiKeys?: boolean; profiles?: unknown };
    try {
      parsed = JSON.parse(strFromU8(profilesBytes)) as {
        stripApiKeys?: boolean;
        profiles?: unknown;
      };
    } catch {
      throw new Error('api_profiles.json contains invalid JSON.');
    }
    if (Array.isArray(parsed.profiles)) {
      const validProfiles = parsed.profiles.filter(
        (p): p is ApiProfile =>
          isPlainObject(p) && typeof p.id === 'string' && p.id.trim().length > 0 && typeof p.name === 'string',
      );
      strippedKeysDetected = Boolean(parsed.stripApiKeys);
      const existingById = new Map((existingProfiles ?? []).map((p) => [p.id, p.apiKey]));
      importedProfiles = validProfiles.map((p) => ({
        ...p,
        apiKey: (typeof p.apiKey === 'string' && p.apiKey) || existingById.get(p.id) || '',
      }));
    }
  }

  return { state, importedPortraits, importedBackgrounds, importedProfiles, strippedKeysDetected };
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
