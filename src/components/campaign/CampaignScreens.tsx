import { FormEvent, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Download,
  FilePlus2,
  LoaderCircle,
  MapPin,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  UserRound,
  Zap,
} from 'lucide-react';
import { SavedCampaignRecord } from '../../store/db';
import { PlayMode, WorldPack } from '../../types/game';
import { cn } from '../../lib/utils';
import { ActionButton, Badge, BottomSheet, ConfirmDialog, EmptyState } from '../ui/AppUI';

export interface CampaignSetup {
  campaignName: string;
  heroName: string;
  playMode: PlayMode;
}

function BrandMark({ large = false }: { large?: boolean }) {
  return (
    <div className={cn('relative flex items-center justify-center rounded-[24px] border border-amber-200/20 bg-gradient-to-br from-amber-200/[0.13] to-indigo-400/[0.04] shadow-[0_15px_50px_rgba(200,151,72,0.1)]', large ? 'h-20 w-20' : 'h-12 w-12')}>
      <BookOpen size={large ? 34 : 23} strokeWidth={1.4} className="text-amber-200" />
      <Sparkles size={large ? 15 : 11} className="absolute right-3 top-3 text-indigo-300" />
    </div>
  );
}

export function LoadingScreen() {
  return (
    <div className="game-shell relative mx-auto flex h-dvh w-full max-w-[480px] flex-col items-center justify-center border-x border-white/[0.06] px-8 text-center">
      <BrandMark large />
      <h1 className="mt-6 font-serif text-3xl font-semibold tracking-tight text-white">TADV</h1>
      <p className="mt-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-600">Opening your world</p>
      <LoaderCircle size={20} className="mt-7 animate-spin text-amber-200/60" />
    </div>
  );
}

function SetupForm({ pack, initialName, onStart, compact = false, onCancel }: { pack: WorldPack; initialName?: string; onStart: (setup: CampaignSetup) => void | Promise<void>; compact?: boolean; onCancel?: () => void }) {
  const [campaignName, setCampaignName] = useState(initialName ?? pack.name);
  const [heroName, setHeroName] = useState('Rowan');
  const [playMode, setPlayMode] = useState<PlayMode>('narrative');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!campaignName.trim() || !heroName.trim() || busy) return;
    setBusy(true);
    try { await onStart({ campaignName: campaignName.trim(), heroName: heroName.trim(), playMode }); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className={cn('space-y-4', compact && 'rounded-2xl border border-white/[0.08] bg-black/20 p-3.5')}>
      <div className="grid grid-cols-1 gap-3">
        <label className="block"><span className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500"><BookOpen size={11} />Adventure name</span><input autoFocus={compact} value={campaignName} onChange={(event) => setCampaignName(event.target.value)} maxLength={60} className="min-h-12 w-full rounded-xl border border-white/10 bg-black/25 px-3.5 text-sm font-semibold text-white placeholder:text-slate-600 focus:border-amber-200/35 focus:outline-none" placeholder="Name your story" /></label>
        <label className="block"><span className="mb-1.5 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500"><UserRound size={11} />Hero name</span><input value={heroName} onChange={(event) => setHeroName(event.target.value)} maxLength={32} className="min-h-12 w-full rounded-xl border border-white/10 bg-black/25 px-3.5 text-sm font-semibold text-white placeholder:text-slate-600 focus:border-amber-200/35 focus:outline-none" placeholder="Your character’s name" /></label>
      </div>
      <div>
        <span className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-slate-500">How do you want to play?</span>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setPlayMode('narrative')} aria-pressed={playMode === 'narrative'} className={cn('pressable min-h-[76px] rounded-2xl border p-3 text-left', playMode === 'narrative' ? 'border-indigo-300/30 bg-indigo-300/[0.08]' : 'border-white/[0.08] bg-black/20')}><BookOpen size={16} className={playMode === 'narrative' ? 'text-indigo-200' : 'text-slate-600'} /><span className={cn('mt-2 block text-xs font-bold', playMode === 'narrative' ? 'text-indigo-100' : 'text-slate-400')}>Narrative RP</span><span className="mt-0.5 block text-[9px] leading-4 text-slate-600">Rich narration when a narrator is connected</span></button>
          <button type="button" onClick={() => setPlayMode('terse')} aria-pressed={playMode === 'terse'} className={cn('pressable min-h-[76px] rounded-2xl border p-3 text-left', playMode === 'terse' ? 'border-amber-200/30 bg-amber-200/[0.07]' : 'border-white/[0.08] bg-black/20')}><Zap size={16} className={playMode === 'terse' ? 'text-amber-200' : 'text-slate-600'} /><span className={cn('mt-2 block text-xs font-bold', playMode === 'terse' ? 'text-amber-100' : 'text-slate-400')}>Terse adventure</span><span className="mt-0.5 block text-[9px] leading-4 text-slate-600">Fast deterministic play, zero API calls</span></button>
        </div>
      </div>
      <div className="flex gap-2">
        {onCancel && <ActionButton className="flex-1" onClick={onCancel}>Cancel</ActionButton>}
        <ActionButton type="submit" variant="primary" disabled={!campaignName.trim() || !heroName.trim() || busy} className="min-h-12 flex-[2] text-sm">{busy ? <LoaderCircle size={17} className="animate-spin" /> : <Sparkles size={17} />}{busy ? 'Creating world…' : 'Begin adventure'}<ChevronRight size={16} /></ActionButton>
      </div>
    </form>
  );
}

