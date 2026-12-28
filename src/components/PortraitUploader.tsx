import { ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  buildPortraitPromptFromCharacter,
  formatNovelAiModelBadge,
  generateNovelAiAsset,
  isNovelAiConfigured,
} from '../engine';
import {
  deletePortraitAsset,
  listPortraitAssets,
  processAndSavePortrait,
  resolvePortraitRef,
  usePortraitUrl,
} from '../store/assets';
import { GlobalAssetRecord } from '../store/db';
import { PortraitRef, Role } from '../types/game';
import { NovelAiSettings } from '../types/llm';
import { PortraitFrame } from './PortraitFrame';
import { BottomSheet, ConfirmDialog } from './ui/AppUI';
import { Camera, LoaderCircle, Sparkles, Trash2 } from 'lucide-react';

export interface PortraitTargetInfo {
  targetKind: 'entity' | 'ambient' | 'mob';
  targetId: string;
  name: string;
  role: Role;
  monogram: string;
  accentColor: string;
  portraitId?: string;
  portraitFit?: 'cover' | 'contain';
  isEnemy?: boolean;
  appearance?: string;
  race?: string;
  className?: string;
  age?: string;
  profile?: import('../types/game').CharacterAppearance;
}

interface PortraitUploaderProps {
  target: PortraitTargetInfo | null;
  overrides: Record<string, PortraitRef>;
  novelAi?: NovelAiSettings;
  worldGenre?: string;
  onOpenImageSettings?: () => void;
  onClose: () => void;
  onAssign: (portraitId: string | undefined, fit: 'cover' | 'contain') => void;
}

