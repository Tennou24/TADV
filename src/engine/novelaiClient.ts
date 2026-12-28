import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { unzipSync } from 'fflate';
import { processAndSaveBackground, processAndSavePortrait } from '../store/assets';
import { NovelAiEffort, NovelAiSettings } from '../types/llm';

export interface NovelAiModelPreset {
  id: string;
  label: string;
  supportsEffort: boolean;
}

export const NOVELAI_MODEL_PRESETS: NovelAiModelPreset[] = [
  { id: 'nai-diffusion-5-full', label: 'NAI V5 Full', supportsEffort: true },
  { id: 'nai-diffusion-5-curated', label: 'NAI V5 Curated', supportsEffort: false },
  { id: 'nai-diffusion-4-5-full', label: 'NAI 4.5 Full', supportsEffort: false },
  { id: 'nai-diffusion-4-full', label: 'NAI 4 Full', supportsEffort: false },
  { id: 'nai-diffusion-3', label: 'NAI 3 Anime', supportsEffort: false },
];

export const NOVELAI_SAMPLERS = [
  'k_euler_ancestral',
  'k_euler',
  'k_dpmpp_2s_ancestral',
  'k_dpmpp_2m_sde',
  'k_dpmpp_2m',
  'ddim_v3',
] as const;

export const NOVELAI_NOISE_SCHEDULES = [
  'karras',
  'native',
  'exponential',
  'polyexponential',
] as const;

export interface NovelAiResolvedModel {
  model: string;
  isV5: boolean;
  isV4Plus: boolean;
  supportsEffort: boolean;
  isMediumEffort: boolean;
  effectiveEffort: NovelAiEffort;
}

export interface NovelAiGenOptions {
  settings: NovelAiSettings;
  prompt: string;
  negativePrompt?: string;
  kind: 'portrait' | 'background';
  fit?: 'cover' | 'contain';
  seed?: number;
}

