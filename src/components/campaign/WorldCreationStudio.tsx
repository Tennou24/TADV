import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Coffee,
  Compass,
  ImagePlus,
  KeyRound,
  LoaderCircle,
  MessageCircleHeart,
  Minus,
  Pin,
  Plus,
  RotateCcw,
  Settings2,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  UserRound,
  UsersRound,
  WandSparkles,
} from 'lucide-react';
import {
  createEmptyWorldDraft,
  CustomWorldDraft,
  WORLD_MECHANIC_PRESETS,
} from '../../data/sandboxWorld';
import {
  buildPortraitPromptFromCharacter,
  DEFAULT_SOL_CONFIG,
  DISLIKE_PRESETS,
  FINISH_PREF_OPTIONS,
  generateNovelAiAsset,
  isNovelAiConfigured,
  KINK_TAG_PRESETS,
  PREFERRED_TEMPO_OPTIONS,
  recalculateEntityDerived,
  SENSITIVE_SPOT_PRESETS,
  SEX_HABIT_PRESETS,
  SEX_ROLE_OPTIONS,
  TURN_ON_PRESETS,
  validateAdultAge,
} from '../../engine';
import type {
  BondPace,
  ContentMode,
  FinishPref,
  LongVowelStyle,
  PairingMode,
  PreferredTempo,
  RelationshipModel,
  SexRoleTag,
  SolTemplateId,
  SolThemePref,
  SpeechLanguage,
} from '../../types/lifeSim';
import { cn } from '../../lib/utils';
import { processAndSavePortrait, useAssetUrl } from '../../store/assets';
import { ACTIVE_RULESET } from '../../store/useGameStore';
import { CodexCategory, Role } from '../../types/game';
import { NovelAiSettings } from '../../types/llm';
import { BackgroundPickerModal } from '../BackgroundPickerModal';
import { PhysicalProfileFields } from '../panels/PanelShared';
import { ActionButton, Badge, BottomSheet, IconButton } from '../ui/AppUI';

const DRAFT_STORAGE_KEY = 'maverick_world_studio_draft_v1';

export function hasSavedWorldDraft(): boolean {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<CustomWorldDraft>;
    return Boolean(
      parsed.worldName?.trim() ||
        parsed.worldBible?.trim() ||
        parsed.startingLocationDesc?.trim() ||
        parsed.protagonist?.name?.trim() ||
        (parsed.loreEntries && parsed.loreEntries.length > 0) ||
        (parsed.solVenues && parsed.solVenues.length > 0) ||
        (parsed.solJobs && parsed.solJobs.length > 0) ||
        (parsed.people && parsed.people.length > 0),
    );
  } catch {
    return false;
  }
}

export function loadSavedWorldDraft(): CustomWorldDraft {
  const base = createEmptyWorldDraft();
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<CustomWorldDraft>;
    return {
      ...base,
      ...parsed,
      solConfig: {
        ...DEFAULT_SOL_CONFIG,
        ...(parsed.solConfig ?? {}),
      },
      mechanics: {
        ...base.mechanics,
        ...(parsed.mechanics ?? {}),
        attributeLabels: {
          ...base.mechanics.attributeLabels,
          ...(parsed.mechanics?.attributeLabels ?? {}),
        },
      },
      protagonist: {
        ...base.protagonist,
        ...(parsed.protagonist ?? {}),
        baseAttributes: {
          ...base.protagonist.baseAttributes,
          ...(parsed.protagonist?.baseAttributes ?? {}),
        },
      },
    };
  } catch {
    return base;
  }
}