function VaultThumb({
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
  const url = usePortraitUrl(asset.assetId);
  const kb = Math.max(1, Math.round(asset.blob.size / 1024));
  return (
    <div className="relative group">
      <button
        type="button"
        onClick={onSelect}
        className={`relative block h-16 w-16 overflow-hidden rounded-xl border transition ${
          selected ? 'border-amber-400 ring-2 ring-amber-400/50' : 'border-slate-700 hover:border-slate-500'
        }`}
        title={`Use portrait (${kb} KB ${asset.mimeType.replace('image/', '').toUpperCase()})`}
      >
        {url ? (
          <img src={url} alt="Vault portrait" className="h-full w-full object-cover object-top" />
        ) : (
          <div className="h-full w-full bg-slate-800" />
        )}
        <span className="absolute inset-x-0 bottom-0 bg-black/70 text-[8px] font-mono text-slate-200">
          {kb}KB
        </span>
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label="Delete asset from vault"
        className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full border border-slate-600 bg-slate-950 text-rose-300 shadow-lg hover:bg-rose-950"
      >
        <Trash2 size={12} />
      </button>
    </div>
  );
}

export function PortraitUploader({
  target,
  overrides,
  novelAi,
  worldGenre,
  onOpenImageSettings,
  onClose,
  onAssign,
}: PortraitUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentRef = target
    ? resolvePortraitRef(
        { id: target.targetId, portraitId: target.portraitId, portraitFit: target.portraitFit },
        overrides,
      )
    : null;
  const [fit, setFit] = useState<'cover' | 'contain'>(
    currentRef?.fit ?? (target?.targetKind === 'mob' ? 'contain' : 'cover'),
  );
  const [assets, setAssets] = useState<GlobalAssetRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const [naiPrompt, setNaiPrompt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<GlobalAssetRecord | null>(null);
  const naiReady = isNovelAiConfigured(novelAi);

  useEffect(() => {
    if (!target) return;
    const resolved = resolvePortraitRef(
      { id: target.targetId, portraitId: target.portraitId, portraitFit: target.portraitFit },
      overrides,
    );
    setFit(resolved?.fit ?? (target.targetKind === 'mob' ? 'contain' : 'cover'));
    setNaiPrompt(
      buildPortraitPromptFromCharacter({
        name: target.name,
        race: target.race,
        className: target.className,
        role: target.role,
        age: target.age,
        appearance: target.appearance,
        profile: target.profile,
        genre: worldGenre,
      }),
    );
    setError(null);
    setStatus(null);
    listPortraitAssets().then(setAssets).catch(() => setAssets([]));
  }, [target, overrides, worldGenre]);

  if (!target) return null;

  const previewEntity = {
    id: target.targetId,
    name: target.name,
    role: target.role,
    monogram: target.monogram,
    accentColor: target.accentColor,
    portraitId: currentRef?.portraitId,
    portraitFit: fit,
    isEnemy: target.isEnemy,
  };

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const saved = await processAndSavePortrait(file, { fit });
      onAssign(saved.assetId, fit);
      const updated = await listPortraitAssets();
      setAssets(updated);
      const kb = Math.max(1, Math.round(saved.sizeBytes / 1024));
      setStatus(`Saved 512×512 ${saved.mimeType.replace('image/', '').toUpperCase()} (${kb} KB) to Global Vault.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save portrait.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateNovelAi() {
    if (!novelAi || !naiPrompt.trim() || genBusy) return;
    setGenBusy(true);
    setError(null);
    setStatus(null);
    const res = await generateNovelAiAsset({
      settings: novelAi,
      prompt: naiPrompt,
      kind: 'portrait',
      fit,
    });
    setGenBusy(false);
    if (!res.ok || !res.assetId) {
      setError(res.error ?? 'NovelAI portrait generation failed.');
      return;
    }
    onAssign(res.assetId, fit);
    setAssets(await listPortraitAssets());
    const kb = Math.max(1, Math.round((res.sizeBytes ?? 0) / 1024));
    setStatus(`Generated & saved NovelAI portrait (${kb} KB WebP) to Global Vault.`);
  }

  async function handleDeleteAsset(assetId: string) {
    try {
      await deletePortraitAsset(assetId);
      if (currentRef?.portraitId === assetId) {
        onAssign(undefined, fit);
      }
      setAssets(await listPortraitAssets());
    } catch {
      setError('Could not delete asset from vault.');
    }
  }

  function handleFitChange(nextFit: 'cover' | 'contain') {
    setFit(nextFit);
    if (currentRef?.portraitId) {
      onAssign(currentRef.portraitId, nextFit);
    }
  }

  return (
    <>
    <BottomSheet title={`Portrait · ${target.name}`} subtitle="512×512 WebP · Stored in the global asset vault" onClose={onClose} zIndex={50}>
      <div className="space-y-3">

        {/* Live alignment preview: Stage 4:5 + Mini Speech Tag */}
        <div className="flex items-center justify-center gap-5 rounded-2xl border border-slate-800 bg-slate-950/70 p-3">
          <div className="flex flex-col items-center gap-1">
            <div className="w-[88px]">
              <PortraitFrame entity={previewEntity} variant="stage" fit={fit} />
            </div>
            <span className="text-[9px] font-medium uppercase tracking-wider text-slate-400">
              Battle Stage 4:5
            </span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <PortraitFrame entity={previewEntity} variant="mini" fit={fit} className="h-12 w-12 text-base" />
            <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-2 py-0.5 text-[10px]">
              <PortraitFrame entity={previewEntity} variant="mini" fit={fit} className="h-4 w-4 text-[8px]" />
              <span className="font-semibold text-white">{target.name}</span>
              <span className="text-slate-400">· {target.role}</span>
            </div>
            <span className="text-[9px] font-medium uppercase tracking-wider text-slate-400">
              Strip &amp; Speech Pill
            </span>
          </div>
        </div>

        {/* Cover vs Contain toggle */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-900 p-1 text-[11px]">
          <button
            type="button"
            onClick={() => handleFitChange('cover')}
            className={`rounded-lg py-1.5 font-semibold transition ${
              fit === 'cover' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Cover (Bust Portrait)
          </button>
          <button
            type="button"
            onClick={() => handleFitChange('contain')}
            className={`rounded-lg py-1.5 font-semibold transition ${
              fit === 'contain' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            Contain (Full Sprite)
          </button>
        </div>

        {/* Upload / Clear buttons */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <span className="inline-flex items-center justify-center gap-1.5"><Camera size={14} />{busy ? 'Compressing…' : 'Upload / pick image'}</span>
          </button>
          {currentRef?.portraitId && (
            <button
              type="button"
              onClick={() => {
                onAssign(undefined, fit);
                setStatus('Cleared portrait (reverted to monogram crest).');
              }}
              className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-200"
            >
              Clear
            </button>
          )}
        </div>

        {/* Optional NovelAI Generation */}
        {novelAi && (
          <div className="rounded-2xl border border-violet-400/20 bg-violet-950/15 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-violet-100">
                <Sparkles size={13} className="text-violet-300" />Generate with NovelAI
              </span>
              {naiReady ? (
                <span className="rounded-full border border-violet-300/25 bg-violet-500/15 px-2 py-0.5 font-mono text-[9px] font-semibold text-violet-200">
                  {formatNovelAiModelBadge(novelAi)}
                </span>
              ) : onOpenImageSettings ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenImageSettings();
                  }}
                  className="text-[10px] font-semibold text-violet-300 underline"
                >
                  Configure Token
                </button>
              ) : null}
            </div>
            <textarea
              rows={2}
              value={naiPrompt}
              onChange={(e) => setNaiPrompt(e.target.value)}
              placeholder="Portrait visual tags…"
              className="w-full rounded-xl border border-white/10 bg-black/30 p-2 text-[11px] leading-4 text-slate-100"
            />
            <button
              type="button"
              disabled={genBusy || busy || !naiReady || !naiPrompt.trim()}
              onClick={() => void handleGenerateNovelAi()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-violet-400/30 bg-violet-500/20 py-2 text-xs font-bold text-violet-100 disabled:opacity-40"
            >
              {genBusy ? <LoaderCircle size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {genBusy ? 'Generating portrait…' : naiReady ? 'Generate NovelAI Portrait' : 'Add NovelAI Token in Settings'}
            </button>
          </div>
        )}

        {error && <div className="rounded-lg border border-rose-500/40 bg-rose-950/60 px-2.5 py-1.5 text-[11px] text-rose-200">{error}</div>}
        {status && <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-1.5 text-[11px] text-emerald-200">{status}</div>}

        {/* Existing Global Vault portraits */}
        {assets.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Global Portrait Vault ({assets.length})
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {assets.map((asset) => (
                <VaultThumb
                  key={asset.assetId}
                  asset={asset}
                  selected={currentRef?.portraitId === asset.assetId}
                  onSelect={() => {
                    onAssign(asset.assetId, fit);
                    setStatus('Assigned portrait from vault.');
                  }}
                  onDelete={() => setDeleteCandidate(asset)}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
    {deleteCandidate && <ConfirmDialog title="Delete this portrait asset?" description="This removes the image from the global vault. Characters using it will return to their monogram portraits. Campaign progress is not affected." confirmLabel="Delete portrait" danger onClose={() => setDeleteCandidate(null)} onConfirm={() => void handleDeleteAsset(deleteCandidate.assetId)} />}
    </>
  );
}
