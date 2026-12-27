import { useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  Circle,
  Clock3,
  Compass,
  Copy,
  Download,
  FilePlus2,
  Globe2,
  Home,
  KeyRound,
  LoaderCircle,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Swords,
  Trash2,
  Upload,
} from 'lucide-react';
import { SavedCampaignRecord } from '../../store/db';
import { PlayMode } from '../../types/game';
import { cn } from '../../lib/utils';
import { PortraitFrame } from '../PortraitFrame';
import { ActionButton, Badge, BottomSheet, ConfirmDialog, EmptyState, IconButton } from '../ui/AppUI';

export interface CampaignSetup {
  campaignName: string;
  heroName: string;
  playMode: PlayMode;
}

export function BrandMark({ large = false }: { large?: boolean }) {
  return (
    <div
      className={cn(
        'relative flex items-center justify-center rounded-[22px] border border-amber-200/25 bg-gradient-to-br from-amber-200/[0.16] via-amber-300/[0.05] to-indigo-400/[0.08] shadow-[0_14px_45px_rgba(200,151,72,0.14)]',
        large ? 'h-16 w-16' : 'h-10 w-10 rounded-xl',
      )}
    >
      <Compass size={large ? 30 : 20} strokeWidth={1.5} className="text-amber-200" />
      <Sparkles size={large ? 13 : 9} className="absolute right-2.5 top-2.5 text-sky-300" />
    </div>
  );
}

export function LoadingScreen() {
  return (
    <div className="game-shell relative mx-auto flex h-dvh w-full max-w-[480px] flex-col items-center justify-center border-x border-white/[0.06] px-8 text-center">
      <BrandMark large />
      <h1 className="mt-5 font-serif text-3xl font-semibold tracking-tight text-white">Maverick</h1>
      <p className="mt-2 text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Preparing your worlds</p>
      <LoaderCircle size={20} className="mt-7 animate-spin text-amber-200/70" />
    </div>
  );
}

interface LandingScreenProps {
  worlds: SavedCampaignRecord[];
  llmReady: boolean;
  activeModelLabel: string;
  hasDraft: boolean;
  onCreateWorld: () => void;
  onResumeDraft: () => void;
  onOpenWorld: (campaignId: string) => void | Promise<void>;
  onDeleteWorld: (campaignId: string) => void | Promise<void>;
  onImport: (file: File) => Promise<{ ok: boolean; message: string }>;
  onOpenSettings: (section?: 'general' | 'apis' | 'image_gen') => void;
}

function getWorldModeLabel(record: SavedCampaignRecord): string {
  const mode = record.state.gameMode ?? 'rpg';
  if (mode === 'slice_of_life') return 'Slice-of-Life';
  if (mode === 'chat') return '1-on-1 Chat';
  return 'Tabletop RPG';
}

