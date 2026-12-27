import { useEffect, useState } from 'react';
import { Entity, PortraitRef } from '../types/game';
import { db, GlobalAssetRecord } from './db';

const PORTRAIT_SIZE = 512;
const BG_WIDTH = 832;
const BG_HEIGHT = 512;
const WEBP_QUALITY = 0.86;

const assetListeners = new Set<() => void>();

function notifyAssetChange() {
  for (const listener of assetListeners) {
    listener();
  }
}

export function subscribePortraitAssets(listener: () => void): () => void {
  assetListeners.add(listener);
  return () => {
    assetListeners.delete(listener);
  };
}

/**
 * Resolves the effective portrait reference for any player, companion, ambient NPC, or monster.
 * For spawned monsters like `mob_moss_slime#2`, falls back to the base template ID `mob_moss_slime`.
 */
export function resolvePortraitRef(
  entity: Pick<Entity, 'id' | 'portraitId' | 'portraitFit'>,
  overrides?: Record<string, PortraitRef>,
): PortraitRef | null {
  if (overrides) {
    if (overrides[entity.id]) return overrides[entity.id];
    const hashIdx = entity.id.indexOf('#');
    if (hashIdx > 0) {
      const baseId = entity.id.slice(0, hashIdx);
      if (overrides[baseId]) return overrides[baseId];
    }
  }
  if (entity.portraitId) {
    return {
      portraitId: entity.portraitId,
      fit: entity.portraitFit ?? 'cover',
    };
  }
  return null;
}

/**
 * Loads a WebP (or PNG/JPEG) portrait blob from the global Dexie asset vault.
 * Works identically for Player, Companions, NPCs, and Monsters (`portraitId`).
 * Automatically revokes object URLs on unmount to avoid memory leaks.
 */
export function useAssetUrl(assetId?: string): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    return subscribePortraitAssets(() => setVersion((v) => v + 1));
  }, []);

  useEffect(() => {
    if (!assetId) {
      setUrl(null);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;

    db.assets
      .get(assetId)
      .then((rec) => {
        if (cancelled) return;
        if (!rec?.blob) {
          setUrl(null);
          return;
        }
        createdUrl = URL.createObjectURL(rec.blob);
        setUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setUrl(null);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [assetId, version]);

  return url;
}

export function usePortraitUrl(portraitId?: string): string | null {
  return useAssetUrl(portraitId);
}

function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      reject(new Error('Could not decode image file.'));
    };
    img.src = objUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Center-crops ('cover') or fits ('contain') an image into a 512x512 square canvas,
 * compresses to WebP (with PNG fallback if WebP encoding isn't available), and saves
 * only the blob inside the global IndexedDB `assets` store.
 */
export async function processAndSavePortrait(
  file: Blob,
  options: { fit: 'cover' | 'contain' } = { fit: 'cover' },
): Promise<{ assetId: string; mimeType: string; sizeBytes: number }> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPG, WebP, or GIF).');
  }

  const img = await loadImageElement(file);
  const canvas = document.createElement('canvas');
  canvas.width = PORTRAIT_SIZE;
  canvas.height = PORTRAIT_SIZE;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  ctx.clearRect(0, 0, PORTRAIT_SIZE, PORTRAIT_SIZE);

  if (options.fit === 'cover') {
    const scale = Math.max(PORTRAIT_SIZE / img.naturalWidth, PORTRAIT_SIZE / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const dx = (PORTRAIT_SIZE - drawW) / 2;
    // Slight upper bias (20%) keeps character faces framed cleanly near the top
    const dy = (PORTRAIT_SIZE - drawH) * 0.2;
    ctx.drawImage(img, dx, dy, drawW, drawH);
  } else {
    const scale = Math.min(PORTRAIT_SIZE / img.naturalWidth, PORTRAIT_SIZE / img.naturalHeight);
    const drawW = img.naturalWidth * scale;
    const drawH = img.naturalHeight * scale;
    const dx = (PORTRAIT_SIZE - drawW) / 2;
    const dy = PORTRAIT_SIZE - drawH;
    ctx.drawImage(img, dx, dy, drawW, drawH);
  }

  let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
  let mimeType = 'image/webp';
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/png', 1);
    mimeType = 'image/png';
  }
  if (!blob) {
    throw new Error('Failed to compress portrait image.');
  }

  const assetId = `por_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: GlobalAssetRecord = {
    assetId,
    kind: 'portrait',
    mimeType,
    blob,
    createdAt: Date.now(),
  };

  await db.assets.put(record);
  notifyAssetChange();
  return { assetId, mimeType, sizeBytes: blob.size };
}

export async function listPortraitAssets(): Promise<GlobalAssetRecord[]> {
  const rows = await db.assets.where('kind').equals('portrait').toArray();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function processAndSaveBackground(
  file: Blob,
): Promise<{ assetId: string; mimeType: string; sizeBytes: number }> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPG, WebP, or GIF).');
  }

  const img = await loadImageElement(file);
  const canvas = document.createElement('canvas');
  canvas.width = BG_WIDTH;
  canvas.height = BG_HEIGHT;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  ctx.clearRect(0, 0, BG_WIDTH, BG_HEIGHT);
  const scale = Math.max(BG_WIDTH / img.naturalWidth, BG_HEIGHT / img.naturalHeight);
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  const dx = (BG_WIDTH - drawW) / 2;
  const dy = (BG_HEIGHT - drawH) / 2;
  ctx.drawImage(img, dx, dy, drawW, drawH);

  let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
  let mimeType = 'image/webp';
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/png', 1);
    mimeType = 'image/png';
  }
  if (!blob) {
    throw new Error('Failed to compress background image.');
  }

  const assetId = `bg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const record: GlobalAssetRecord = {
    assetId,
    kind: 'background',
    mimeType,
    blob,
    createdAt: Date.now(),
  };

  await db.assets.put(record);
  notifyAssetChange();
  return { assetId, mimeType, sizeBytes: blob.size };
}

export async function listBackgroundAssets(): Promise<GlobalAssetRecord[]> {
  const rows = await db.assets.where('kind').equals('background').toArray();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deletePortraitAsset(assetId: string): Promise<void> {
  await db.assets.delete(assetId);
  notifyAssetChange();
}
