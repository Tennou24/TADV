import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { unzipSync } from 'fflate';
import { processAndSaveBackground, processAndSavePortrait } from '../store/assets';
import { NovelAiSettings } from '../types/llm';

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
  genre?: string;
}): string {
  return [
    'portrait, upper body, detailed face, expressive eyes, centered composition',
    params.genre ? `${params.genre} style` : '',
    params.race,
    params.className || params.role,
    params.age ? `age ${params.age}` : '',
    params.appearance || params.name,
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
  const width = kind === 'portrait' ? settings.portraitWidth || 832 : settings.backgroundWidth || 1216;
  const height = kind === 'portrait' ? settings.portraitHeight || 1216 : settings.backgroundHeight || 832;
  const seed = options.seed ?? Math.floor(Math.random() * 2_000_000_000);

  const positive = [options.prompt.trim(), settings.defaultPositiveTags.trim()]
    .filter(Boolean)
    .join(', ');
  const negative = [options.negativePrompt?.trim(), settings.defaultNegativePrompt.trim()]
    .filter(Boolean)
    .join(', ');

  const isV4 = settings.model.toLowerCase().includes('nai-diffusion-4');
  const parameters: Record<string, unknown> = {
    width,
    height,
    scale: settings.scale || 5.5,
    sampler: settings.sampler || 'k_euler_ancestral',
    steps: Math.max(1, Math.min(50, Math.round(settings.steps || 23))),
    n_samples: 1,
    ucPreset: 0,
    qualityToggle: true,
    dynamic_thresholding: false,
    controlnet_strength: 1,
    legacy: false,
    add_original_image: true,
    cfg_rescale: 0,
    noise_schedule: 'karras',
    seed,
    negative_prompt: negative,
  };

  if (isV4) {
    parameters.params_version = 3;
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
    model: settings.model.trim() || 'nai-diffusion-4-5-full',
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