export function LandingScreen({
  worlds,
  llmReady,
  activeModelLabel,
  hasDraft,
  onCreateWorld,
  onResumeDraft,
  onOpenWorld,
  onDeleteWorld,
  onImport,
  onOpenSettings,
}: LandingScreenProps) {
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const deleting = worlds.find((w) => w.campaignId === deleteId);

  const handleImport = async (file?: File) => {
    if (!file || busy) return;
    setBusy(true);
    const res = await onImport(file);
    setImportMsg(res.message);
    setBusy(false);
    if (res.ok && fileRef.current) fileRef.current.value = '';
  };

  return (
    <>
      <div className="game-shell relative mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden border-x border-white/[0.06] text-slate-100">
        {/* Top bar */}
        <header className="pt-safe z-10 flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#0d1118]/85 px-4 pb-3 backdrop-blur-xl">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <div>
              <div className="font-serif text-lg font-semibold leading-none tracking-tight text-white">Maverick</div>
              <div className="mt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-amber-200/60">AI World Studio</div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenSettings('apis')}
              className={cn(
                'pressable flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold',
                llmReady
                  ? 'border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200'
                  : 'border-amber-300/25 bg-amber-300/[0.09] text-amber-200',
              )}
              title={llmReady ? `Active model: ${activeModelLabel}` : 'Set up your AI narrator'}
            >
              {llmReady ? <Circle size={7} className="fill-emerald-400 text-emerald-400" /> : <KeyRound size={12} />}
              <span className="max-w-[116px] truncate">{llmReady ? activeModelLabel.split('/').at(-1) : 'Set up AI'}</span>
            </button>
            <IconButton label="Open settings" onClick={() => onOpenSettings('general')}>
              <Settings2 size={17} />
            </IconButton>
          </div>
        </header>

        {/* Scrollable body */}
        <main className="pb-safe min-h-0 flex-1 overflow-y-auto px-4 pt-5">
          {/* Hero CTA */}
          <section className="scene-vignette relative overflow-hidden rounded-[24px] border border-amber-200/15 p-5 shadow-[0_20px_55px_rgba(0,0,0,0.3)]">
            <div className="relative z-10">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-200/20 bg-amber-200/[0.08] px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-200">
                <Sparkles size={11} />Genre-Agnostic Sandbox
              </div>
              <h1 className="mt-3 font-serif text-[30px] font-semibold leading-[1.12] tracking-[-0.025em] text-white">
                Build any world.<br />Live inside it.
              </h1>
              <p className="mt-2.5 max-w-[330px] text-[13px] leading-5 text-slate-300/85">
                Start from a blank canvas or let AI organize your lore dump into a playable world with custom races, rules, cast, and portraits.
              </p>

              <div className="mt-5 flex flex-wrap gap-2.5">
                <ActionButton variant="primary" onClick={onCreateWorld} className="min-h-12 flex-[2] text-sm">
                  <Plus size={17} />Create New World<ChevronRight size={16} />
                </ActionButton>
                <ActionButton disabled={busy} onClick={() => fileRef.current?.click()} className="min-h-12 flex-1">
                  <Upload size={15} />Import
                </ActionButton>
                <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(e) => void handleImport(e.target.files?.[0])} />
              </div>

              {hasDraft && (
                <button
                  type="button"
                  onClick={onResumeDraft}
                  className="pressable mt-3 flex w-full items-center justify-between rounded-xl border border-indigo-300/20 bg-indigo-400/[0.08] px-3.5 py-2.5 text-left text-xs font-semibold text-indigo-100"
                >
                  <span className="inline-flex items-center gap-2"><Sparkles size={14} className="text-indigo-300" />Unfinished World draft saved</span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-indigo-200">Resume<ChevronRight size={13} /></span>
                </button>
              )}
            </div>
          </section>

          {importMsg && (
            <div className="mt-3 rounded-xl border border-sky-300/20 bg-sky-400/[0.07] px-3.5 py-2.5 text-xs leading-5 text-sky-200">
              {importMsg}
            </div>
          )}

          {!llmReady && (
            <button
              type="button"
              onClick={() => onOpenSettings('apis')}
              className="pressable mt-3.5 flex w-full items-center gap-3 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] px-3.5 py-3 text-left"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-300/15 text-amber-200">
                <KeyRound size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold text-amber-100">Connect your AI Narrator</div>
                <div className="mt-0.5 text-[11px] text-slate-400">Add OpenRouter or any OpenAI-compatible URL &amp; pick a model from live /models.</div>
              </div>
              <ChevronRight size={16} className="shrink-0 text-amber-200/70" />
            </button>
          )}

          {/* Worlds Library */}
          <section className="mt-6 pb-6">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Globe2 size={14} className="text-amber-200/70" />
                <h2 className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-slate-400">Your Worlds</h2>
              </div>
              <Badge>{worlds.length}</Badge>
            </div>

            {worlds.length === 0 ? (
              <EmptyState
                icon={<FilePlus2 size={22} />}
                title="No worlds created yet"
                description="Tap Create New World to choose your mode, craft or AI-organize your setting, and build your protagonist."
                action={<ActionButton variant="primary" onClick={onCreateWorld}><Plus size={15} />Create your first World</ActionButton>}
              />
            ) : (
              <div className="space-y-3">
                {worlds.map((world) => {
                  const player = world.state.partyIds
                    .map((id) => world.state.entities[id])
                    .find((entity) => entity?.isPlayer);
                  const genre = world.state.worldConfig?.genre || 'Tabletop RPG';
                  return (
                    <article
                      key={world.campaignId}
                      className="surface group rounded-2xl p-3.5 transition hover:border-amber-200/25"
                    >
                      <div className="flex items-start gap-3">
                        {player ? (
                          <PortraitFrame
                            entity={player}
                            overrides={world.state.portraitOverrides}
                            variant="mini"
                            className="h-12 w-12 shrink-0 rounded-xl text-base"
                          />
                        ) : (
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-amber-200/20 bg-amber-200/[0.08] text-amber-200">
                            <Globe2 size={20} />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="gold"><Swords size={9} />{getWorldModeLabel(world)}</Badge>
                            {genre && genre !== getWorldModeLabel(world) && <Badge>{genre}</Badge>}
                          </div>
                          <h3 className="mt-1.5 truncate font-serif text-xl font-semibold leading-6 text-white">
                            {world.name}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-400">
                            {player && <span className="truncate font-medium text-slate-300">{player.name}</span>}
                            <span className="inline-flex items-center gap-1"><Clock3 size={11} />Day {world.state.clock.day}</span>
                            <span>Turn {world.state.turnCount}</span>
                          </div>
                        </div>
                        <IconButton
                          label={`Delete ${world.name}`}
                          size="sm"
                          onClick={() => setDeleteId(world.campaignId)}
                          className="border-transparent bg-transparent text-rose-300/60 hover:text-rose-200"
                        >
                          <Trash2 size={15} />
                        </IconButton>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                        <span className="text-[10px] text-slate-500">
                          Updated {new Date(world.updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                        </span>
                        <ActionButton
                          variant="primary"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            await onOpenWorld(world.campaignId);
                            setBusy(false);
                          }}
                          className="min-h-9 px-3.5 text-xs"
                        >
                          Enter World<ChevronRight size={14} />
                        </ActionButton>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>

      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.name}”?`}
          description="This permanently removes this local World. Other Worlds, global portraits, backgrounds, and API settings stay untouched."
          confirmLabel="Delete World"
          danger
          onClose={() => setDeleteId(null)}
          onConfirm={() => void onDeleteWorld(deleting.campaignId)}
        />
      )}
    </>
  );
}

interface CampaignManagerProps {
  campaigns: SavedCampaignRecord[];
  activeCampaignId: string;
  onClose: () => void;
  onCreateNewWorld: () => void;
  onReturnHome: () => void;
  onSwitch: (campaignId: string) => void | Promise<void>;
  onDelete: (campaignId: string) => void | Promise<void>;
  onReset: () => void | Promise<void>;
  onDuplicate: (label?: string) => Promise<string>;
  onImport: (file: File) => Promise<{ ok: boolean; message: string }>;
}

export function CampaignManager({
  campaigns,
  activeCampaignId,
  onClose,
  onCreateNewWorld,
  onReturnHome,
  onSwitch,
  onDelete,
  onReset,
  onDuplicate,
  onImport,
}: CampaignManagerProps) {
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const active = campaigns.find((campaign) => campaign.campaignId === activeCampaignId);
  const deleting = campaigns.find((campaign) => campaign.campaignId === deleteId);

  const importFile = async (file?: File) => {
    if (!file || busy) return;
    setBusy(true);
    const result = await onImport(file);
    setMessage(result.message);
    setBusy(false);
    if (result.ok && fileRef.current) fileRef.current.value = '';
  };

  return (
    <>
      <BottomSheet title="Your Worlds" subtitle="Switch, duplicate, or return to Home" onClose={onClose} tall>
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <ActionButton
              onClick={() => {
                onClose();
                onReturnHome();
              }}
            >
              <Home size={14} />Home
            </ActionButton>
            <ActionButton
              variant="primary"
              onClick={() => {
                onClose();
                onCreateNewWorld();
              }}
            >
              <Plus size={14} />New World
            </ActionButton>
            <ActionButton disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload size={14} />Import
            </ActionButton>
            <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(event) => void importFile(event.target.files?.[0])} />
          </div>

          {message && <div className="rounded-xl border border-sky-300/15 bg-sky-300/[0.05] px-3 py-2.5 text-xs leading-5 text-sky-200">{message}</div>}

          {active && (
            <section className="rounded-2xl border border-amber-200/20 bg-amber-200/[0.05] p-3.5">
              <div className="flex items-center gap-2">
                <Badge tone="gold"><Check size={10} />Current World</Badge>
                <span className="ml-auto text-[10px] text-slate-500">{new Date(active.updatedAt).toLocaleDateString()}</span>
              </div>
              <h3 className="mt-2.5 font-serif text-2xl font-semibold text-white">{active.name}</h3>
              <div className="mt-1 flex items-center gap-3 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1"><Clock3 size={11} />Day {active.state.clock.day}</span>
                <span>Turn {active.state.turnCount}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <ActionButton
                  onClick={async () => {
                    const result = await onDuplicate(`${active.name} · Copy`);
                    setMessage(result);
                  }}
                >
                  <Copy size={13} />Duplicate
                </ActionButton>
                <ActionButton variant="ghost" onClick={() => setConfirmReset(true)}>
                  <RotateCcw size={13} />Restart
                </ActionButton>
                <ActionButton variant="ghost" className="text-rose-300/75" aria-label={`Delete ${active.name}`} onClick={() => setDeleteId(active.campaignId)}>
                  <Trash2 size={13} />Delete
                </ActionButton>
              </div>
            </section>
          )}

          {campaigns.some((c) => c.campaignId !== activeCampaignId) && (
            <div>
              <div className="mb-2.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-500">Other saved Worlds</div>
              <div className="space-y-2">
                {campaigns
                  .filter((campaign) => campaign.campaignId !== activeCampaignId)
                  .map((campaign) => (
                    <article key={campaign.campaignId} className="surface-subtle rounded-2xl p-3.5">
                      <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-black/20 text-slate-500">
                          <Globe2 size={17} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate text-sm font-bold text-slate-100">{campaign.name}</h3>
                          <p className="mt-1 text-[10px] text-slate-500">
                            Day {campaign.state.clock.day} · {campaign.state.feed.length} log entries · {new Date(campaign.updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                          </p>
                        </div>
                        <ActionButton variant="ghost" className="min-h-9 px-2 text-rose-300/65" onClick={() => setDeleteId(campaign.campaignId)} aria-label={`Delete ${campaign.name}`}>
                          <Trash2 size={14} />
                        </ActionButton>
                      </div>
                      <ActionButton
                        className="mt-3 w-full"
                        onClick={async () => {
                          setBusy(true);
                          await onSwitch(campaign.campaignId);
                          setBusy(false);
                          onClose();
                        }}
                        disabled={busy}
                      >
                        Switch to World<ChevronRight size={13} />
                      </ActionButton>
                    </article>
                  ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-white/[0.06] bg-black/15 px-3 py-2.5 text-[11px] leading-5 text-slate-500">
            <Download size={12} className="mr-1 inline" />Exports and rolling backups live under <strong className="text-slate-300">Settings → Data</strong>. API &amp; NovelAI keys are stripped by default.
          </div>
        </div>
      </BottomSheet>

      {deleting && (
        <ConfirmDialog
          title={`Delete “${deleting.name}”?`}
          description="This permanently removes this local World. Other Worlds, portraits, backgrounds, and global settings stay safe."
          confirmLabel="Delete World"
          danger
          onClose={() => setDeleteId(null)}
          onConfirm={() => void onDelete(deleting.campaignId)}
        />
      )}
      {confirmReset && (
        <ConfirmDialog
          title="Restart this World?"
          description="Resets Day, Turn, HP/MP, and story log back to your World’s starting scene while keeping your custom world rules, codex, and protagonist."
          confirmLabel="Restart World"
          danger
          onClose={() => setConfirmReset(false)}
          onConfirm={() => {
            void onReset();
            onClose();
          }}
        />
      )}
    </>
  );
}