export function WelcomeScreen({ pack, onStart }: { pack: WorldPack; onStart: (setup: CampaignSetup) => void | Promise<void> }) {
  return (
    <div className="game-shell relative mx-auto h-dvh w-full max-w-[480px] overflow-y-auto border-x border-white/[0.06]">
      <div className="pb-safe px-5 pt-8">
        <div className="fade-enter flex flex-col items-center pt-3 text-center">
          <BrandMark large />
          <div className="mt-5 text-[10px] font-extrabold uppercase tracking-[0.28em] text-amber-200/55">A living world awaits</div>
          <h1 className="mt-2 font-serif text-[42px] font-semibold leading-none tracking-[-0.04em] text-white">TADV</h1>
          <p className="mx-auto mt-3 max-w-[310px] font-serif text-[17px] leading-7 text-slate-400">Shape the story. Roll the dice.<br />Let the world remember.</p>
        </div>

        <section className="scene-vignette relative mt-7 overflow-hidden rounded-[22px] border border-white/10 p-4">
          <div className="relative z-10"><Badge tone="gold"><MapPin size={10} />{pack.nodes.length} starting locations</Badge><h2 className="mt-3 font-serif text-2xl font-semibold text-white">{pack.name}</h2><p className="mt-2 font-serif text-[14px] leading-6 text-slate-400">{pack.description}</p><div className="mt-3 flex flex-wrap gap-2"><Badge><Swords size={10} />Party combat</Badge><Badge><ShieldCheck size={10} />Offline ready</Badge></div></div>
        </section>

        <div className="mt-6"><SetupForm pack={pack} onStart={onStart} /></div>
        <p className="mt-5 text-center text-[10px] leading-5 text-slate-600">No account or API key required. Your adventures stay on this device. You can connect an OpenAI-compatible narrator later in Settings.</p>
      </div>
    </div>
  );
}

interface CampaignManagerProps {
  campaigns: SavedCampaignRecord[];
  activeCampaignId: string;
  pack: WorldPack;
  onClose: () => void;
  onStart: (setup: CampaignSetup) => void | Promise<void>;
  onSwitch: (campaignId: string) => void | Promise<void>;
  onDelete: (campaignId: string) => void | Promise<void>;
  onReset: () => void | Promise<void>;
  onDuplicate: (label?: string) => Promise<string>;
  onImport: (file: File) => Promise<{ ok: boolean; message: string }>;
}