export function clearSavedWorldDraft(): void {
  try {
    localStorage.removeItem(DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

type WizardStep = 1 | 2 | 3;
type WorldTab = 'overview' | 'lore' | 'races_classes' | 'people' | 'mechanics';

const GENRE_SUGGESTIONS = [
  'Dark Fantasy',
  'High Fantasy',
  'Cyberpunk Noir',
  'Space Opera',
  'Xianxia / Cultivation',
  'Modern Occult',
  'Post-Apocalyptic',
  'Steampunk',
];

const ACCENT_SWATCHES = ['#e2ba74', '#38bdf8', '#34d399', '#f472b6', '#a78bfa', '#fb923c', '#f87171'];

interface WorldCreationStudioProps {
  resumeDraft?: boolean;
  llmReady: boolean;
  llmBusy: boolean;
  novelAi: NovelAiSettings;
  onCancel: () => void;
  onOpenSettings: (section?: 'general' | 'apis' | 'image_gen') => void;
  onRunWorldAi: (params: {
    mode: 'organize' | 'autocomplete';
    inputText: string;
    draft: CustomWorldDraft;
    focus?: 'all' | 'overview' | 'lore' | 'races_classes' | 'people' | 'mechanics';
  }) => Promise<{ ok: true; draft: CustomWorldDraft; summary: string[] } | { ok: false; error: string }>;
  onRunProtagonistAi: (
    draft: CustomWorldDraft,
    hint: string,
  ) => Promise<
    | {
        ok: true;
        patch: Partial<CustomWorldDraft['protagonist']>;
      }
    | { ok: false; error: string }
  >;
  onCreateWorld: (draft: CustomWorldDraft) => Promise<void>;
}

export function WorldCreationStudio({
  resumeDraft = false,
  llmReady,
  llmBusy,
  novelAi,
  onCancel,
  onOpenSettings,
  onRunWorldAi,
  onRunProtagonistAi,
  onCreateWorld,
}: WorldCreationStudioProps) {
  const [step, setStep] = useState<WizardStep>(resumeDraft ? 2 : 1);
  const [worldTab, setWorldTab] = useState<WorldTab>('overview');
  const [draft, setDraft] = useState<CustomWorldDraft>(() =>
    resumeDraft ? loadSavedWorldDraft() : createEmptyWorldDraft(),
  );
  const [previousDraftBeforeAi, setPreviousDraftBeforeAi] = useState<CustomWorldDraft | null>(null);
  const [pendingWorldAi, setPendingWorldAi] = useState<{ draft: CustomWorldDraft; summary: string[] } | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [launching, setLaunching] = useState(false);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  // AI Assistant sheet state (Stage 2)
  const [aiSheetMode, setAiSheetMode] = useState<'organize' | 'autocomplete' | null>(null);
  const [aiInputText, setAiInputText] = useState('');
  const [aiFocus, setAiFocus] = useState<'all' | 'overview' | 'lore' | 'races_classes' | 'people' | 'mechanics'>('all');
  const [aiError, setAiError] = useState<string | null>(null);

  // Protagonist AI & Portrait state (Stage 3)
  const [protagAiOpen, setProtagAiOpen] = useState(false);
  const [protagHint, setProtagHint] = useState('');
  const [protagError, setProtagError] = useState<string | null>(null);
  const [naiPortraitOpen, setNaiPortraitOpen] = useState(false);
  const [naiPortraitPrompt, setNaiPortraitPrompt] = useState('');
  const [naiPortraitBusy, setNaiPortraitBusy] = useState(false);
  const [naiPortraitError, setNaiPortraitError] = useState<string | null>(null);
  const protagFileRef = useRef<HTMLInputElement | null>(null);

  // Scene background picker modal
  const [bgModalOpen, setBgModalOpen] = useState(false);

  const protagPortraitUrl = useAssetUrl(draft.protagonist.portraitId);
  const startBgUrl = useAssetUrl(draft.startingBackgroundId);
  const naiReady = isNovelAiConfigured(novelAi);

  // Auto-save draft so switching to Settings never loses work, without clobbering an existing saved draft on fresh mount
  const draftDirtyRef = useRef(resumeDraft);
  useEffect(() => {
    if (!draftDirtyRef.current) {
      draftDirtyRef.current = true;
      return;
    }
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    } catch {
      // Ignore quota errors
    }
  }, [draft]);

  const selectedRace = useMemo(
    () => draft.races.find((r) => r.name.toLowerCase() === draft.protagonist.race.trim().toLowerCase()),
    [draft.races, draft.protagonist.race],
  );
  const selectedClass = useMemo(
    () => draft.classes.find((c) => c.name.toLowerCase() === draft.protagonist.className.trim().toLowerCase()),
    [draft.classes, draft.protagonist.className],
  );

  // Live derived stats preview for Stage 3
  const derivedPreview = useMemo(() => {
    const attrs: Record<string, number> = {};
    for (const a of ACTIVE_RULESET.attributes) {
      const baseVal = draft.protagonist.baseAttributes[a.key] ?? a.defaultValue;
      const rBonus = selectedRace?.statBonuses?.[a.key] ?? 0;
      const cBonus = selectedClass?.statBonuses?.[a.key] ?? 0;
      attrs[a.key] = Math.max(1, Math.min(30, baseVal + rBonus + cBonus));
    }
    const stub = recalculateEntityDerived(
      {
        id: 'preview',
        name: draft.protagonist.name || 'Preview',
        tier: 2,
        role: selectedClass?.role ?? draft.protagonist.role,
        blurb: '',
        monogram: 'P',
        accentColor: draft.protagonist.accentColor,
        level: 1,
        xp: 0,
        baseAttributes: attrs,
        pools: { hp: 1, mp: 0 },
        derived: {},
        equipment: {},
        skillIds: [],
        cooldowns: {},
        statuses: [],
        gambits: [],
        defaultBand: 'Close',
        downed: false,
        dead: false,
        deathSaves: { successes: 0, failures: 0 },
      },
      ACTIVE_RULESET,
      {
        id: 'sandbox_v1',
        name: '',
        description: '',
        startNodeId: 'n',
        startClock: { day: 1, hour: 9, minute: 0 },
        startCurrencies: { gold: 0 },
        startPartyIds: ['preview'],
        startInventory: [],
        nodes: [],
        entities: [],
        mobs: [],
        skills: [],
        items: [],
        lootTables: [],
        shops: {},
        craftingRecipes: [],
        bountyTemplates: [],
      },
      { fillPools: true },
    );
    return { attrs, derived: stub.derived };
  }, [draft.protagonist.baseAttributes, draft.protagonist.name, draft.protagonist.role, draft.protagonist.accentColor, selectedRace, selectedClass]);

  function applyMechanicPreset(presetId: (typeof WORLD_MECHANIC_PRESETS)[number]['id']) {
    const preset = WORLD_MECHANIC_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      genre: prev.genre.trim() || preset.genreLabel,
      mechanics: {
        ...prev.mechanics,
        presetId: preset.id,
        currencyName: preset.currencyName,
        currencyShortLabel: preset.currencyShortLabel,
        hpLabel: preset.poolLabels.hp,
        mpLabel: preset.poolLabels.mp,
        attributeLabels: structuredClone(preset.attributeLabels),
      },
    }));
  }

  async function handleRunWorldAi() {
    if (!aiSheetMode || llmBusy) return;
    setAiError(null);
    const startDraftSnapshot = structuredClone(draftRef.current);
    const startDraftJson = JSON.stringify(startDraftSnapshot);
    const res = await onRunWorldAi({
      mode: aiSheetMode,
      inputText: aiInputText,
      draft: startDraftSnapshot,
      focus: aiFocus,
    });
    if (!res.ok) {
      setAiError(res.error);
      return;
    }
    setAiSheetMode(null);
    setAiInputText('');
    if (JSON.stringify(draftRef.current) !== startDraftJson) {
      setPendingWorldAi({ draft: res.draft, summary: res.summary });
      setStatusToast('AI finished while you were editing — your edits were kept. Apply or discard the AI draft.');
      return;
    }
    setPendingWorldAi(null);
    setPreviousDraftBeforeAi(startDraftSnapshot);
    setDraft(res.draft);
    setStatusToast(
      res.summary.length > 0
        ? `AI updated: ${res.summary.slice(0, 6).join(', ')}${res.summary.length > 6 ? '…' : ''}`
        : 'AI completed — review your tabs below.',
    );
  }

  async function handleRunProtagAi() {
    if (llmBusy) return;
    setProtagError(null);
    const res = await onRunProtagonistAi(draft, protagHint);
    if (!res.ok) {
      setProtagError(res.error);
      return;
    }
    setDraft((prev) => ({
      ...prev,
      protagonist: {
        ...prev.protagonist,
        name: prev.protagonist.name.trim() || res.patch.name?.trim() || prev.protagonist.name,
        age: res.patch.age?.trim() || prev.protagonist.age,
        pronouns: res.patch.pronouns?.trim() || prev.protagonist.pronouns,
        appearance: res.patch.appearance?.trim() || prev.protagonist.appearance,
        profile: res.patch.profile
          ? { ...(prev.protagonist.profile ?? {}), ...res.patch.profile }
          : prev.protagonist.profile,
        background: res.patch.background?.trim() || prev.protagonist.background,
        voice: res.patch.voice?.trim() || prev.protagonist.voice,
        never: res.patch.never?.trim() || prev.protagonist.never,
        ...(prev.gameMode === 'slice_of_life' &&
        prev.solConfig?.contentMode === 'explicit' &&
        res.patch.explicitProfile
          ? {
              explicitProfile: {
                ...(prev.protagonist.explicitProfile ?? {}),
                ...res.patch.explicitProfile,
              },
            }
          : {}),
      },
    }));
    setProtagAiOpen(false);
    setProtagHint('');
    setStatusToast('AI fleshed out your protagonist details.');
  }

  async function handleProtagUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const saved = await processAndSavePortrait(file, { fit: 'cover' });
      setDraft((prev) => ({
        ...prev,
        protagonist: { ...prev.protagonist, portraitId: saved.assetId, portraitFit: 'cover' },
      }));
      setStatusToast('Uploaded protagonist portrait to Global Vault.');
    } catch (err) {
      setStatusToast(err instanceof Error ? err.message : 'Failed to upload portrait.');
    }
  }

  async function handleGenerateProtagPortrait() {
    if (!naiPortraitPrompt.trim() || naiPortraitBusy) return;
    setNaiPortraitBusy(true);
    setNaiPortraitError(null);
    const res = await generateNovelAiAsset({
      settings: novelAi,
      prompt: naiPortraitPrompt,
      kind: 'portrait',
      fit: 'cover',
    });
    setNaiPortraitBusy(false);
    if (!res.ok || !res.assetId) {
      setNaiPortraitError(res.error ?? 'NovelAI portrait generation failed.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      protagonist: { ...prev.protagonist, portraitId: res.assetId, portraitFit: 'cover' },
    }));
    setNaiPortraitOpen(false);
    setStatusToast('Generated protagonist portrait with NovelAI.');
  }

  async function handleLaunch() {
    if (launching) return;
    const isSol = draft.gameMode === 'slice_of_life';
    const solTemplate = draft.solConfig?.templateId ?? 'harborlight';
    if (!isSol && !draft.worldName.trim()) {
      setStep(2);
      setWorldTab('overview');
      setStatusToast('Give your World a name before launching.');
      return;
    }
    if (isSol && solTemplate === 'custom' && !draft.worldName.trim()) {
      setStep(2);
      setStatusToast('Give your custom town a name before launching.');
      return;
    }
    if (!draft.protagonist.name.trim()) {
      setStep(3);
      setStatusToast('Give your protagonist a name before launching.');
      return;
    }
    if (isSol) {
      const ageCheck = validateAdultAge(draft.protagonist.profile?.age ?? draft.protagonist.age);
      if (!ageCheck.ok) {
        setStep(3);
        setStatusToast(ageCheck.error);
        return;
      }
      if (solTemplate === 'custom') {
        for (const p of draft.people) {
          if (!p.name.trim()) continue;
          const npcCheck = validateAdultAge(p.profile?.age);
          if (!npcCheck.ok) {
            setStep(2);
            setStatusToast(`${p.name}: ${npcCheck.error}`);
            return;
          }
        }
      }
    }
    setLaunching(true);
    try {
      await onCreateWorld(
        isSol && solTemplate === 'harborlight'
          ? { ...draft, worldName: 'Harborlight Town' }
          : isSol && solTemplate === 'aoi_hill'
            ? { ...draft, worldName: 'Aoi Hill Sharehouse' }
            : draft,
      );
      clearSavedWorldDraft();
    } catch (err) {
      setStatusToast(err instanceof Error ? err.message : 'Failed to create world.');
    } finally {
      setLaunching(false);
    }
  }

  const stepItems: { id: WizardStep; label: string }[] = [
    { id: 1, label: '1. Mode' },
    { id: 2, label: '2. World' },
    { id: 3, label: '3. Protagonist' },
  ];

  const worldTabs: { id: WorldTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'lore', label: 'Lore', count: draft.loreEntries.length },
    { id: 'races_classes', label: 'Races & Classes', count: draft.races.length + draft.classes.length },
    { id: 'people', label: 'People', count: draft.people.length },
    { id: 'mechanics', label: 'Mechanics' },
  ];

  return (
    <div className="game-shell relative mx-auto flex h-dvh w-full max-w-[480px] flex-col overflow-hidden border-x border-white/[0.06] text-slate-100">
      {/* Top Studio Header */}
      <header className="pt-safe shrink-0 border-b border-white/[0.07] bg-[#0d1118]/92 px-4 pb-3 backdrop-blur-xl">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="pressable inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 text-xs font-semibold text-slate-300"
          >
            <ArrowLeft size={14} />Worlds
          </button>
          <div className="text-center">
            <div className="font-serif text-base font-semibold text-white">World Studio</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-200/60">
              {step === 1 ? 'Choose Game Mode' : step === 2 ? 'Craft Your World' : 'Create Protagonist'}
            </div>
          </div>
          <IconButton label="Open AI & Image Settings" onClick={() => onOpenSettings('apis')}>
            <Settings2 size={16} />
          </IconButton>
        </div>

        {/* 3-Step Progress Switcher */}
        <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-xl border border-white/[0.07] bg-black/25 p-1">
          {stepItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStep(item.id)}
              className={cn(
                'pressable flex h-8 items-center justify-center rounded-lg text-[11px] font-bold transition',
                step === item.id
                  ? 'border border-amber-200/30 bg-amber-200/[0.12] text-amber-100'
                  : 'text-slate-400 hover:text-slate-200',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Optional Toast Banner */}
      {statusToast && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-200/15 bg-amber-200/[0.07] px-4 py-2 text-[11px] text-amber-100">
          <span className="truncate">{statusToast}</span>
          <div className="flex shrink-0 items-center gap-2">
            {pendingWorldAi && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPreviousDraftBeforeAi(structuredClone(draftRef.current));
                    setDraft(pendingWorldAi.draft);
                    const sum = pendingWorldAi.summary;
                    setPendingWorldAi(null);
                    setStatusToast(
                      sum.length > 0
                        ? `Applied AI update: ${sum.slice(0, 6).join(', ')}${sum.length > 6 ? '…' : ''}`
                        : 'Applied AI draft.',
                    );
                  }}
                  className="font-bold text-emerald-300 underline"
                >
                  Apply AI
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingWorldAi(null);
                    setStatusToast('Kept your edits.');
                  }}
                  className="font-semibold text-slate-300 underline"
                >
                  Discard
                </button>
              </>
            )}
            {!pendingWorldAi && previousDraftBeforeAi && (
              <button
                type="button"
                onClick={() => {
                  setDraft(previousDraftBeforeAi);
                  setPreviousDraftBeforeAi(null);
                  setStatusToast('Reverted last AI fill.');
                }}
                className="font-bold text-amber-200 underline"
              >
                Undo AI
              </button>
            )}
            <button type="button" onClick={() => setStatusToast(null)} className="text-slate-400">
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Step Content */}
      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        {/* ======================== STAGE 1: GAME MODE ======================== */}
        {step === 1 && (
          <div className="fade-enter space-y-4 pb-6">
            <div>
              <h1 className="font-serif text-2xl font-semibold text-white">What kind of world are you building?</h1>
              <p className="mt-1.5 text-xs leading-5 text-slate-400">
                Your game mode determines which deterministic systems are active in your world.
              </p>
            </div>

            <div className="space-y-3">
              {/* Tabletop RPG / DnD */}
              <button
                type="button"
                onClick={() => setDraft((prev) => ({ ...prev, gameMode: 'rpg' }))}
                aria-pressed={draft.gameMode === 'rpg'}
                className={cn(
                  'pressable w-full rounded-2xl border p-4 text-left transition',
                  draft.gameMode === 'rpg'
                    ? 'border-amber-200/40 bg-gradient-to-br from-amber-200/[0.11] to-indigo-400/[0.05] shadow-[0_12px_34px_rgba(216,174,103,0.1)]'
                    : 'border-white/10 bg-black/20',
                )}
              >
                <div className="flex items-start gap-3.5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-200/25 bg-amber-200/[0.12] text-amber-200">
                    <Swords size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-serif text-xl font-semibold text-white">Tabletop RPG (DnD)</span>
                      <Badge tone="gold"><Check size={9} />Ready</Badge>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-slate-300/85">
                      Genre-agnostic RPG sandbox with customizable stats, dice rolls, party combat, Living Codex, world map, and dynamic story arcs.
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Badge>Custom Stats &amp; Dice</Badge>
                      <Badge>Races &amp; Classes</Badge>
                      <Badge>Party &amp; Combat</Badge>
                    </div>
                  </div>
                </div>
              </button>

              {/* Slice-of-Life */}
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    gameMode: 'slice_of_life',
                    solConfig: { ...DEFAULT_SOL_CONFIG, ...(prev.solConfig ?? {}) },
                    protagonist: {
                      ...prev.protagonist,
                      age: prev.protagonist.age || '23',
                      pronouns: prev.protagonist.pronouns || 'they/them',
                    },
                  }))
                }
                aria-pressed={draft.gameMode === 'slice_of_life'}
                className={cn(
                  'pressable w-full rounded-2xl border p-4 text-left transition',
                  draft.gameMode === 'slice_of_life'
                    ? 'border-rose-300/45 bg-gradient-to-br from-rose-300/[0.14] to-amber-200/[0.06] shadow-[0_12px_34px_rgba(208,112,90,0.12)]'
                    : 'border-white/10 bg-black/20',
                )}
              >
                <div className="flex items-start gap-3.5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-rose-300/25 bg-rose-300/[0.12] text-rose-200">
                    <Coffee size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-serif text-xl font-semibold text-white">Slice-of-Life</span>
                      <Badge tone="gold"><Check size={9} />Ready</Badge>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-slate-300/85">
                      Cozy Planner life-sim &amp; adult (18+) romance foundation: 4-slot days, weather, free town travel, and inclusive pronouns.
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Badge>Harborlight Town</Badge>
                      <Badge>4-Slot Clock</Badge>
                      <Badge>18+ Adults Only</Badge>
                    </div>
                  </div>
                </div>
              </button>

              {/* 1-on-1 Chat (Upcoming) */}
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4 opacity-65">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-300/15 bg-sky-300/[0.06] text-sky-200/75">
                    <MessageCircleHeart size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-serif text-xl font-semibold text-slate-200">1-on-1 Chat</span>
                      <Badge>Coming Soon</Badge>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-slate-400">
                      Focused one-on-one character roleplay with anti-bleed Voice Lock, memory notes, and zero RPG HUD clutter.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================== STAGE 2: WORLD BUILDER ======================== */}
        {step === 2 && draft.gameMode === 'slice_of_life' && (() => {
          const sol = { ...DEFAULT_SOL_CONFIG, ...(draft.solConfig ?? {}) };
          const updateSol = (patch: Partial<typeof sol>) =>
            setDraft((prev) => ({
              ...prev,
              solConfig: { ...DEFAULT_SOL_CONFIG, ...(prev.solConfig ?? {}), ...patch },
            }));
          return (
            <div className="fade-enter space-y-4 pb-6">
              <div>
                <h1 className="font-serif text-2xl font-semibold text-white">Choose Your Town &amp; Rules</h1>
                <p className="mt-1 text-xs leading-5 text-slate-400">
                  All playable and romanceable characters are strictly adults (18+).
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ['harborlight', 'Harborlight Town', '7 coastal venues & 4 residents.'],
                    ['aoi_hill', 'Aoi Hill Sharehouse', '6 campus venues & 4 roommates.'],
                    ['custom', 'Custom SoL Town', 'Blank town + AI autocomplete.'],
                  ] as [SolTemplateId, string, string][]
                ).map(([id, label, desc]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => updateSol({ templateId: id })}
                    className={cn(
                      'pressable rounded-2xl border p-3 text-left',
                      sol.templateId === id
                        ? 'border-rose-300/45 bg-rose-300/[0.12] text-white'
                        : 'border-white/10 bg-black/25 text-slate-300',
                    )}
                  >
                    <div className="text-[11px] font-bold leading-tight">{label}</div>
                    <p className="mt-1 text-[9.5px] leading-3.5 text-slate-400">{desc}</p>
                  </button>
                ))}
              </div>

              {sol.templateId === 'custom' && (
                <>
                  {/* AI World Assistant for Custom SoL Town */}
                  <section className="rounded-2xl border border-indigo-300/20 bg-gradient-to-r from-indigo-500/[0.12] via-violet-500/[0.08] to-rose-400/[0.08] p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <WandSparkles size={15} className="text-indigo-200" />
                        <span className="text-xs font-bold text-indigo-100">AI Town Assistant (18+)</span>
                      </div>
                      {!llmReady && (
                        <button
                          type="button"
                          onClick={() => onOpenSettings('apis')}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-[10px] font-bold text-amber-200"
                        >
                          <KeyRound size={11} />Connect AI
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-4 text-slate-300/80">
                      {sol.contentMode === 'explicit'
                        ? 'Generate venues, adult residents (18+), gift tags, jobs, and optional sex-personality fact sheets.'
                        : 'Generate walkable venues, adult residents (18+), inclusive pronouns, gift tags, and starter jobs.'}
                    </p>
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <ActionButton
                        variant="primary"
                        onClick={() => {
                          setAiError(null);
                          setAiSheetMode('organize');
                        }}
                        className="min-h-10 text-xs"
                      >
                        <BookOpen size={14} />Organize Notes
                      </ActionButton>
                      <ActionButton
                        onClick={() => {
                          setAiError(null);
                          setAiFocus('all');
                          setAiSheetMode('autocomplete');
                        }}
                        className="min-h-10 border-indigo-300/25 bg-indigo-400/10 text-xs text-indigo-100"
                      >
                        <Sparkles size={14} />Autocomplete Idea
                      </ActionButton>
                    </div>
                  </section>

                  <section className="surface space-y-3 rounded-2xl p-4">
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Town / World Name *</span>
                      <input
                        value={draft.worldName}
                        onChange={(e) => setDraft((prev) => ({ ...prev, worldName: e.target.value }))}
                        placeholder="e.g. Maple Street, Port Willow"
                        className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Starting Home Name</span>
                      <input
                        value={draft.startingLocationName}
                        onChange={(e) => setDraft((prev) => ({ ...prev, startingLocationName: e.target.value }))}
                        placeholder="Sunlit Studio"
                        className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Setting Description</span>
                      <textarea
                        rows={3}
                        value={draft.startingLocationDesc}
                        onChange={(e) => setDraft((prev) => ({ ...prev, startingLocationDesc: e.target.value }))}
                        placeholder="Describe your neighborhood and opening scene…"
                        className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-xs text-white"
                      />
                    </label>
                  </section>

                  {(draft.solVenues?.length ?? 0) > 0 && (
                    <section className="surface space-y-2 rounded-2xl p-3.5">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <span>Generated Venues ({draft.solVenues!.length})</span>
                      </div>
                      {draft.solVenues!.map((v, idx) => (
                        <div key={`${v.id}_${idx}`} className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[11px]">
                          <div className="min-w-0">
                            <div className="font-bold text-white">{v.name}</div>
                            {v.description && <div className="truncate text-[10px] text-slate-400">{v.description}</div>}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                solVenues: (prev.solVenues ?? []).filter((_, i) => i !== idx),
                              }))
                            }
                            className="text-rose-300/80"
                            aria-label={`Remove ${v.name}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </section>
                  )}

                  {draft.people.length > 0 && (
                    <section className="surface space-y-2 rounded-2xl p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Adult Residents ({draft.people.length})
                      </div>
                      {draft.people.map((p, idx) => (
                        <div key={p.id} className="flex items-start justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[11px]">
                          <div className="min-w-0">
                            <div className="font-bold text-white">
                              {p.name}{' '}
                              <span className="text-[10px] font-semibold text-rose-200">
                                Age {p.profile?.age ?? '?'} · {p.lifeMeta?.pronouns ?? p.profile?.gender ?? 'they/them'}
                              </span>
                            </div>
                            <div className="truncate text-[10px] text-slate-400">
                              {p.lifeMeta?.occupation ? `${p.lifeMeta.occupation} — ` : ''}{p.blurb}
                            </div>
                            {sol.contentMode === 'explicit' && p.lifeMeta?.explicitProfile?.sexRole && (
                              <div className="mt-0.5 text-[9.5px] font-semibold text-amber-200/80">
                                Role: {p.lifeMeta.explicitProfile.sexRole} · Tempo: {p.lifeMeta.explicitProfile.preferredTempo ?? 'any'}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                people: prev.people.filter((_, i) => i !== idx),
                              }))
                            }
                            className="text-rose-300/80"
                            aria-label={`Remove ${p.name}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </section>
                  )}
                  {(draft.solJobs?.length ?? 0) > 0 && (
                    <section className="surface space-y-2 rounded-2xl p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        Drafted Jobs ({draft.solJobs!.length})
                      </div>
                      {draft.solJobs!.map((j, idx) => (
                        <div key={`${j.id}_${idx}`} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[11px]">
                          <div className="min-w-0">
                            <span className="font-bold text-white">{j.title}</span>{' '}
                            <span className="text-[10px] text-slate-400">
                              ({j.statKey} · {j.basePay}¢)
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                solJobs: (prev.solJobs ?? []).filter((_, i) => i !== idx),
                              }))
                            }
                            className="text-rose-300/80"
                            aria-label={`Remove ${j.title}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </section>
                  )}
                </>
              )}

              <section className="surface space-y-3 rounded-2xl p-4">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Season Length</span>
                    <select
                      value={sol.seasonLength}
                      onChange={(e) => updateSol({ seasonLength: Number(e.target.value) === 28 ? 28 : 14 })}
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                    >
                      <option value={14}>14 days / season</option>
                      <option value={28}>28 days / season</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Paper Theme</span>
                    <select
                      value={sol.themePref ?? 'auto'}
                      onChange={(e) => updateSol({ themePref: e.target.value as SolThemePref })}
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                    >
                      <option value="auto">Auto (Lamp at Night)</option>
                      <option value="cream">Always Cream Paper</option>
                      <option value="lamp">Always Lamp-lit Desk</option>
                    </select>
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <input
                      type="checkbox"
                      checked={sol.rentEnabled}
                      onChange={(e) => updateSol({ rentEnabled: e.target.checked })}
                    />
                    Weekly Sunday rent
                  </label>
                  {sol.rentEnabled && (
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={sol.weeklyRent}
                      onChange={(e) => updateSol({ weeklyRent: Math.max(0, Number(e.target.value) || 0) })}
                      className="h-8 w-20 rounded-lg border border-white/10 bg-black/30 px-2 text-right font-mono text-xs text-white"
                    />
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Pairings</span>
                    <select
                      value={sol.pairingMode}
                      onChange={(e) => updateSol({ pairingMode: e.target.value as PairingMode })}
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                    >
                      <option value="everyone_open">Everyone Open</option>
                      <option value="custom_orientations">Custom Orientations</option>
                      <option value="platonic_only">Platonic Only</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Relationship Model</span>
                    <select
                      value={sol.relationshipModel}
                      onChange={(e) => updateSol({ relationshipModel: e.target.value as RelationshipModel })}
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                    >
                      <option value="monogamous">Monogamous</option>
                      <option value="polyamorous">Polyamorous</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Bond Pace</span>
                    <select
                      value={sol.bondPace}
                      onChange={(e) => updateSol({ bondPace: e.target.value as BondPace })}
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                    >
                      <option value="story">Story (×1.5)</option>
                      <option value="balanced">Balanced (×1.0)</option>
                      <option value="slow_burn">Slow Burn (×0.6)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Content Mode</span>
                    <select
                      value={sol.contentMode}
                      onChange={(e) => updateSol({ contentMode: e.target.value as ContentMode })}
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                    >
                      <option value="standard">Standard</option>
                      <option value="explicit">Explicit (18+)</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Speech Format</span>
                    <select
                      value={sol.speechLanguage}
                      onChange={(e) => updateSol({ speechLanguage: e.target.value as SpeechLanguage })}
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                    >
                      <option value="english">English</option>
                      <option value="romaji_en">Hepburn + English (Stage 6)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Long Vowels</span>
                    <select
                      value={sol.longVowelStyle}
                      onChange={(e) => updateSol({ longVowelStyle: e.target.value as LongVowelStyle })}
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                    >
                      <option value="macron">Macron (ō / ū)</option>
                      <option value="ou">ou / uu</option>
                      <option value="oh">oh / oo</option>
                    </select>
                  </label>
                </div>
              </section>
            </div>
          );
        })()}

        {step === 2 && draft.gameMode !== 'slice_of_life' && (
          <div className="fade-enter space-y-4 pb-6">
            {/* Persistent AI Assist Bar */}
            <section className="rounded-2xl border border-indigo-300/20 bg-gradient-to-r from-indigo-500/[0.12] via-violet-500/[0.08] to-amber-400/[0.06] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <WandSparkles size={15} className="text-indigo-200" />
                  <span className="text-xs font-bold text-indigo-100">AI World Assistant</span>
                </div>
                {!llmReady && (
                  <button
                    type="button"
                    onClick={() => onOpenSettings('apis')}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-300/30 bg-amber-300/10 px-2 py-1 text-[10px] font-bold text-amber-200"
                  >
                    <KeyRound size={11} />Connect AI
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] leading-4 text-slate-300/80">
                Paste a messy lore dump to organize automatically, or drop a quick idea and let AI fill in the blanks.
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2">
                <ActionButton
                  variant="primary"
                  onClick={() => {
                    setAiError(null);
                    setAiSheetMode('organize');
                  }}
                  className="min-h-10 text-xs"
                >
                  <BookOpen size={14} />Organize Lore Dump
                </ActionButton>
                <ActionButton
                  onClick={() => {
                    setAiError(null);
                    setAiFocus('all');
                    setAiSheetMode('autocomplete');
                  }}
                  className="min-h-10 border-indigo-300/25 bg-indigo-400/10 text-xs text-indigo-100"
                >
                  <Sparkles size={14} />Autocomplete Idea
                </ActionButton>
              </div>
            </section>

            {/* Sub-Tab Strip */}
            <div className="flex flex-wrap gap-1.5">
              {worldTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWorldTab(tab.id)}
                  className={cn(
                    'pressable inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition',
                    worldTab === tab.id
                      ? 'border-amber-200/35 bg-amber-200/[0.12] text-amber-100'
                      : 'border-white/[0.08] bg-black/20 text-slate-400',
                  )}
                >
                  {tab.label}
                  {tab.count !== undefined && tab.count > 0 && (
                    <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-200">
                      {tab.count}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* TAB 1: OVERVIEW */}
            {worldTab === 'overview' && (
              <div className="space-y-4">
                <div className="surface rounded-2xl p-4 space-y-3.5">
                  <label className="block">
                    <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">World Name *</span>
                    <input
                      value={draft.worldName}
                      onChange={(e) => setDraft((prev) => ({ ...prev, worldName: e.target.value }))}
                      placeholder="e.g. Neo-Manila 2099, The Ashfall Reach, Ivory Spire Academy"
                      className="min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3.5 text-sm font-semibold text-white placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">Genre</span>
                      <input
                        value={draft.genre}
                        onChange={(e) => setDraft((prev) => ({ ...prev, genre: e.target.value }))}
                        placeholder="Cyberpunk, Dark Fantasy…"
                        className="min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs font-semibold text-white placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">Tone / Vibe</span>
                      <input
                        value={draft.tone}
                        onChange={(e) => setDraft((prev) => ({ ...prev, tone: e.target.value }))}
                        placeholder="Gritty, atmospheric, witty"
                        className="min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs font-semibold text-white placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {GENRE_SUGGESTIONS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, genre: g }))}
                        className={cn(
                          'rounded-lg border px-2 py-1 text-[10px] font-semibold transition',
                          draft.genre === g
                            ? 'border-amber-200/35 bg-amber-200/15 text-amber-100'
                            : 'border-white/[0.08] bg-black/20 text-slate-400 hover:text-slate-200',
                        )}
                      >
                        {g}
                      </button>
                    ))}
                  </div>

                  <label className="block">
                    <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-400">World Bible / Core Premise</span>
                    <textarea
                      rows={4}
                      value={draft.worldBible}
                      onChange={(e) => setDraft((prev) => ({ ...prev, worldBible: e.target.value }))}
                      placeholder="Describe the setting, major conflicts, technology or magic level, and core truths the AI Narrator should always honor…"
                      className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-5 text-slate-100 placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                    />
                  </label>
                </div>

                {/* Starting Scene */}
                <div className="surface rounded-2xl p-4 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-100">
                      <Compass size={15} className="text-amber-200" />Starting Scene
                    </span>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
                      <input
                        type="checkbox"
                        checked={draft.startingSafeZone}
                        onChange={(e) => setDraft((prev) => ({ ...prev, startingSafeZone: e.target.checked }))}
                        className="h-4 w-4 accent-amber-400"
                      />
                      Safe haven
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Location Name</span>
                      <input
                        value={draft.startingLocationName}
                        onChange={(e) => setDraft((prev) => ({ ...prev, startingLocationName: e.target.value }))}
                        placeholder="e.g. Rain-Slicked Docks"
                        className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs font-semibold text-white placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Region / District</span>
                      <input
                        value={draft.startingRegion}
                        onChange={(e) => setDraft((prev) => ({ ...prev, startingRegion: e.target.value }))}
                        placeholder="e.g. Lower Sector 4"
                        className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs font-semibold text-white placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Scene Atmosphere</span>
                    <textarea
                      rows={3}
                      value={draft.startingLocationDesc}
                      onChange={(e) => setDraft((prev) => ({ ...prev, startingLocationDesc: e.target.value }))}
                      placeholder="What does the protagonist see, hear, and feel right as the story starts?"
                      className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-5 text-slate-100 placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                    />
                  </label>

                  {/* Scene Background Preview / Picker */}
                  <div className="rounded-xl border border-white/[0.08] bg-black/25 p-2.5">
                    <div className="flex items-center gap-3">
                      <div className="h-14 w-20 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-slate-900">
                        {startBgUrl ? (
                          <img src={startBgUrl} alt="Starting backdrop" className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-slate-600">
                            <ImagePlus size={18} />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-200">Scene Backdrop (Optional)</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">Upload from gallery or generate with NovelAI.</div>
                      </div>
                      <ActionButton onClick={() => setBgModalOpen(true)} className="min-h-9 shrink-0 px-3 text-[11px]">
                        {startBgUrl ? 'Change' : 'Set Art'}
                      </ActionButton>
                    </div>
                  </div>

                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Opening Narration (Optional)</span>
                    <textarea
                      rows={2}
                      value={draft.openingNarration}
                      onChange={(e) => setDraft((prev) => ({ ...prev, openingNarration: e.target.value }))}
                      placeholder="Optional first story entry (leave blank for a clean scene arrival)."
                      className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-5 text-slate-100 placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* TAB 2: LORE & CODEX */}
            {worldTab === 'lore' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-white">World Lore &amp; Living Codex</h2>
                    <p className="text-[11px] text-slate-400">Pinned facts stay in static AI context; others trigger by keywords.</p>
                  </div>
                  <ActionButton
                    variant="primary"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        loreEntries: [
                          ...prev.loreEntries,
                          { id: `lore_${Date.now()}`, title: '', category: 'lore', summary: '', keywords: '', pinned: false },
                        ],
                      }))
                    }
                    className="min-h-9 shrink-0 px-3 text-xs"
                  >
                    <Plus size={14} />Add Lore
                  </ActionButton>
                </div>

                {draft.loreEntries.length === 0 ? (
                  <div className="surface-subtle rounded-2xl p-6 text-center">
                    <p className="text-xs text-slate-400">No lore entries yet. Add facts manually or use AI World Assistant above.</p>
                  </div>
                ) : (
                  draft.loreEntries.map((entry, idx) => (
                    <div key={entry.id} className="surface rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          value={entry.title}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              loreEntries: prev.loreEntries.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item)),
                            }))
                          }
                          placeholder="Fact, Faction, or History Title"
                          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs font-bold text-white"
                        />
                        <select
                          value={entry.category}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              loreEntries: prev.loreEntries.map((item, i) =>
                                i === idx ? { ...item, category: e.target.value as CodexCategory } : item,
                              ),
                            }))
                          }
                          className="rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-[11px] text-slate-200"
                        >
                          <option value="lore">Lore</option>
                          <option value="faction">Faction</option>
                          <option value="location">Location</option>
                          <option value="rumor">Rumor</option>
                          <option value="item">Item</option>
                          <option value="event">Event</option>
                        </select>
                        <IconButton
                          label="Remove lore"
                          size="sm"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              loreEntries: prev.loreEntries.filter((_, i) => i !== idx),
                            }))
                          }
                          className="border-transparent bg-transparent text-rose-300/70"
                        >
                          <Trash2 size={14} />
                        </IconButton>
                      </div>
                      <textarea
                        rows={2}
                        value={entry.summary}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            loreEntries: prev.loreEntries.map((item, i) => (i === idx ? { ...item, summary: e.target.value } : item)),
                          }))
                        }
                        placeholder="Concise canon fact…"
                        className="w-full rounded-lg border border-white/10 bg-black/30 p-2.5 text-xs text-slate-200"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          value={entry.keywords}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              loreEntries: prev.loreEntries.map((item, i) => (i === idx ? { ...item, keywords: e.target.value } : item)),
                            }))
                          }
                          placeholder="Trigger keywords (comma separated)"
                          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] text-slate-300"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              loreEntries: prev.loreEntries.map((item, i) => (i === idx ? { ...item, pinned: !item.pinned } : item)),
                            }))
                          }
                          className={cn(
                            'inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold',
                            entry.pinned
                              ? 'border-amber-300/40 bg-amber-300/15 text-amber-200'
                              : 'border-white/10 bg-black/20 text-slate-400',
                          )}
                        >
                          <Pin size={11} />{entry.pinned ? 'Pinned' : 'Pin'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 3: RACES & CLASSES */}
            {worldTab === 'races_classes' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-amber-200/15 bg-amber-200/[0.05] px-3.5 py-2.5 text-[11px] leading-5 text-amber-100/85">
                  Races/Origins and Classes/Archetypes you define here automatically appear as selectable build options in <strong>Step 3: Protagonist Creation</strong>.
                </div>

                {/* Races / Origins */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-white">Races / Origins</h2>
                    <ActionButton
                      variant="primary"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          races: [...prev.races, { id: `race_${Date.now()}`, name: '', description: '', statBonuses: {} }],
                        }))
                      }
                      className="min-h-8 px-3 text-xs"
                    >
                      <Plus size={13} />Add Race
                    </ActionButton>
                  </div>
                  {draft.races.length === 0 ? (
                    <div className="surface-subtle rounded-xl p-4 text-center text-xs text-slate-500">
                      Optional — add playable lineages, species, or cultural origins.
                    </div>
                  ) : (
                    draft.races.map((race, idx) => (
                      <div key={race.id} className="surface rounded-2xl p-3 space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            value={race.name}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                races: prev.races.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)),
                              }))
                            }
                            placeholder="e.g. Human, Synth-Born, High Elf, Voidfarer"
                            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-bold text-white"
                          />
                          <IconButton
                            label="Remove race"
                            size="sm"
                            onClick={() => setDraft((prev) => ({ ...prev, races: prev.races.filter((_, i) => i !== idx) }))}
                            className="border-transparent bg-transparent text-rose-300/70"
                          >
                            <Trash2 size={14} />
                          </IconButton>
                        </div>
                        <input
                          value={race.description}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              races: prev.races.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)),
                            }))
                          }
                          placeholder="Short traits or lore blurb"
                          className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs text-slate-300"
                        />
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500">Bonuses:</span>
                          {ACTIVE_RULESET.attributes.map((attr) => {
                            const val = race.statBonuses?.[attr.key] ?? 0;
                            const label = draft.mechanics.attributeLabels[attr.key]?.shortLabel ?? attr.shortLabel;
                            return (
                              <button
                                key={attr.key}
                                type="button"
                                onClick={() => {
                                  const nextVal = val >= 2 ? 0 : val + 1;
                                  setDraft((prev) => ({
                                    ...prev,
                                    races: prev.races.map((r, i) =>
                                      i === idx
                                        ? { ...r, statBonuses: { ...(r.statBonuses ?? {}), [attr.key]: nextVal } }
                                        : r,
                                    ),
                                  }));
                                }}
                                className={cn(
                                  'rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold',
                                  val > 0
                                    ? 'border-emerald-400/40 bg-emerald-400/15 text-emerald-200'
                                    : 'border-white/[0.08] bg-black/20 text-slate-500',
                                )}
                              >
                                {label}{val > 0 ? `+${val}` : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Classes / Archetypes */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-white">Classes / Archetypes</h2>
                    <ActionButton
                      variant="primary"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          classes: [
                            ...prev.classes,
                            { id: `cls_${Date.now()}`, name: '', role: 'DPS', description: '', statBonuses: {} },
                          ],
                        }))
                      }
                      className="min-h-8 px-3 text-xs"
                    >
                      <Plus size={13} />Add Class
                    </ActionButton>
                  </div>
                  {draft.classes.length === 0 ? (
                    <div className="surface-subtle rounded-xl p-4 text-center text-xs text-slate-500">
                      Optional — define classes, vocations, or combat archetypes.
                    </div>
                  ) : (
                    draft.classes.map((cls, idx) => (
                      <div key={cls.id} className="surface rounded-2xl p-3 space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            value={cls.name}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                classes: prev.classes.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c)),
                              }))
                            }
                            placeholder="e.g. Netrunner, Paladin, Sword Cultivator"
                            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs font-bold text-white"
                          />
                          <select
                            value={cls.role}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                classes: prev.classes.map((c, i) => (i === idx ? { ...c, role: e.target.value as Role } : c)),
                              }))
                            }
                            className="rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-[11px] text-slate-200"
                          >
                            <option value="DPS">DPS</option>
                            <option value="Tank">Tank</option>
                            <option value="Healer">Healer</option>
                            <option value="Support">Support</option>
                          </select>
                          <IconButton
                            label="Remove class"
                            size="sm"
                            onClick={() => setDraft((prev) => ({ ...prev, classes: prev.classes.filter((_, i) => i !== idx) }))}
                            className="border-transparent bg-transparent text-rose-300/70"
                          >
                            <Trash2 size={14} />
                          </IconButton>
                        </div>
                        <input
                          value={cls.description}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              classes: prev.classes.map((c, i) => (i === idx ? { ...c, description: e.target.value } : c)),
                            }))
                          }
                          placeholder="Signature style, abilities, or specialty"
                          className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs text-slate-300"
                        />
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500">Bonuses:</span>
                          {ACTIVE_RULESET.attributes.map((attr) => {
                            const val = cls.statBonuses?.[attr.key] ?? 0;
                            const label = draft.mechanics.attributeLabels[attr.key]?.shortLabel ?? attr.shortLabel;
                            return (
                              <button
                                key={attr.key}
                                type="button"
                                onClick={() => {
                                  const nextVal = val >= 2 ? 0 : val + 1;
                                  setDraft((prev) => ({
                                    ...prev,
                                    classes: prev.classes.map((c, i) =>
                                      i === idx
                                        ? { ...c, statBonuses: { ...(c.statBonuses ?? {}), [attr.key]: nextVal } }
                                        : c,
                                    ),
                                  }));
                                }}
                                className={cn(
                                  'rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold',
                                  val > 0
                                    ? 'border-sky-400/40 bg-sky-400/15 text-sky-200'
                                    : 'border-white/[0.08] bg-black/20 text-slate-500',
                                )}
                              >
                                {label}{val > 0 ? `+${val}` : ''}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: PEOPLE (OPTIONAL STARTING CAST) */}
            {worldTab === 'people' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-white">Starting Cast (Optional)</h2>
                    <p className="text-[11px] text-slate-400">Leave empty to start solo, or add companions &amp; scene NPCs.</p>
                  </div>
                  <ActionButton
                    variant="primary"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        people: [
                          ...prev.people,
                          { id: `ppl_${Date.now()}`, name: '', kind: 'companion', role: 'Support', blurb: '', voice: '', never: '', samples: '' },
                        ],
                      }))
                    }
                    className="min-h-9 shrink-0 px-3 text-xs"
                  >
                    <Plus size={14} />Add Person
                  </ActionButton>
                </div>

                {draft.people.length === 0 ? (
                  <div className="surface-subtle rounded-2xl p-6 text-center space-y-1.5">
                    <UsersRound size={20} className="mx-auto text-slate-500" />
                    <p className="text-xs font-semibold text-slate-300">Solo start selected</p>
                    <p className="text-[11px] text-slate-500">You can recruit or create companions anytime during play too.</p>
                  </div>
                ) : (
                  draft.people.map((person, idx) => (
                    <div key={person.id} className="surface rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          value={person.name}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              people: prev.people.map((p, i) => (i === idx ? { ...p, name: e.target.value } : p)),
                            }))
                          }
                          placeholder="Character name"
                          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs font-bold text-white"
                        />
                        <IconButton
                          label="Remove person"
                          size="sm"
                          onClick={() => setDraft((prev) => ({ ...prev, people: prev.people.filter((_, i) => i !== idx) }))}
                          className="border-transparent bg-transparent text-rose-300/70"
                        >
                          <Trash2 size={14} />
                        </IconButton>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={person.kind}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              people: prev.people.map((p, i) =>
                                i === idx ? { ...p, kind: e.target.value as 'companion' | 'npc' } : p,
                              ),
                            }))
                          }
                          className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-[11px] text-slate-200"
                        >
                          <option value="companion">Starting Companion (Party)</option>
                          <option value="npc">Scene NPC (Local)</option>
                        </select>
                        <select
                          value={person.role}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              people: prev.people.map((p, i) => (i === idx ? { ...p, role: e.target.value as Role } : p)),
                            }))
                          }
                          className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-2 text-[11px] text-slate-200"
                        >
                          <option value="Tank">Tank</option>
                          <option value="Healer">Healer</option>
                          <option value="DPS">DPS</option>
                          <option value="Support">Support</option>
                          <option value="NPC">NPC</option>
                          <option value="Merchant">Merchant</option>
                        </select>
                      </div>
                      <input
                        value={person.blurb}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            people: prev.people.map((p, i) => (i === idx ? { ...p, blurb: e.target.value } : p)),
                          }))
                        }
                        placeholder="One-line summary / personality"
                        className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs text-slate-200"
                      />
                      {person.kind === 'companion' && (
                        <div className="grid grid-cols-1 gap-2 pt-1">
                          <input
                            value={person.voice}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                people: prev.people.map((p, i) => (i === idx ? { ...p, voice: e.target.value } : p)),
                              }))
                            }
                            placeholder="Voice cadence (anti-bleed)"
                            className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] text-slate-300"
                          />
                          <input
                            value={person.never}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                people: prev.people.map((p, i) => (i === idx ? { ...p, never: e.target.value } : p)),
                              }))
                            }
                            placeholder="Never (anti-pattern guardrail)"
                            className="w-full rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] text-slate-300"
                          />
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 5: MECHANICS */}
            {worldTab === 'mechanics' && (
              <div className="space-y-4">
                <div className="surface rounded-2xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-100">
                    <SlidersHorizontal size={14} className="text-amber-200" />Genre Ruleset Preset
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {WORLD_MECHANIC_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyMechanicPreset(preset.id)}
                        className={cn(
                          'pressable rounded-xl border p-2.5 text-left',
                          draft.mechanics.presetId === preset.id
                            ? 'border-amber-200/40 bg-amber-200/[0.1]'
                            : 'border-white/[0.08] bg-black/20',
                        )}
                      >
                        <div className="text-xs font-bold text-white">{preset.label}</div>
                        <div className="mt-0.5 text-[10px] leading-4 text-slate-400">{preset.tagline}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pools & Currency */}
                <div className="surface rounded-2xl p-4 space-y-3">
                  <div className="text-xs font-bold text-white">Resources &amp; Currency</div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Primary Pool (HP)</span>
                      <input
                        value={draft.mechanics.hpLabel}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, mechanics: { ...prev.mechanics, hpLabel: e.target.value } }))
                        }
                        className="min-h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-xs text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Secondary Pool (MP)</span>
                      <input
                        value={draft.mechanics.mpLabel}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, mechanics: { ...prev.mechanics, mpLabel: e.target.value } }))
                        }
                        className="min-h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-xs text-white"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Currency</span>
                      <input
                        value={draft.mechanics.currencyName}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, mechanics: { ...prev.mechanics, currencyName: e.target.value } }))
                        }
                        className="min-h-10 w-full rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Symbol</span>
                      <input
                        value={draft.mechanics.currencyShortLabel}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            mechanics: { ...prev.mechanics, currencyShortLabel: e.target.value },
                          }))
                        }
                        className="min-h-10 w-full rounded-lg border border-white/10 bg-black/30 px-2.5 text-xs text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[10px] font-bold uppercase text-slate-400">Start Amt</span>
                      <input
                        type="number"
                        min={0}
                        value={draft.mechanics.startingCurrency}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            mechanics: { ...prev.mechanics, startingCurrency: Math.max(0, Number(e.target.value) || 0) },
                          }))
                        }
                        className="min-h-10 w-full rounded-lg border border-white/10 bg-black/30 px-2.5 font-mono text-xs text-white"
                      />
                    </label>
                  </div>
                </div>

                {/* Custom Attribute Labels */}
                <div className="surface rounded-2xl p-4 space-y-2.5">
                  <div>
                    <div className="text-xs font-bold text-white">Attribute Labels</div>
                    <div className="text-[10px] text-slate-400">Rename stats for your genre while keeping dice &amp; combat math safe.</div>
                  </div>
                  <div className="space-y-2">
                    {ACTIVE_RULESET.attributes.map((attr) => {
                      const current = draft.mechanics.attributeLabels[attr.key] ?? {
                        label: attr.label,
                        shortLabel: attr.shortLabel,
                        description: attr.description ?? '',
                      };
                      return (
                        <div key={attr.key} className="grid grid-cols-[1fr_72px] gap-2">
                          <input
                            value={current.label}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                mechanics: {
                                  ...prev.mechanics,
                                  presetId: 'custom',
                                  attributeLabels: {
                                    ...prev.mechanics.attributeLabels,
                                    [attr.key]: { ...current, label: e.target.value },
                                  },
                                },
                              }))
                            }
                            className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white"
                          />
                          <input
                            value={current.shortLabel}
                            maxLength={5}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                mechanics: {
                                  ...prev.mechanics,
                                  presetId: 'custom',
                                  attributeLabels: {
                                    ...prev.mechanics.attributeLabels,
                                    [attr.key]: { ...current, shortLabel: e.target.value.toUpperCase() },
                                  },
                                },
                              }))
                            }
                            className="rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-center font-mono text-xs font-bold uppercase text-amber-200"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Uncharted Exits / Rumor Paths */}
                <div className="surface rounded-2xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold text-white">Uncharted Paths / Leads</div>
                      <div className="text-[10px] text-slate-400">Fog-of-War exits from your starting scene.</div>
                    </div>
                    <ActionButton
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          exits: [...prev.exits, { id: `ex_${Date.now()}`, label: '', travelMinutes: 15, uncharted: true, rumorHook: '' }],
                        }))
                      }
                      className="min-h-8 px-2.5 text-[11px]"
                    >
                      <Plus size={12} />Add Path
                    </ActionButton>
                  </div>
                  {draft.exits.map((ex, idx) => (
                    <div key={ex.id} className="rounded-xl border border-white/[0.07] bg-black/20 p-2.5 space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          value={ex.label}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              exits: prev.exits.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)),
                            }))
                          }
                          placeholder="Path or destination name"
                          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white"
                        />
                        <IconButton
                          label="Remove path"
                          size="sm"
                          onClick={() => setDraft((prev) => ({ ...prev, exits: prev.exits.filter((_, i) => i !== idx) }))}
                          className="border-transparent bg-transparent text-rose-300/70"
                        >
                          <Trash2 size={13} />
                        </IconButton>
                      </div>
                      <input
                        value={ex.rumorHook}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            exits: prev.exits.map((item, i) => (i === idx ? { ...item, rumorHook: e.target.value } : item)),
                          }))
                        }
                        placeholder="Short rumor or hook for AI expansion"
                        className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] text-slate-300"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ======================== STAGE 3: PROTAGONIST CREATION ======================== */}
        {step === 3 && (
          <div className="fade-enter space-y-4 pb-6">
            {/* Portrait + Quick Identity Card */}
            <section className="surface rounded-2xl p-4 space-y-4">
              <div className="flex items-center gap-3.5">
                <div
                  className="relative flex h-24 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 shadow-lg"
                  style={{ borderColor: draft.protagonist.accentColor }}
                >
                  {protagPortraitUrl ? (
                    <img src={protagPortraitUrl} alt={draft.protagonist.name || 'Protagonist'} className="h-full w-full object-cover object-top" />
                  ) : (
                    <div
                      className="flex h-full w-full items-center justify-center font-serif text-3xl font-bold text-white"
                      style={{ background: `linear-gradient(155deg, ${draft.protagonist.accentColor}40, #0d1118)` }}
                    >
                      {(draft.protagonist.name.trim()[0] || '?').toUpperCase()}
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">Protagonist Portrait</span>
                    <button
                      type="button"
                      onClick={() => {
                        setProtagError(null);
                        setProtagAiOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-300/25 bg-indigo-400/10 px-2 py-1 text-[10px] font-bold text-indigo-200"
                    >
                      <WandSparkles size={11} />AI Polish
                    </button>
                  </div>
                  <input ref={protagFileRef} type="file" accept="image/*" onChange={handleProtagUpload} className="hidden" />
                  <div className="flex flex-wrap gap-1.5">
                    <ActionButton onClick={() => protagFileRef.current?.click()} className="min-h-8 px-2.5 text-[11px]">
                      <Upload size={12} />Upload
                    </ActionButton>
                    <ActionButton
                      onClick={() => {
                        setNaiPortraitError(null);
                        setNaiPortraitPrompt(
                          buildPortraitPromptFromCharacter({
                            name: draft.protagonist.name,
                            race: draft.protagonist.race,
                            className: draft.protagonist.className,
                            role: draft.protagonist.role,
                            age: draft.protagonist.age,
                            appearance: draft.protagonist.appearance,
                            profile: draft.protagonist.profile,
                            genre: draft.genre,
                          }),
                        );
                        setNaiPortraitOpen(true);
                      }}
                      className="min-h-8 border-violet-400/30 bg-violet-500/15 px-2.5 text-[11px] text-violet-100"
                    >
                      <Sparkles size={12} />NovelAI
                    </ActionButton>
                  </div>
                  <div className="flex items-center gap-1.5 pt-0.5">
                    {ACCENT_SWATCHES.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Select accent color ${color}`}
                        onClick={() => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, accentColor: color } }))}
                        className={cn(
                          'h-5 w-5 rounded-full border-2 transition',
                          draft.protagonist.accentColor === color ? 'scale-110 border-white' : 'border-transparent opacity-70',
                        )}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">Name *</span>
                  <input
                    value={draft.protagonist.name}
                    onChange={(e) => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, name: e.target.value } }))}
                    placeholder="Your protagonist’s name"
                    className="min-h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3.5 text-sm font-semibold text-white placeholder:text-slate-600 focus:border-amber-200/40 focus:outline-none"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {draft.gameMode === 'slice_of_life' ? 'Age (18+ required) *' : 'Age'}
                    </span>
                    <input
                      type={draft.gameMode === 'slice_of_life' ? 'number' : 'text'}
                      min={draft.gameMode === 'slice_of_life' ? 18 : undefined}
                      max={draft.gameMode === 'slice_of_life' ? 120 : undefined}
                      value={draft.protagonist.age}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          protagonist: {
                            ...prev.protagonist,
                            age: e.target.value,
                            profile: { ...(prev.protagonist.profile ?? {}), age: e.target.value },
                          },
                        }))
                      }
                      placeholder="e.g. 24"
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs text-white placeholder:text-slate-600"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Pronouns</span>
                    <input
                      value={draft.protagonist.pronouns}
                      onChange={(e) => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, pronouns: e.target.value } }))}
                      placeholder="she/her, he/him, they/them"
                      className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs text-white placeholder:text-slate-600"
                    />
                  </label>
                </div>
                {draft.gameMode === 'slice_of_life' && (
                  <div className="flex flex-wrap gap-1.5">
                    {(['she/her', 'he/him', 'they/them', 'she/they', 'he/they'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            protagonist: { ...prev.protagonist, pronouns: p },
                          }))
                        }
                        className={cn(
                          'rounded-lg border px-2 py-1 text-[10px] font-bold',
                          draft.protagonist.pronouns.toLowerCase() === p
                            ? 'border-rose-300/45 bg-rose-300/15 text-rose-100'
                            : 'border-white/10 bg-black/25 text-slate-400',
                        )}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* World-Driven Race & Class Selection (RPG only) */}
            {draft.gameMode !== 'slice_of_life' && (
            <section className="surface rounded-2xl p-4 space-y-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-100">
                <Shield size={14} className="text-amber-200" />Origin &amp; Class
              </div>

              {/* Race / Origin */}
              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Race / Origin</span>
                {draft.races.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pb-1">
                    {draft.races
                      .filter((r) => r.name.trim())
                      .map((r) => {
                        const active = draft.protagonist.race.toLowerCase() === r.name.toLowerCase();
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, race: r.name } }))}
                            className={cn(
                              'rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition',
                              active
                                ? 'border-amber-200/45 bg-amber-200/15 text-amber-100'
                                : 'border-white/10 bg-black/25 text-slate-300',
                            )}
                          >
                            {r.name}
                          </button>
                        );
                      })}
                  </div>
                )}
                <input
                  value={draft.protagonist.race}
                  onChange={(e) => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, race: e.target.value } }))}
                  placeholder={draft.races.length > 0 ? 'Selected above or type custom…' : 'Type any race, species, or origin…'}
                  className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs text-white placeholder:text-slate-600"
                />
                {selectedRace?.description && <p className="text-[11px] text-slate-400">{selectedRace.description}</p>}
              </div>

              {/* Class / Archetype */}
              <div className="space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Class / Archetype</span>
                {draft.classes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pb-1">
                    {draft.classes
                      .filter((c) => c.name.trim())
                      .map((c) => {
                        const active = draft.protagonist.className.toLowerCase() === c.name.toLowerCase();
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() =>
                              setDraft((prev) => ({
                                ...prev,
                                protagonist: { ...prev.protagonist, className: c.name, role: c.role },
                              }))
                            }
                            className={cn(
                              'rounded-xl border px-3 py-1.5 text-left text-xs font-semibold transition',
                              active
                                ? 'border-sky-300/45 bg-sky-300/15 text-sky-100'
                                : 'border-white/10 bg-black/25 text-slate-300',
                            )}
                          >
                            {c.name} <span className="text-[10px] opacity-65">· {c.role}</span>
                          </button>
                        );
                      })}
                  </div>
                )}
                <div className="grid grid-cols-[1fr_104px] gap-2">
                  <input
                    value={draft.protagonist.className}
                    onChange={(e) => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, className: e.target.value } }))}
                    placeholder="Class or archetype…"
                    className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs text-white placeholder:text-slate-600"
                  />
                  <select
                    value={draft.protagonist.role}
                    onChange={(e) => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, role: e.target.value as Role } }))}
                    className="min-h-10 rounded-xl border border-white/10 bg-black/30 px-2.5 text-xs text-slate-200"
                  >
                    <option value="DPS">DPS</option>
                    <option value="Tank">Tank</option>
                    <option value="Healer">Healer</option>
                    <option value="Support">Support</option>
                  </select>
                </div>
                {selectedClass?.description && <p className="text-[11px] text-slate-400">{selectedClass.description}</p>}
              </div>
            </section>
            )}

            {/* Physical Profile, Appearance & Background */}
            <section className="surface rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <UserRound size={14} className="text-amber-200" />Physical Profile, Background &amp; Voice
              </div>
              <PhysicalProfileFields
                solMode={draft.gameMode === 'slice_of_life'}
                profile={{
                  ...draft.protagonist.profile,
                  age: draft.protagonist.profile?.age ?? draft.protagonist.age,
                }}
                onChange={(patch) =>
                  setDraft((prev) => ({
                    ...prev,
                    protagonist: {
                      ...prev.protagonist,
                      age: patch.age !== undefined ? patch.age : prev.protagonist.age,
                      profile: { ...(prev.protagonist.profile ?? {}), ...patch },
                    },
                  }))
                }
              />
              <label className="block">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Appearance Summary (Optional)</span>
                <textarea
                  rows={2}
                  value={draft.protagonist.appearance}
                  onChange={(e) => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, appearance: e.target.value } }))}
                  placeholder="Optional concise visual summary"
                  className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-5 text-slate-100 placeholder:text-slate-600"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Background / Backstory</span>
                <textarea
                  rows={3}
                  value={draft.protagonist.background}
                  onChange={(e) => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, background: e.target.value } }))}
                  placeholder="Where did you come from? What drives you forward?"
                  className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-5 text-slate-100 placeholder:text-slate-600"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Voice / Demeanor (Optional)</span>
                <input
                  value={draft.protagonist.voice}
                  onChange={(e) => setDraft((prev) => ({ ...prev, protagonist: { ...prev.protagonist, voice: e.target.value } }))}
                  placeholder="e.g. Dry humor, calm under fire"
                  className="min-h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-xs text-white placeholder:text-slate-600"
                />
              </label>
            </section>

            {/* Optional Stage 7 Explicit Preferences & Sex Personality (hidden unless explicit mode) */}
            {draft.gameMode === 'slice_of_life' && draft.solConfig?.contentMode === 'explicit' && (() => {
              const ep = draft.protagonist.explicitProfile ?? {};
              const updateEp = (patch: Partial<typeof ep>) =>
                setDraft((prev) => ({
                  ...prev,
                  protagonist: {
                    ...prev.protagonist,
                    explicitProfile: { ...(prev.protagonist.explicitProfile ?? {}), ...patch },
                  },
                }));
              const toggleTag = (key: 'turnOns' | 'kinkTags' | 'dislikes' | 'sensitiveSpots' | 'sexHabits', tag: string) => {
                const cur = ep[key] ?? [];
                updateEp({ [key]: cur.includes(tag) ? cur.filter((x) => x !== tag) : [...cur, tag] });
              };
              const addCustomTag = (key: 'turnOns' | 'kinkTags' | 'dislikes' | 'sensitiveSpots' | 'sexHabits', raw: string) => {
                const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '_');
                if (!cleaned) return;
                const cur = ep[key] ?? [];
                if (!cur.includes(cleaned)) updateEp({ [key]: [...cur, cleaned] });
              };
              return (
                <section className="surface space-y-3 rounded-2xl border-rose-400/25 p-4">
                  <div className="text-xs font-bold text-rose-200">
                    Optional Sex Preferences &amp; Personality (18+ Explicit Mode)
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block">
                      <span className="mb-1 block text-[9.5px] font-bold uppercase text-slate-400">Tempo</span>
                      <select
                        value={ep.preferredTempo ?? 'any'}
                        onChange={(e) => updateEp({ preferredTempo: e.target.value as PreferredTempo })}
                        className="min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-[11px] text-white"
                      >
                        {PREFERRED_TEMPO_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[9.5px] font-bold uppercase text-slate-400">Role</span>
                      <select
                        value={ep.sexRole ?? 'switch'}
                        onChange={(e) => updateEp({ sexRole: e.target.value as SexRoleTag })}
                        className="min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-[11px] text-white"
                      >
                        {SEX_ROLE_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                      </select>
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[9.5px] font-bold uppercase text-slate-400">Finish Pref</span>
                      <select
                        value={ep.finishPref ?? 'any'}
                        onChange={(e) => updateEp({ finishPref: e.target.value as FinishPref })}
                        className="min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-2 text-[11px] text-white"
                      >
                        {FINISH_PREF_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                      </select>
                    </label>
                  </div>
                  <input
                    value={ep.bedsideVoice ?? ''}
                    onChange={(e) => updateEp({ bedsideVoice: e.target.value })}
                    placeholder="Bedside voice (1 short factual line)"
                    className="min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-xs text-white placeholder:text-slate-600"
                  />
                  <input
                    value={ep.anatomy ?? ''}
                    onChange={(e) => updateEp({ anatomy: e.target.value })}
                    placeholder="Anatomy / body notes (optional factual line)"
                    className="min-h-9 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-xs text-white placeholder:text-slate-600"
                  />
                  {(
                    [
                      ['turnOns', 'Turn-Ons', TURN_ON_PRESETS],
                      ['kinkTags', 'Kink Tags', KINK_TAG_PRESETS],
                      ['dislikes', 'Dislikes', DISLIKE_PRESETS],
                      ['sensitiveSpots', 'Sensitive Spots', SENSITIVE_SPOT_PRESETS],
                      ['sexHabits', 'Sex Habits', SEX_HABIT_PRESETS],
                    ] as const
                  ).map(([key, label, presets]) => (
                    <div key={key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[9.5px] font-bold uppercase text-slate-400">{label}</span>
                        <form
                          className="flex items-center gap-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const input = e.currentTarget.elements.namedItem('customTag') as HTMLInputElement | null;
                            if (!input) return;
                            addCustomTag(key, input.value);
                            input.value = '';
                          }}
                        >
                          <input
                            name="customTag"
                            placeholder="+ custom tag"
                            className="h-6 w-28 rounded border border-white/10 bg-black/30 px-1.5 text-[10px] text-white"
                          />
                          <button
                            type="submit"
                            className="h-6 rounded border border-rose-300/40 bg-rose-400/15 px-1.5 text-[10px] font-bold text-rose-100"
                          >
                            +
                          </button>
                        </form>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {Array.from(new Set([...presets, ...(ep[key] ?? [])])).map((tag) => {
                          const active = (ep[key] ?? []).includes(tag);
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => toggleTag(key, tag)}
                              className={cn(
                                'rounded-full border px-2 py-0.5 text-[9.5px] font-bold',
                                active
                                  ? 'border-rose-300/60 bg-rose-400/20 text-rose-100'
                                  : 'border-white/10 bg-black/25 text-slate-400',
                              )}
                            >
                              {tag.replace(/_/g, ' ')}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </section>
              );
            })()}

            {/* Starting Attributes & Derived Preview (RPG only) */}
            {draft.gameMode !== 'slice_of_life' && (
            <section className="surface rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">Starting Attributes</div>
                  <div className="text-[10px] text-slate-400">Race &amp; class bonuses are applied automatically.</div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      protagonist: {
                        ...prev.protagonist,
                        baseAttributes: Object.fromEntries(
                          ACTIVE_RULESET.attributes.map((a) => [a.key, a.defaultValue ?? 10]),
                        ),
                      },
                    }))
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2 py-1 text-[10px] font-semibold text-slate-400"
                >
                  <RotateCcw size={11} />Reset
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {ACTIVE_RULESET.attributes.map((attr) => {
                  const custom = draft.mechanics.attributeLabels[attr.key];
                  const baseVal = draft.protagonist.baseAttributes[attr.key] ?? 10;
                  const bonus =
                    (selectedRace?.statBonuses?.[attr.key] ?? 0) + (selectedClass?.statBonuses?.[attr.key] ?? 0);
                  const total = derivedPreview.attrs[attr.key];
                  return (
                    <div key={attr.key} className="rounded-xl border border-white/[0.08] bg-black/25 p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="truncate text-[11px] font-bold text-slate-200">{custom?.label ?? attr.label}</span>
                        <span className="font-mono text-[10px] font-bold text-amber-200/75">{custom?.shortLabel ?? attr.shortLabel}</span>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              protagonist: {
                                ...prev.protagonist,
                                baseAttributes: {
                                  ...prev.protagonist.baseAttributes,
                                  [attr.key]: Math.max(4, baseVal - 1),
                                },
                              },
                            }))
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300"
                        >
                          <Minus size={12} />
                        </button>
                        <div className="text-center">
                          <span className="font-mono text-base font-bold text-white">{total}</span>
                          {bonus !== 0 && (
                            <span className="ml-1 font-mono text-[10px] font-bold text-emerald-300">
                              ({bonus > 0 ? `+${bonus}` : bonus})
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              protagonist: {
                                ...prev.protagonist,
                                baseAttributes: {
                                  ...prev.protagonist.baseAttributes,
                                  [attr.key]: Math.min(20, baseVal + 1),
                                },
                              },
                            }))
                          }
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Live derived stats preview */}
              <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-white/[0.07] bg-black/30 p-2.5 text-center">
                <div>
                  <div className="text-[9px] font-bold uppercase text-rose-300/75">{draft.mechanics.hpLabel}</div>
                  <div className="font-mono text-sm font-bold text-white">{derivedPreview.derived.max_hp}</div>
                </div>
                <div>
                  <div className="text-[9px] font-bold uppercase text-sky-300/75">{draft.mechanics.mpLabel}</div>
                  <div className="font-mono text-sm font-bold text-white">{derivedPreview.derived.max_mp}</div>
                </div>
                <div>
                  <div className="text-[9px] font-bold uppercase text-amber-200/75">ATK</div>
                  <div className="font-mono text-sm font-bold text-white">{derivedPreview.derived.atk}</div>
                </div>
                <div>
                  <div className="text-[9px] font-bold uppercase text-emerald-300/75">DEF</div>
                  <div className="font-mono text-sm font-bold text-white">{derivedPreview.derived.def}</div>
                </div>
              </div>
            </section>
            )}
          </div>
        )}
      </main>

      {/* Sticky Bottom Navigation Bar */}
      <footer className="pb-safe shrink-0 border-t border-white/[0.08] bg-[#0d1118]/95 px-4 pt-3 backdrop-blur-xl">
        <div className="flex gap-2.5">
          {step === 1 ? (
            <>
              <ActionButton onClick={onCancel} className="min-h-12 flex-1">
                Cancel
              </ActionButton>
              <ActionButton variant="primary" onClick={() => setStep(2)} className="min-h-12 flex-[2] text-sm">
                Next: Build World<ArrowRight size={16} />
              </ActionButton>
            </>
          ) : step === 2 ? (
            <>
              <ActionButton onClick={() => setStep(1)} className="min-h-12 flex-1">
                <ArrowLeft size={15} />Mode
              </ActionButton>
              <ActionButton variant="primary" onClick={() => setStep(3)} className="min-h-12 flex-[2] text-sm">
                Next: Protagonist<ArrowRight size={16} />
              </ActionButton>
            </>
          ) : (
            <>
              <ActionButton onClick={() => setStep(2)} className="min-h-12 flex-1">
                <ArrowLeft size={15} />World
              </ActionButton>
              <ActionButton
                variant="primary"
                disabled={launching}
                onClick={() => void handleLaunch()}
                className="min-h-12 flex-[2] text-sm"
              >
                {launching ? <LoaderCircle size={17} className="animate-spin" /> : <Sparkles size={17} />}
                {launching ? 'Creating World…' : 'Create & Enter World'}
              </ActionButton>
            </>
          )}
        </div>
      </footer>

      {/* ======================== AI WORLD ASSISTANT SHEET ======================== */}
      {aiSheetMode && (
        <BottomSheet
          title={aiSheetMode === 'organize' ? 'Organize Lore Dump' : 'Autocomplete World Idea'}
          subtitle={
            aiSheetMode === 'organize'
              ? 'Paste messy notes — AI structures them into Overview, Lore, Races, Classes, People & Mechanics.'
              : 'Share a quick spark — AI fills blank sections while keeping what you already wrote.'
          }
          onClose={() => setAiSheetMode(null)}
          zIndex={50}
        >
          <div className="space-y-3.5">
            {aiSheetMode === 'autocomplete' && draft.gameMode !== 'slice_of_life' && (
              <div>
                <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Focus Section</span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', 'Fill All Blanks'],
                      ['overview', 'Overview & Scene'],
                      ['lore', 'Lore & Codex'],
                      ['races_classes', 'Races & Classes'],
                      ['people', 'Starting Cast'],
                      ['mechanics', 'Mechanics'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAiFocus(id)}
                      className={cn(
                        'rounded-lg border px-2.5 py-1.5 text-[11px] font-bold',
                        aiFocus === id
                          ? 'border-indigo-300/45 bg-indigo-400/15 text-indigo-100'
                          : 'border-white/10 bg-black/25 text-slate-400',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <textarea
              rows={7}
              value={aiInputText}
              onChange={(e) => setAiInputText(e.target.value)}
              placeholder={
                draft.gameMode === 'slice_of_life'
                  ? aiSheetMode === 'organize'
                    ? 'Paste your neighborhood notes, venues, adult residents (18+), birthdays, gift tags, and vibe…'
                    : 'e.g. Quiet rain-lit hill town with a late-night bakery, jazz bar, and 4 adult roommates…'
                  : aiSheetMode === 'organize'
                    ? 'Paste your raw worldbuilding notes, bullet lists, faction ideas, races, NPCs, or setting lore here…'
                    : 'e.g. Rain-soaked solarpunk archipelago where airship couriers smuggle memories between floating guilds…'
              }
              className="w-full rounded-2xl border border-white/10 bg-black/30 p-3.5 text-xs leading-5 text-slate-100 placeholder:text-slate-500 focus:border-indigo-300/40 focus:outline-none"
            />

            {!llmReady && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2.5 text-xs text-amber-100">
                <span>Connect an AI endpoint first (your draft is auto-saved).</span>
                <button
                  type="button"
                  onClick={() => {
                    setAiSheetMode(null);
                    onOpenSettings('apis');
                  }}
                  className="shrink-0 font-bold text-amber-200 underline"
                >
                  Open Settings
                </button>
              </div>
            )}

            {aiError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">{aiError}</div>
            )}

            <ActionButton
              variant="primary"
              disabled={llmBusy || !llmReady || (aiSheetMode === 'organize' && !aiInputText.trim())}
              onClick={() => void handleRunWorldAi()}
              className="min-h-12 w-full text-sm"
            >
              {llmBusy ? <LoaderCircle size={16} className="animate-spin" /> : <WandSparkles size={16} />}
              {llmBusy
                ? 'Structuring world…'
                : aiSheetMode === 'organize'
                  ? 'Organize Into World Tabs'
                  : 'Generate & Fill Blanks'}
            </ActionButton>
          </div>
        </BottomSheet>
      )}

      {/* ======================== PROTAGONIST AI POLISH SHEET ======================== */}
      {protagAiOpen && (
        <BottomSheet title="AI Protagonist Assist" subtitle="Generate or polish appearance, backstory & voice" onClose={() => setProtagAiOpen(false)} zIndex={50}>
          <div className="space-y-3">
            <textarea
              rows={4}
              value={protagHint}
              onChange={(e) => setProtagHint(e.target.value)}
              placeholder="Optional direction (e.g. ex-courier with a prosthetic arm hiding from the syndicate, dry sense of humor)…"
              className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-5 text-slate-100 placeholder:text-slate-500"
            />
            {protagError && <div className="rounded-xl border border-rose-500/35 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">{protagError}</div>}
            <ActionButton variant="primary" disabled={llmBusy || !llmReady} onClick={() => void handleRunProtagAi()} className="min-h-11 w-full">
              {llmBusy ? <LoaderCircle size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {llmBusy ? 'Writing profile…' : llmReady ? 'Generate Protagonist Details' : 'Connect AI in Settings first'}
            </ActionButton>
          </div>
        </BottomSheet>
      )}

      {/* ======================== NOVELAI PROTAGONIST PORTRAIT SHEET ======================== */}
      {naiPortraitOpen && (
        <BottomSheet title="Generate Portrait · NovelAI" subtitle="Prompt auto-filled from your character details" onClose={() => setNaiPortraitOpen(false)} zIndex={50}>
          <div className="space-y-3">
            {!naiReady && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-300/25 bg-violet-500/10 px-3 py-2.5 text-xs text-violet-100">
                <span>Add your NovelAI Persistent Token first.</span>
                <button
                  type="button"
                  onClick={() => {
                    setNaiPortraitOpen(false);
                    onOpenSettings('image_gen');
                  }}
                  className="shrink-0 font-bold text-violet-200 underline"
                >
                  Image Gen Settings
                </button>
              </div>
            )}
            <textarea
              rows={4}
              value={naiPortraitPrompt}
              onChange={(e) => setNaiPortraitPrompt(e.target.value)}
              placeholder="Portrait tags or visual description…"
              className="w-full rounded-xl border border-white/10 bg-black/30 p-3 text-xs leading-5 text-slate-100"
            />
            {naiPortraitError && <div className="rounded-xl border border-rose-500/35 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">{naiPortraitError}</div>}
            <ActionButton
              disabled={naiPortraitBusy || !naiReady || !naiPortraitPrompt.trim()}
              onClick={() => void handleGenerateProtagPortrait()}
              className="min-h-11 w-full border-violet-400/35 bg-violet-500/25 text-violet-100"
            >
              {naiPortraitBusy ? <LoaderCircle size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {naiPortraitBusy ? 'Generating portrait…' : 'Generate Portrait'}
            </ActionButton>
          </div>
        </BottomSheet>
      )}

      {/* ======================== STARTING SCENE BACKDROP PICKER ======================== */}
      <BackgroundPickerModal
        target={
          bgModalOpen
            ? {
                nodeId: 'node_origin',
                locationName: draft.startingLocationName.trim() || 'Starting Scene',
                region: draft.startingRegion.trim() || draft.worldName.trim() || 'World',
                description: draft.startingLocationDesc.trim() || draft.worldBible.trim(),
                genre: draft.genre.trim(),
                safeZone: draft.startingSafeZone,
                currentBackgroundId: draft.startingBackgroundId,
              }
            : null
        }
        novelAi={novelAi}
        onClose={() => setBgModalOpen(false)}
        onAssign={(backgroundId) => setDraft((prev) => ({ ...prev, startingBackgroundId: backgroundId }))}
        onOpenImageSettings={() => onOpenSettings('image_gen')}
      />
    </div>
  );
}