export interface NovelAiGenResult {
  ok: boolean;
  assetId?: string;
  sizeBytes?: number;
  error?: string;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function modelSupportsNovelAiEffort(model: string): boolean {
  const lower = model.trim().toLowerCase();
  return (
    lower === 'nai-diffusion-5-full' ||
    lower === 'nai-diffusion-5-full-medium' ||
    lower === 'nai-diffusion-5-full-inpainting' ||
    lower === 'nai-diffusion-5-full-medium-inpainting'
  );
}

export function resolveNovelAiModel(
  settings: Pick<NovelAiSettings, 'model' | 'effort'>,
): NovelAiResolvedModel {
  const raw = settings.model.trim() || 'nai-diffusion-5-full';
  const lower = raw.toLowerCase();
  const requestedEffort: NovelAiEffort = settings.effort === 'medium' ? 'medium' : 'high';
  const supportsEffort = modelSupportsNovelAiEffort(lower);

  let effectiveModel = raw;
  let isMediumEffort = false;

  if (lower === 'nai-diffusion-5-full') {
    if (requestedEffort === 'medium') {
      effectiveModel = 'nai-diffusion-5-full-medium';
      isMediumEffort = true;
    }
  } else if (lower === 'nai-diffusion-5-full-medium') {
    isMediumEffort = true;
  } else if (lower === 'nai-diffusion-5-full-inpainting') {
    if (requestedEffort === 'medium') {
      effectiveModel = 'nai-diffusion-5-full-medium-inpainting';
      isMediumEffort = true;
    }
  } else if (lower === 'nai-diffusion-5-full-medium-inpainting') {
    isMediumEffort = true;
  }

  const effLower = effectiveModel.toLowerCase();
  const isV5 = /^nai-diffusion-5/.test(effLower);
  const isV4Plus = /^nai-diffusion-[4-9]/.test(effLower);

  return {
    model: effectiveModel,
    isV5,
    isV4Plus,
    supportsEffort,
    isMediumEffort,
    effectiveEffort: isMediumEffort ? 'medium' : 'high',
  };
}

export function formatNovelAiModelBadge(
  settings: Pick<NovelAiSettings, 'model' | 'effort'>,
): string {
  const resolved = resolveNovelAiModel(settings);
  const lower = resolved.model.toLowerCase();
  if (lower === 'nai-diffusion-5-full') return 'V5 Full · High';
  if (lower === 'nai-diffusion-5-full-medium') return 'V5 Full · Medium';
  if (lower === 'nai-diffusion-5-curated') return 'V5 Curated';
  if (lower === 'nai-diffusion-4-5-full') return 'V4.5 Full';
  if (lower === 'nai-diffusion-4-full') return 'V4 Full';
  if (lower === 'nai-diffusion-3') return 'V3 Anime';
  return resolved.model;
}

export function isNovelAiConfigured(settings?: NovelAiSettings): boolean {
  return Boolean(settings && settings.apiKey.trim().length > 0 && settings.model.trim().length > 0);
}

export function buildPortraitPromptFromCharacter(params: {
  name: string;
  race?: string;
  className?: string;
  role?: string;
  age?: string;
  appearance?: string;
  profile?: import('../types/game').CharacterAppearance;
  genre?: string;
}): string {
  const p = params.profile;
  const hair = [p?.hairColor, p?.hairStyle ? `${p.hairStyle} hair` : ''].filter(Boolean).join(' ').trim();
  const eyes = p?.eyeColor ? `${p.eyeColor} eyes` : '';
  const ageVal = p?.age || params.age;
  return [
    'portrait, upper body, detailed face, expressive eyes, centered composition',
    params.genre ? `${params.genre} style` : '',
    p?.gender,
    params.race,
    params.className || params.role,
    ageVal ? `age ${ageVal}` : '',
    p?.build,
    hair,
    eyes,
    p?.notableFeatures,
    p?.outfit,
    !p?.hairColor && !p?.eyeColor && !p?.outfit ? params.appearance || params.name : '',
  ]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(', ');
}

export function buildBackgroundPromptFromScene(params: {
  locationName: string;
  region?: string;
  description?: string;
  genre?: string;
  safeZone?: boolean;
}): string {
  return [
    'scenery, no humans, atmospheric environment art, wide establishing shot, cinematic lighting',
    params.genre ? `${params.genre} setting` : '',
    params.locationName,
    params.region,
    params.safeZone === false ? 'ominous mood, perilous atmosphere' : 'inviting atmosphere',
    params.description?.slice(0, 180),
  ]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(', ');
}

export function buildNovelAiRequestPayload(options: NovelAiGenOptions): Record<string, unknown> {
  const { settings, kind } = options;
  const resolved = resolveNovelAiModel(settings);
  const width = kind === 'portrait' ? settings.portraitWidth || 832 : settings.backgroundWidth || 1216;
  const height = kind === 'portrait' ? settings.portraitHeight || 1216 : settings.backgroundHeight || 832;
  const seed = options.seed ?? Math.floor(Math.random() * 2_000_000_000);

  const positive = [options.prompt.trim(), settings.defaultPositiveTags.trim()]
    .filter(Boolean)
    .join(', ');

  // V5 Medium Effort (`nai-diffusion-5-full-medium`) uses a distilled 14-step checkpoint that
  // locks steps=14, sampler='k_euler_ancestral', cfg_rescale=0, and fixed Heavy UC (no custom UC).
  const negative = resolved.isMediumEffort
    ? ''
    : [options.negativePrompt?.trim(), settings.defaultNegativePrompt.trim()]
        .filter(Boolean)
        .join(', ');

  const scale = Math.max(1, Math.min(15, Number(settings.scale ?? 5) || 5));
  const steps = resolved.isMediumEffort
    ? 14
    : Math.max(1, Math.min(50, Math.round(settings.steps || (resolved.isV5 ? 28 : 23))));
  const sampler = resolved.isMediumEffort
    ? 'k_euler_ancestral'
    : settings.sampler || 'k_euler_ancestral';
  const cfgRescale = resolved.isMediumEffort
    ? 0
    : Math.max(0, Math.min(1, Number(settings.cfgRescale ?? 0) || 0));
  const noiseSchedule = settings.noiseSchedule || 'karras';

  const parameters: Record<string, unknown> = {
    width,
    height,
    scale,
    sampler,
    steps,
    n_samples: 1,
    ucPreset: 0,
    qualityToggle: true,
    dynamic_thresholding: false,
    controlnet_strength: 1,
    legacy: false,
    add_original_image: true,
    cfg_rescale: cfgRescale,
    noise_schedule: noiseSchedule,
    seed,
    negative_prompt: negative,
  };

  if (resolved.isV4Plus) {
    parameters.params_version = resolved.isV5 ? 4 : 3;
    parameters.v4_prompt = {
      caption: { base_caption: positive, char_captions: [] },
      use_coords: false,
      use_order: true,
    };
    parameters.v4_negative_prompt = {
      caption: { base_caption: negative, char_captions: [] },
      legacy_uc: false,
    };
  }

  return {
    input: positive,
    model: resolved.model,
    action: 'generate',
    parameters,
  };
}

export async function generateNovelAiAsset(options: NovelAiGenOptions): Promise<NovelAiGenResult> {
  const { settings, kind } = options;
  if (!isNovelAiConfigured(settings)) {
    return { ok: false, error: 'Add your NovelAI Persistent API Token in Settings → Image Gen first.' };
  }

  const base = (settings.baseUrl.trim() || 'https://image.novelai.net').replace(/\/+$/, '');
  const url = base.endsWith('/ai/generate-image') ? base : `${base}/ai/generate-image`;
  const payload = buildNovelAiRequestPayload(options);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${settings.apiKey.trim()}`,
    'Content-Type': 'application/json',
    Accept: 'application/x-zip-compressed, application/octet-stream, */*',
  };

  let zipBytes: Uint8Array;
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.request({
        url,
        method: 'POST',
        headers,
        data: payload,
        responseType: 'arraybuffer',
      });
      if (res.status < 200 || res.status >= 300) {
        const msg = typeof res.data === 'string' ? res.data.slice(0, 200) : `HTTP ${res.status}`;
        return { ok: false, error: `NovelAI error (${res.status}): ${msg}` };
      }
      if (typeof res.data === 'string') {
        zipBytes = base64ToUint8Array(res.data);
      } else if (res.data instanceof ArrayBuffer) {
        zipBytes = new Uint8Array(res.data);
      } else {
        return { ok: false, error: 'Unexpected binary format from native NovelAI response.' };
      }
    } else {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return { ok: false, error: `NovelAI error (${res.status}): ${text.slice(0, 200) || res.statusText}` };
      }
      zipBytes = new Uint8Array(await res.arrayBuffer());
    }
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : 'Network error contacting NovelAI.';
    const corsHint = !Capacitor.isNativePlatform()
      ? ' (In a desktop browser, CORS may block image.novelai.net unless using a proxy Base URL; Android APK uses native HTTP directly.)'
      : '';
    return { ok: false, error: `${rawMsg}${corsHint}` };
  }

  try {
    const files = unzipSync(zipBytes);
    const pngKey = Object.keys(files).find((name) => name.toLowerCase().endsWith('.png')) ?? Object.keys(files)[0];
    if (!pngKey || !files[pngKey]) {
      return { ok: false, error: 'NovelAI zip archive did not contain an image.' };
    }
    const pngBlob = new Blob([files[pngKey].slice()], { type: 'image/png' });
    const saved =
      kind === 'portrait'
        ? await processAndSavePortrait(pngBlob, { fit: options.fit ?? 'cover' })
        : await processAndSaveBackground(pngBlob);
    return { ok: true, assetId: saved.assetId, sizeBytes: saved.sizeBytes };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? `Failed to unpack NovelAI image: ${err.message}` : 'Failed to unpack NovelAI image.',
    };
  }
}
