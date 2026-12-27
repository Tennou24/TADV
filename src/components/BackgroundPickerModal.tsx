import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { ImagePlus, LoaderCircle, Sparkles, Trash2, Upload } from 'lucide-react';
import {
  buildBackgroundPromptFromScene,
  formatNovelAiModelBadge,
  generateNovelAiAsset,
  isNovelAiConfigured,
} from '../engine';
import {
  deletePortraitAsset,
  listBackgroundAssets,
  processAndSaveBackground,
  useAssetUrl,
} from '../store/assets';
import { GlobalAssetRecord } from '../store/db';
import { NovelAiSettings } from '../types/llm';
import { ActionButton, BottomSheet, ConfirmDialog } from './ui/AppUI';

export interface BackgroundTargetInfo {
  nodeId: string;
  locationName: string;
  region?: string;
  description?: string;
  genre?: string;
  safeZone?: boolean;
  currentBackgroundId?: string;
}

interface BackgroundPickerModalProps {
  target: BackgroundTargetInfo | null;
  novelAi: NovelAiSettings;
  onClose: () => void;
  onAssign: (backgroundId: string | undefined) => void;
  onOpenImageSettings?: () => void;
}

function BgThumb({
  asset,
  selected,
  onSelect,
  onDelete,
}: {
  asset: GlobalAssetRecord;
  selected: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const url = useAssetUrl(asset.assetId);
  const kb = Math.max(1, Math.round(asset.blob.size / 1024));
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={onSelect}
        className={`relative block h-16 w-24 overflow-hidden rounded-xl border transition ${
          selected ? 'border-amber-300 ring-2 ring-amber-300/40' : 'border-white/10 hover:border-white/25'
        }`}
      >
        {url ? (
          <img src={url} alt="Scene background" className="h-full w-full object-cover" />
        ) : (
          <div className="h-full w-full bg-slate-800" />
        )}
        <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[8px] font-mono text-slate-200">{kb}KB</span>
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label="Delete background asset"
        className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-slate-600 bg-slate-950 text-rose-300 shadow"
      >
        <Trash2 size={11} />
      </button>
    </div>
  );
}