export function CampaignManager({ campaigns, activeCampaignId, pack, onClose, onStart, onSwitch, onDelete, onReset, onDuplicate, onImport }: CampaignManagerProps) {
  const [creating, setCreating] = useState(false);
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
      <BottomSheet title="Your adventures" subtitle="Local campaigns & snapshots" onClose={onClose} tall>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <ActionButton variant="primary" onClick={() => setCreating((value) => !value)}><Plus size={15} />{creating ? 'Cancel new' : 'New adventure'}</ActionButton>
            <ActionButton disabled={busy} onClick={() => fileRef.current?.click()}><Upload size={15} />Import bundle</ActionButton>
            <input ref={fileRef} type="file" accept=".zip,application/zip" className="hidden" onChange={(event) => void importFile(event.target.files?.[0])} />
          </div>
          {message && <div className="rounded-xl border border-sky-300/15 bg-sky-300/[0.05] px-3 py-2.5 text-[11px] leading-5 text-sky-200">{message}</div>}
          {creating && <SetupForm pack={pack} initialName="New Frontier" onStart={async (setup) => { await onStart(setup); setCreating(false); onClose(); }} compact onCancel={() => setCreating(false)} />}

          {active && <section className="rounded-2xl border border-amber-200/20 bg-amber-200/[0.045] p-3.5"><div className="flex items-center gap-2"><Badge tone="gold"><Check size={10} />Current</Badge><span className="ml-auto text-[9px] text-slate-600">{new Date(active.updatedAt).toLocaleDateString()}</span></div><h3 className="mt-3 font-serif text-2xl font-semibold text-white">{active.name}</h3><div className="mt-1.5 flex items-center gap-3 text-[10px] text-slate-500"><span className="inline-flex items-center gap-1"><Clock3 size={11} />Day {active.state.clock.day}</span><span>Turn {active.state.turnCount}</span></div><div className="mt-3 flex gap-2"><ActionButton onClick={async () => { const result = await onDuplicate(`${active.name} · Copy`); setMessage(result); }}><Copy size={13} />Duplicate</ActionButton><ActionButton variant="ghost" onClick={() => setConfirmReset(true)}><RotateCcw size={13} />Restart</ActionButton><ActionButton variant="ghost" className="text-rose-300/70" aria-label={`Delete ${active.name}`} onClick={() => setDeleteId(active.campaignId)}><Trash2 size={13} />Delete</ActionButton></div></section>}

          <div className={campaigns.every((campaign) => campaign.campaignId === activeCampaignId) ? 'hidden' : undefined}><div className="mb-2.5 text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-600">Other saved adventures</div>{campaigns.length === 0 ? <EmptyState icon={<FilePlus2 size={20} />} title="No saved adventures" description="Create a new campaign or import a TADV bundle to begin." /> : <div className="space-y-2">{campaigns.filter((campaign) => campaign.campaignId !== activeCampaignId).map((campaign) => {
            const isActive = campaign.campaignId === activeCampaignId;
            return <article key={campaign.campaignId} className={cn('surface-subtle rounded-2xl p-3.5', isActive && 'border-amber-200/15')}><div className="flex items-start gap-3"><span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border', isActive ? 'border-amber-200/20 bg-amber-200/[0.07] text-amber-200' : 'border-white/[0.08] bg-black/20 text-slate-600')}><BookOpen size={17} /></span><div className="min-w-0 flex-1"><h3 className="truncate text-sm font-bold text-slate-200">{campaign.name}</h3><p className="mt-1 text-[9px] text-slate-600">Day {campaign.state.clock.day} · {campaign.state.feed.length} log entries · {new Date(campaign.updatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</p></div><ActionButton variant="ghost" className="min-h-9 px-2 text-rose-300/60" onClick={() => setDeleteId(campaign.campaignId)} aria-label={`Delete ${campaign.name}`}><Trash2 size={14} /></ActionButton></div>{!isActive && <ActionButton className="mt-3 w-full" onClick={async () => { setBusy(true); await onSwitch(campaign.campaignId); setBusy(false); onClose(); }} disabled={busy}>Continue adventure<ChevronRight size={13} /></ActionButton>}</article>;
          })}</div>}</div>
          <div className="rounded-xl border border-white/[0.06] bg-black/15 px-3 py-2.5 text-[10px] leading-5 text-slate-600"><Download size={12} className="mr-1 inline" />Exports and rolling backups are available under <strong className="text-slate-400">Settings → Data</strong>. API keys are stripped from exports by default.</div>
        </div>
      </BottomSheet>
      {deleting && <ConfirmDialog title={`Delete “${deleting.name}”?`} description="This permanently removes this local campaign. Other adventures, portraits, and global settings are not affected. Export a bundle first if you may want it later." confirmLabel="Delete adventure" danger onClose={() => setDeleteId(null)} onConfirm={() => void onDelete(deleting.campaignId)} />}
      {confirmReset && <ConfirmDialog title="Restart this adventure?" description="This replaces the current campaign with a fresh beginning under the same name. Your other campaigns and global portraits remain safe. Consider duplicating or exporting it first." confirmLabel="Restart adventure" danger onClose={() => setConfirmReset(false)} onConfirm={() => { void onReset(); onClose(); }} />}
    </>
  );
}
