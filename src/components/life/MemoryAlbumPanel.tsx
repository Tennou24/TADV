import { useEffect, useState } from 'react';
import { Award, Camera, ImagePlus } from 'lucide-react';
import { SEASON_LABELS } from '../../engine/lifeClock';
import { db } from '../../store/db';
import { GameState } from '../../types/game';
import { findWorldNode } from '../../engine';
import { WorldPack } from '../../types/game';

function AlbumCgThumb({ assetId, alt }: { assetId?: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!assetId) {
      setUrl(null);
      return;
    }
    let active = true;
    let objUrl: string | null = null;
    void db.assets.get(assetId).then((rec) => {
      if (!active || !rec) return;
      objUrl = URL.createObjectURL(rec.blob);
      setUrl(objUrl);
    });
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [assetId]);

  if (!url) {
    return (
      <div
        className="flex h-28 items-center justify-center rounded-xl border border-dashed"
        style={{ background: 'var(--p-soft)', borderColor: 'var(--p-line)', color: 'var(--p-mute)' }}
      >
        <Camera size={22} />
      </div>
    );
  }
  return <img src={url} alt={alt} className="h-32 w-full rounded-xl object-cover" />;
}

export function MemoryAlbumPanel({
  state,
  pack,
  onAttachCg,
}: {
  state: GameState;
  pack: WorldPack;
  onAttachCg: (memoryId: string, assetId: string) => void;
}) {
  const album = state.lifeSim?.memoryAlbum ?? [];
  const keepsakes = state.lifeSim?.keepsakes ?? [];

  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleUpload(memoryId: string, file: File | undefined, inputEl?: HTMLInputElement) {
    if (inputEl) inputEl.value = '';
    if (!file) return;
    setUploadError(null);
    if (!file.type.startsWith('image/')) {
      setUploadError('Select an image file (PNG, JPEG, or WebP).');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setUploadError('Image exceeds the 6 MB limit.');
      return;
    }
    try {
      const prevAssetId = album.find((e) => e.id === memoryId)?.cgAssetId;
      const assetId = `cg_${memoryId}_${Date.now()}`;
      await db.assets.put({
        assetId,
        kind: 'background',
        mimeType: file.type || 'image/png',
        blob: file,
        createdAt: Date.now(),
      });
      onAttachCg(memoryId, assetId);
      if (prevAssetId && prevAssetId !== assetId && prevAssetId.startsWith('cg_')) {
        void db.assets.delete(prevAssetId).catch(() => {});
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to save image.');
    }
  }

  return (
    <div className="space-y-3">
      {uploadError && (
        <div
          className="rounded-xl border px-3 py-2 text-[11px] font-semibold"
          style={{ background: 'var(--p-err-bg)', borderColor: 'var(--p-err-line)', color: 'var(--p-err)' }}
        >
          {uploadError}
        </div>
      )}
      {keepsakes.length > 0 && (
        <section className="sol-card space-y-2 rounded-2xl p-3.5">
          <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em]" style={{ color: 'var(--p-mute)' }}>
            <Award size={12} style={{ color: 'var(--p-acc)' }} /> Tier 5 Keepsakes
          </div>
          {keepsakes.map((ks) => (
            <div key={ks.id} className="rounded-xl border px-3 py-2 text-[11px]" style={{ background: 'var(--p-paper)', borderColor: 'var(--p-line)' }}>
              <div className="font-bold" style={{ color: 'var(--p-ink)' }}>{ks.name}</div>
              <div className="text-[10px]" style={{ color: 'var(--p-sub)' }}>{ks.description}</div>
              <div className="mt-0.5 text-[9.5px] font-bold" style={{ color: 'var(--p-acc)' }}>
                Title unlocked: “{ks.titleUnlocked}”
              </div>
            </div>
          ))}
        </section>
      )}

      {album.length === 0 ? (
        <div className="sol-card rounded-2xl p-6 text-center text-xs" style={{ color: 'var(--p-sub)' }}>
          No polaroids pinned yet. Finish a Heart Event, Festival, Anniversary, or Unforgettable Date to fill your album!
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {[...album].reverse().map((entry) => {
            const venueName = findWorldNode(pack, state, entry.venueNodeId)?.name ?? entry.venueNodeId;
            return (
              <article key={entry.id} className="sol-card space-y-2 rounded-2xl p-3">
                <AlbumCgThumb assetId={entry.cgAssetId} alt={entry.title} />
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="sol-hand truncate text-lg leading-5" style={{ color: 'var(--p-ink)' }}>
                      {entry.title}
                    </h4>
                    <div className="text-[9.5px] font-bold" style={{ color: 'var(--p-mute)' }}>
                      Day {entry.day} · {SEASON_LABELS[entry.season]} · {venueName}
                    </div>
                  </div>
                  <label className="sol-chip pressable inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[9.5px] font-bold">
                    <ImagePlus size={11} />
                    <span>{entry.cgAssetId ? 'Swap CG' : 'Add CG'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleUpload(entry.id, e.target.files?.[0], e.currentTarget)}
                    />
                  </label>
                </div>
                <p className="text-[11px] leading-4" style={{ color: 'var(--p-sub)' }}>
                  {entry.summary}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