export function BackgroundPickerModal({
  target,
  novelAi,
  onClose,
  onAssign,
  onOpenImageSettings,
}: BackgroundPickerModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [assets, setAssets] = useState<GlobalAssetRecord[]>([]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<GlobalAssetRecord | null>(null);
  const previewUrl = useAssetUrl(target?.currentBackgroundId);
  const naiReady = isNovelAiConfigured(novelAi);

  useEffect(() => {
    if (!target) return;
    setPrompt(
      buildBackgroundPromptFromScene({
        locationName: target.locationName,
        region: target.region,
        description: target.description,
        genre: target.genre,
        safeZone: target.safeZone,
      }),
    );
    setError(null);
    setStatus(null);
    listBackgroundAssets().then(setAssets).catch(() => setAssets([]));
  }, [target]);

  if (!target) return null;

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const saved = await processAndSaveBackground(file);
      onAssign(saved.assetId);
      setAssets(await listBackgroundAssets());
      setStatus(`Saved 832×512 WebP backdrop (${Math.max(1, Math.round(saved.sizeBytes / 1024))} KB).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save background.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerate() {
    if (!prompt.trim() || genBusy) return;
    setGenBusy(true);
    setError(null);
    setStatus(null);
    const res = await generateNovelAiAsset({
      settings: novelAi,
      prompt,
      kind: 'background',
    });
    setGenBusy(false);
    if (!res.ok || !res.assetId) {
      setError(res.error ?? 'NovelAI background generation failed.');
      return;
    }
    onAssign(res.assetId);
    setAssets(await listBackgroundAssets());
    setStatus(`Generated & saved scene background (${Math.max(1, Math.round((res.sizeBytes ?? 0) / 1024))} KB WebP).`);
  }

  async function handleDelete(assetId: string) {
    await deletePortraitAsset(assetId);
    if (target?.currentBackgroundId === assetId) {
      onAssign(undefined);
    }
    setAssets(await listBackgroundAssets());
  }

  return (
    <>
      <BottomSheet
        title={`Scene Backdrop · ${target.locationName}`}
        subtitle="832×512 WebP · Stored in your Global Asset Vault"
        onClose={onClose}
        zIndex={50}
      >
        <div className="space-y-4">
          {/* Preview */}
          <div className="relative h-36 overflow-hidden rounded-2xl border border-white/10 bg-[#12161f]">
            {previewUrl ? (
              <>
                <img src={previewUrl} alt={target.locationName} className="h-full w-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
              </>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-1.5 text-slate-500">
                <ImagePlus size={24} />
                <span className="text-xs">No custom backdrop assigned</span>
              </div>
            )}
            <div className="absolute bottom-3 left-3 right-3">
              <div className="text-[10px] font-bold uppercase tracking-widest text-amber-200/75">{target.region || 'Location'}</div>
              <div className="truncate font-serif text-lg font-semibold text-white">{target.locationName}</div>
            </div>
          </div>

          {/* Upload / Clear */}
          <input ref={fileRef} type="file" accept="image/*" onChange={handleFile} className="hidden" />
          <div className="flex gap-2">
            <ActionButton variant="primary" disabled={busy || genBusy} onClick={() => fileRef.current?.click()} className="flex-1">
              <Upload size={14} />{busy ? 'Compressing…' : 'Upload from Gallery'}
            </ActionButton>
            {target.currentBackgroundId && (
              <ActionButton
                variant="danger"
                onClick={() => {
                  onAssign(undefined);
                  setStatus('Cleared scene backdrop.');
                }}
              >
                Clear
              </ActionButton>
            )}
          </div>

          {/* NovelAI Scene Generation */}
          <div className="rounded-2xl border border-violet-400/20 bg-violet-950/15 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-violet-100">
                <Sparkles size={14} className="text-violet-300" />Generate with NovelAI
              </span>
              {naiReady ? (
                <span className="rounded-full border border-violet-300/25 bg-violet-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-violet-200">
                  {formatNovelAiModelBadge(novelAi)}
                </span>
              ) : onOpenImageSettings ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenImageSettings();
                  }}
                  className="text-[11px] font-semibold text-violet-300 underline"
                >
                  Configure Token
                </button>
              ) : null}
            </div>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe the environment, lighting, and atmosphere…"
              className="w-full rounded-xl border border-white/10 bg-black/30 p-2.5 text-xs leading-5 text-slate-100 placeholder:text-slate-500 focus:border-violet-300/40 focus:outline-none"
            />
            <ActionButton
              disabled={genBusy || !prompt.trim() || !naiReady}
              onClick={() => void handleGenerate()}
              className="w-full border-violet-400/30 bg-violet-500/20 text-violet-100 hover:bg-violet-500/30"
            >
              {genBusy ? <LoaderCircle size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {genBusy ? 'Generating backdrop…' : naiReady ? 'Generate Scene Background' : 'Add NovelAI Token in Settings'}
            </ActionButton>
          </div>

          {error && <div className="rounded-xl border border-rose-500/35 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">{error}</div>}
          {status && <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/50 px-3 py-2 text-xs text-emerald-200">{status}</div>}

          {/* Vault backgrounds */}
          {assets.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Saved Backdrops ({assets.length})
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {assets.map((asset) => (
                  <BgThumb
                    key={asset.assetId}
                    asset={asset}
                    selected={target.currentBackgroundId === asset.assetId}
                    onSelect={() => {
                      onAssign(asset.assetId);
                      setStatus('Assigned backdrop from vault.');
                    }}
                    onDelete={() => setDeleteCandidate(asset)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </BottomSheet>

      {deleteCandidate && (
        <ConfirmDialog
          title="Delete this background asset?"
          description="Removes this scene backdrop from the Global Asset Vault. Worlds using it will return to their atmospheric CSS vignette."
          confirmLabel="Delete backdrop"
          danger
          onClose={() => setDeleteCandidate(null)}
          onConfirm={() => void handleDelete(deleteCandidate.assetId)}
        />
      )}
    </>
  );
}
