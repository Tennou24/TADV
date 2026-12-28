import { useState } from 'react';
import {
  AVAILABLE_TEMPLATE_VARS,
  CONTEXT_BUDGET_PRESETS,
  createDefaultNpcSchemaCopy,
  createDefaultPromptBlocksByTask,
  DEFAULT_CONTEXT_BUDGET_TOKENS,
  DEFAULT_NOVELAI_SETTINGS,
  resolveProfileForTask,
} from '../data/llmDefaults';
import {
  estimateContextTokens,
  fetchAvailableModels,
  GameAction,
  generateNovelAiAsset,
  NOVELAI_MODEL_PRESETS,
  NOVELAI_NOISE_SCHEDULES,
  NOVELAI_SAMPLERS,
  resolveNovelAiModel,
} from '../engine';
import { useAssetUrl } from '../store/assets';
import { GameState, WorldPack } from '../types/game';
import {
  ApiProfile,
  LLM_TASK_LABELS,
  LlmGlobalSettings,
  LlmTaskKind,
  ModelOption,
  NovelAiSettings,
  NpcFieldType,
  NpcSheetFieldDef,
  NpcUiPlacement,
  PromptBlock,
  RequestInspectorRecord,
  UsageTotals,
} from '../types/llm';

interface LlmSettingsPanelsProps {
  section: 'apis' | 'image_gen' | 'prompts' | 'schema' | 'usage';
  state: GameState;
  pack: WorldPack;
  dispatch: (action: GameAction) => void;
  llmSettings: LlmGlobalSettings;
  onUpdateLlmSettings: (updater: (prev: LlmGlobalSettings) => LlmGlobalSettings) => void;
  onResetAllTimeUsage: () => void;
  inspectorLogs: RequestInspectorRecord[];
  onClearInspectorLogs: () => void;
  onInspectRecord: (rec: RequestInspectorRecord) => void;
  onTestProfile: (profile: ApiProfile) => Promise<{ ok: boolean; message: string }>;
  onRequestCompact: (keepRecent: number, mode: 'llm' | 'offline') => Promise<{ ok: boolean; message: string }>;
  llmBusy?: boolean;
}

const TASKS = Object.keys(LLM_TASK_LABELS) as LlmTaskKind[];

function UsageGrid({ title, totals }: { title: string; totals: UsageTotals }) {
  const denom = Math.max(1, totals.freshInputTokens + totals.cachedReadTokens + totals.cacheWriteTokens);
  const hitRate = Math.round((totals.cachedReadTokens / denom) * 100);
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-semibold text-white">{title}</span>
        <span className="font-mono text-[10px] text-slate-400">
          {totals.calls} calls · {hitRate}% hit
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1 text-center text-[10px]">
        <div className="rounded bg-slate-900 py-1">
          <div className="text-slate-500">Fresh In</div>
          <div className="font-mono text-slate-200">{totals.freshInputTokens.toLocaleString()}</div>
        </div>
        <div className="rounded bg-slate-900 py-1">
          <div className="text-slate-500">Cached Read</div>
          <div className="font-mono text-emerald-300">{totals.cachedReadTokens.toLocaleString()}</div>
        </div>
        <div className="rounded bg-slate-900 py-1">
          <div className="text-slate-500">Cache Write</div>
          <div className="font-mono text-amber-300">{totals.cacheWriteTokens.toLocaleString()}</div>
        </div>
        <div className="rounded bg-slate-900 py-1">
          <div className="text-slate-500">Output</div>
          <div className="font-mono text-sky-300">{totals.outputTokens.toLocaleString()}</div>
        </div>
        <div className="rounded bg-slate-900 py-1">
          <div className="text-slate-500">Reasoning</div>
          <div className="font-mono text-indigo-300">{totals.reasoningTokens.toLocaleString()}</div>
        </div>
        <div className="rounded bg-slate-900 py-1">
          <div className="text-slate-500">Grand Total</div>
          <div className="font-mono text-white">{totals.totalTokens.toLocaleString()}</div>
        </div>
      </div>
      <div className="flex items-center justify-between text-[10px] font-mono">
        <span className="text-amber-300">Cost: ${totals.costUsd.toFixed(5)}</span>
        <span
          className={
            totals.cacheDiscountUsd > 0
              ? 'text-emerald-300'
              : totals.cacheDiscountUsd < 0
                ? 'text-rose-300'
                : 'text-slate-500'
          }
        >
          cache_discount: {totals.cacheDiscountUsd >= 0 ? '+' : ''}
          {totals.cacheDiscountUsd.toFixed(5)}
        </span>
      </div>
    </div>
  );
}

export function LlmSettingsPanels({
  section,
  state,
  pack,
  dispatch,
  llmSettings,
  onUpdateLlmSettings,
  onResetAllTimeUsage,
  inspectorLogs,
  onClearInspectorLogs,
  onInspectRecord,
  onTestProfile,
  onRequestCompact,
  llmBusy,
}: LlmSettingsPanelsProps) {
  const [selectedProfileId, setSelectedProfileId] = useState(llmSettings.mainProfileId);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);

  const [fetchedModels, setFetchedModels] = useState<ModelOption[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [modelPickerOpen, setModelPickerOpen] = useState(false);

  const [naiTesting, setNaiTesting] = useState(false);
  const [naiTestMsg, setNaiTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [naiPreviewAssetId, setNaiPreviewAssetId] = useState<string | undefined>(undefined);
  const naiPreviewUrl = useAssetUrl(naiPreviewAssetId);

  const [selectedTask, setSelectedTask] = useState<LlmTaskKind>('main_rp');
  const [activeBlockId, setActiveBlockId] = useState<string | null>(null);

  const [newFieldKey, setNewFieldKey] = useState('');
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [keepRecentCount, setKeepRecentCount] = useState(10);
  const [compactMsg, setCompactMsg] = useState<string | null>(null);

  const profile =
    llmSettings.profiles.find((p) => p.id === selectedProfileId) ?? llmSettings.profiles[0];

  function patchProfile(patch: Partial<ApiProfile>) {
    onUpdateLlmSettings((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) => (p.id === profile.id ? { ...p, ...patch } : p)),
    }));
  }

  function addNewProfile() {
    const id = `prof_${Date.now()}`;
    const clone: ApiProfile = {
      ...profile,
      id,
      name: `Profile ${llmSettings.profiles.length + 1}`,
      apiKey: '',
    };
    onUpdateLlmSettings((prev) => ({
      ...prev,
      profiles: [...prev.profiles, clone],
    }));
    setSelectedProfileId(id);
  }

  function deleteSelectedProfile() {
    if (llmSettings.profiles.length <= 1) return;
    const remaining = llmSettings.profiles.filter((p) => p.id !== profile.id);
    const nextMain = llmSettings.mainProfileId === profile.id ? remaining[0].id : llmSettings.mainProfileId;
    setSelectedProfileId(nextMain);
    onUpdateLlmSettings((prev) => {
      const nextRemaining = prev.profiles.filter((p) => p.id !== profile.id);
      if (nextRemaining.length === 0) return prev;
      const safeMain = prev.mainProfileId === profile.id ? nextRemaining[0].id : prev.mainProfileId;
      const nextRoutes = { ...prev.taskRoutes };
      for (const taskKey of Object.keys(nextRoutes) as (keyof typeof nextRoutes)[]) {
        if (nextRoutes[taskKey] === profile.id) {
          nextRoutes[taskKey] = safeMain;
        }
      }
      return {
        ...prev,
        profiles: nextRemaining,
        mainProfileId: safeMain,
        taskRoutes: nextRoutes,
      };
    });
  }

  function patchNovelAi(patch: Partial<NovelAiSettings>) {
    onUpdateLlmSettings((prev) => ({
      ...prev,
      novelAi: { ...(prev.novelAi ?? DEFAULT_NOVELAI_SETTINGS), ...patch },
    }));
  }

  async function handleFetchModels() {
    setModelsLoading(true);
    setModelsError(null);
    const res = await fetchAvailableModels(profile);
    setModelsLoading(false);
    if (!res.ok) {
      setModelsError(res.error);
      return;
    }
    setFetchedModels(res.models);
    setModelPickerOpen(true);
  }

  if (section === 'image_gen') {
    const nai: NovelAiSettings = { ...DEFAULT_NOVELAI_SETTINGS, ...(llmSettings.novelAi ?? {}) };
    const resolvedNai = resolveNovelAiModel(nai);
    return (
      <div className="space-y-3 text-xs">
        <div className="rounded-2xl border border-violet-400/20 bg-violet-950/15 p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold text-violet-100">NovelAI Image Generation</div>
              <div className="mt-0.5 text-[10px] leading-4 text-slate-400">
                Optional V5/V4/V3 portrait &amp; scene background art saved directly to your Global Asset Vault as WebP.
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-violet-200">
              <input
                type="checkbox"
                checked={nai.enabled}
                onChange={(e) => patchNovelAi({ enabled: e.target.checked })}
                className="h-4 w-4 accent-violet-400"
              />
              Enabled
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Persistent API Token (stripped from .zip exports)
            </span>
            <input
              type="password"
              value={nai.apiKey}
              onChange={(e) => patchNovelAi({ apiKey: e.target.value })}
              placeholder="pst-..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-[11px] text-slate-100"
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Model
              </span>
              <span className="font-mono text-[10px] text-violet-300/80">
                API ID: {resolvedNai.model}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {NOVELAI_MODEL_PRESETS.map((preset) => {
                const isSelected =
                  nai.model === preset.id ||
                  (preset.id === 'nai-diffusion-5-full' && nai.model === 'nai-diffusion-5-full-medium');
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => patchNovelAi({ model: preset.id })}
                    className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold ${
                      isSelected
                        ? 'border-violet-400 bg-violet-500/20 text-violet-100'
                        : 'border-slate-700 bg-slate-950 text-slate-400'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <input
              value={nai.model}
              onChange={(e) => {
                const next = e.target.value;
                patchNovelAi({
                  model: next,
                  ...(next.trim().toLowerCase() === 'nai-diffusion-5-full-medium' ? { effort: 'medium' } : {}),
                });
              }}
              placeholder="nai-diffusion-5-full"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-[11px] text-slate-100"
            />
          </div>

          {resolvedNai.supportsEffort && (
            <div className="rounded-xl border border-violet-400/25 bg-black/25 p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-violet-200">
                  V5 Effort Level
                </span>
                <span className="text-[10px] text-slate-400">
                  {resolvedNai.isMediumEffort ? '~42% faster / lower cost' : 'Full-step quality'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    patchNovelAi({
                      effort: 'high',
                      model:
                        nai.model.trim().toLowerCase() === 'nai-diffusion-5-full-medium'
                          ? 'nai-diffusion-5-full'
                          : nai.model,
                    })
                  }
                  className={`rounded-lg border px-2.5 py-1.5 text-left transition ${
                    !resolvedNai.isMediumEffort
                      ? 'border-violet-400 bg-violet-500/20 text-violet-100'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  <div className="text-[11px] font-bold">High Effort</div>
                  <div className="text-[9px] text-slate-400">Custom steps, sampler &amp; UC</div>
                </button>
                <button
                  type="button"
                  onClick={() => patchNovelAi({ effort: 'medium' })}
                  className={`rounded-lg border px-2.5 py-1.5 text-left transition ${
                    resolvedNai.isMediumEffort
                      ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                      : 'border-slate-700 bg-slate-950 text-slate-400'
                  }`}
                >
                  <div className="text-[11px] font-bold">Medium Effort</div>
                  <div className="text-[9px] text-slate-400">Distilled 14 steps · Euler A</div>
                </button>
              </div>
              {resolvedNai.isMediumEffort && (
                <div className="rounded-lg border border-amber-400/25 bg-amber-950/35 px-2.5 py-1.5 text-[10px] leading-4 text-amber-100/90">
                  Medium Effort routes to <code className="font-mono">nai-diffusion-5-full-medium</code> and locks
                  <strong> 14 steps</strong>, <strong>k_euler_ancestral</strong>, <strong>CFG Rescale 0</strong>, and
                  NovelAI&apos;s fixed Heavy UC. Use inline negative emphasis (e.g. <code className="font-mono">-3::hat::</code>)
                  in prompts when needed.
                </div>
              )}
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Endpoint Base URL (Android connects directly; browser may use proxy)
            </span>
            <input
              value={nai.baseUrl}
              onChange={(e) => patchNovelAi({ baseUrl: e.target.value })}
              placeholder="https://image.novelai.net"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-[11px] text-slate-100"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Default Style / Quality Tags (appended to prompts)
            </span>
            <textarea
              rows={2}
              value={nai.defaultPositiveTags}
              onChange={(e) => patchNovelAi({ defaultPositiveTags: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-[11px] text-slate-100"
            />
          </label>

          <label className={`block space-y-1 ${resolvedNai.isMediumEffort ? 'opacity-55' : ''}`}>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Default Negative Prompt (UC){resolvedNai.isMediumEffort ? ' — bypassed on Medium Effort' : ''}
            </span>
            <textarea
              rows={2}
              disabled={resolvedNai.isMediumEffort}
              value={nai.defaultNegativePrompt}
              onChange={(e) => patchNovelAi({ defaultNegativePrompt: e.target.value })}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-[11px] text-slate-100 disabled:cursor-not-allowed"
            />
          </label>

          <div className="grid grid-cols-3 gap-2 text-[10px]">
            <label className={`space-y-1 ${resolvedNai.isMediumEffort ? 'opacity-55' : ''}`}>
              <span className="text-slate-400">Steps{resolvedNai.isMediumEffort ? ' (14)' : ''}</span>
              <input
                type="number"
                min={1}
                max={50}
                disabled={resolvedNai.isMediumEffort}
                value={resolvedNai.isMediumEffort ? 14 : nai.steps}
                onChange={(e) => patchNovelAi({ steps: Number(e.target.value) || 28 })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white disabled:cursor-not-allowed"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Guidance</span>
              <input
                type="number"
                step="0.5"
                min={1}
                max={15}
                value={nai.scale}
                onChange={(e) => patchNovelAi({ scale: Number(e.target.value) || 5 })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white"
              />
            </label>
            <label className={`space-y-1 ${resolvedNai.isMediumEffort ? 'opacity-55' : ''}`}>
              <span className="text-slate-400">CFG Rescale</span>
              <input
                type="number"
                step="0.05"
                min={0}
                max={1}
                disabled={resolvedNai.isMediumEffort}
                value={resolvedNai.isMediumEffort ? 0 : nai.cfgRescale}
                onChange={(e) => patchNovelAi({ cfgRescale: Math.max(0, Math.min(1, Number(e.target.value) || 0)) })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white disabled:cursor-not-allowed"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2 text-[10px]">
            <label className={`space-y-1 ${resolvedNai.isMediumEffort ? 'opacity-55' : ''}`}>
              <span className="text-slate-400">Sampler</span>
              <select
                disabled={resolvedNai.isMediumEffort}
                value={resolvedNai.isMediumEffort ? 'k_euler_ancestral' : nai.sampler}
                onChange={(e) => patchNovelAi({ sampler: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[10px] text-white disabled:cursor-not-allowed"
              >
                {NOVELAI_SAMPLERS.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">Noise Schedule</span>
              <select
                value={nai.noiseSchedule}
                onChange={(e) => patchNovelAi({ noiseSchedule: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[10px] text-white"
              >
                {NOVELAI_NOISE_SCHEDULES.map((sched) => (
                  <option key={sched} value={sched}>{sched}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              disabled={naiTesting || !nai.apiKey.trim()}
              onClick={async () => {
                setNaiTesting(true);
                setNaiTestMsg(null);
                const res = await generateNovelAiAsset({
                  settings: { ...nai, enabled: true },
                  prompt: 'portrait, fantasy traveler in a lantern-lit alley, warm rim lighting',
                  kind: 'portrait',
                });
                setNaiTesting(false);
                if (res.ok && res.assetId) {
                  setNaiPreviewAssetId(res.assetId);
                  setNaiTestMsg({ ok: true, text: `Generated & saved test portrait (${Math.max(1, Math.round((res.sizeBytes ?? 0) / 1024))} KB WebP).` });
                } else {
                  setNaiTestMsg({ ok: false, text: res.error ?? 'Generation failed.' });
                }
              }}
              className="flex-1 rounded-xl bg-violet-500 py-2 text-xs font-bold text-slate-950 disabled:opacity-40"
            >
              {naiTesting ? 'Generating test…' : 'Generate Test Portrait'}
            </button>
            <button
              type="button"
              onClick={() => patchNovelAi({ ...DEFAULT_NOVELAI_SETTINGS, apiKey: nai.apiKey, enabled: nai.enabled })}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] font-semibold text-slate-300"
            >
              Reset Defaults
            </button>
          </div>

          {naiTestMsg && (
            <div className={`rounded-xl border px-3 py-2 text-[11px] ${naiTestMsg.ok ? 'border-emerald-500/30 bg-emerald-950/40 text-emerald-200' : 'border-rose-500/30 bg-rose-950/40 text-rose-200'}`}>
              {naiTestMsg.text}
            </div>
          )}
          {naiPreviewUrl && (
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/30 p-2">
              <img src={naiPreviewUrl} alt="NovelAI test preview" className="h-20 w-20 rounded-lg object-cover object-top" />
              <div className="text-[11px] text-slate-300">Saved to your Global Portrait Vault and ready to assign to any character.</div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (section === 'apis') {
    const hasProviderOrderWarning =
      profile.provider === 'openrouter' &&
      profile.openrouter.stickySessionId &&
      profile.openrouter.providerOrder.trim().length > 0;
    const selectedModelMeta = fetchedModels.find((m) => m.id === profile.model);
    const activeBudget = profile.contextBudgetTokens || DEFAULT_CONTEXT_BUDGET_TOKENS;

    return (
      <div className="space-y-3 text-xs">
        {/* Turn Behavior Toggles */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Turn Loop Options
          </div>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="font-medium text-white">Use Main Profile for All Tasks</div>
              <div className="text-[10px] text-slate-400">Turn off to route Parser / Director independently</div>
            </div>
            <input
              type="checkbox"
              checked={llmSettings.useMainProfileForAll}
              onChange={(e) =>
                onUpdateLlmSettings((prev) => ({ ...prev, useMainProfileForAll: e.target.checked }))
              }
              className="accent-amber-500 h-4 w-4"
            />
          </label>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="font-medium text-white">Dedicated Fast Parser First</div>
              <div className="text-[10px] text-slate-400">Parser → Engine Ops → Narrator (default off = 1 call)</div>
            </div>
            <input
              type="checkbox"
              checked={llmSettings.dedicatedFastParserFirst}
              onChange={(e) =>
                onUpdateLlmSettings((prev) => ({
                  ...prev,
                  dedicatedFastParserFirst: e.target.checked,
                }))
              }
              className="accent-sky-500 h-4 w-4"
            />
          </label>
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="font-medium text-white">Strict Voice Isolation</div>
              <div className="text-[10px] text-slate-400">Separate API call per speaking NPC (extra tokens)</div>
            </div>
            <input
              type="checkbox"
              checked={llmSettings.strictVoiceIsolation}
              onChange={(e) =>
                onUpdateLlmSettings((prev) => ({ ...prev, strictVoiceIsolation: e.target.checked }))
              }
              className="accent-indigo-500 h-4 w-4"
            />
          </label>
        </div>

        {/* Profile Selector */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {llmSettings.profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedProfileId(p.id);
                  setTestResult(null);
                }}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${
                  p.id === profile.id
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400'
                }`}
              >
                {p.name} {llmSettings.mainProfileId === p.id ? '★' : ''}
              </button>
            ))}
            <button
              type="button"
              onClick={addNewProfile}
              className="shrink-0 rounded-full border border-dashed border-slate-600 px-2.5 py-1 text-[10px] text-slate-300"
            >
              + New
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <input
              value={profile.name}
              onChange={(e) => patchProfile({ name: e.target.value })}
              placeholder="Profile name"
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
            />
            <select
              value={profile.provider}
              onChange={(e) =>
                patchProfile({ provider: e.target.value as ApiProfile['provider'] })
              }
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
            >
              <option value="openrouter">OpenRouter</option>
              <option value="custom_oai">Custom OAI-Compat</option>
            </select>
          </div>

          <input
            value={profile.baseUrl}
            onChange={(e) => patchProfile({ baseUrl: e.target.value })}
            placeholder="Base URL (e.g. https://openrouter.ai/api/v1)"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
          />

          <input
            type="password"
            value={profile.apiKey}
            onChange={(e) => patchProfile({ apiKey: e.target.value })}
            placeholder={
              profile.provider === 'openrouter'
                ? 'OpenRouter API Key (sk-or-...)'
                : 'API Key (optional for local Ollama/LM Studio)'
            }
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
          />

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                value={profile.model}
                onChange={(e) => patchProfile({ model: e.target.value })}
                placeholder="Model ID (fetch list or type manually)"
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
              />
              <button
                type="button"
                disabled={modelsLoading || !profile.baseUrl.trim()}
                onClick={() => void handleFetchModels()}
                className="shrink-0 rounded-lg border border-amber-400/35 bg-amber-400/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 disabled:opacity-40"
              >
                {modelsLoading ? 'Loading…' : fetchedModels.length > 0 ? 'Refresh Models' : 'Fetch Models'}
              </button>
            </div>

            {modelsError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-950/40 px-2.5 py-1.5 text-[10px] text-rose-200">
                {modelsError} — you can still enter any model slug manually above.
              </div>
            )}

            {fetchedModels.length > 0 && (
              <div className="rounded-xl border border-slate-700/80 bg-slate-950/80 p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <input
                    value={modelSearch}
                    onChange={(e) => {
                      setModelSearch(e.target.value);
                      setModelPickerOpen(true);
                    }}
                    placeholder={`Search ${fetchedModels.length} models…`}
                    className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setModelPickerOpen((open) => !open)}
                    className="shrink-0 text-[10px] font-semibold text-slate-400 hover:text-slate-200"
                  >
                    {modelPickerOpen ? 'Hide' : 'Show'}
                  </button>
                </div>
                {modelPickerOpen && (
                  <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
                    {fetchedModels
                      .filter((m) => {
                        const q = modelSearch.trim().toLowerCase();
                        return !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
                      })
                      .slice(0, 60)
                      .map((m) => {
                        const selected = m.id === profile.model;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              patchProfile({ model: m.id });
                              setModelPickerOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition ${
                              selected
                                ? 'border-amber-400/50 bg-amber-400/15 text-amber-100'
                                : 'border-transparent bg-slate-900/60 text-slate-200 hover:border-slate-700'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[11px] font-semibold">{m.name}</div>
                              {m.name !== m.id && (
                                <div className="truncate font-mono text-[9px] text-slate-500">{m.id}</div>
                              )}
                            </div>
                            <div className="shrink-0 text-right font-mono text-[9px] text-slate-400">
                              {m.contextLength ? <div>{Math.round(m.contextLength / 1000)}k ctx</div> : null}
                              {m.pricingHint ? <div className="text-emerald-300/80">{m.pricingHint}</div> : null}
                            </div>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            <select
              value={profile.structuredOutputMode}
              onChange={(e) =>
                patchProfile({
                  structuredOutputMode: e.target.value as ApiProfile['structuredOutputMode'],
                })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100"
            >
              <option value="json_object">Structured Output: JSON Object Mode</option>
              <option value="json_schema">Structured Output: JSON Schema Mode</option>
              <option value="prompt_only_repair">Structured Output: Prompt + Repair</option>
            </select>

            <select
              value={profile.promptPostProcessing ?? 'none'}
              onChange={(e) =>
                patchProfile({
                  promptPostProcessing: e.target.value as NonNullable<ApiProfile['promptPostProcessing']>,
                })
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-100"
              title="SillyTavern-style Prompt Post-Processing. Semi-strict/Strict replay history as alternating user/assistant turns, which gives Gemini implicit caching stable per-turn checkpoints."
            >
              <option value="none">Prompt Post-Processing: None (frozen chunks)</option>
              <option value="merge">Prompt Post-Processing: Merge consecutive roles</option>
              <option value="semi_strict">Prompt Post-Processing: Semi-strict (alternating turns)</option>
              <option value="strict">Prompt Post-Processing: Strict (alternating, user first)</option>
            </select>
            {(profile.promptPostProcessing === 'semi_strict' || profile.promptPostProcessing === 'strict') && (
              <div className="text-[9px] text-emerald-200/85">
                History is sent as alternating <code>user</code> (player) / <code>assistant</code> (narrator &amp; NPCs) turns,
                like SillyTavern. Recommended for Gemini (incl. ModelGo <code>gemini-helium</code>) implicit caching.
              </div>
            )}
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[10px]">
            <label className="space-y-0.5">
              <span className="text-slate-400">Temp</span>
              <input
                type="number"
                step="0.05"
                value={profile.temperature}
                onChange={(e) => patchProfile({ temperature: Number(e.target.value) })}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-slate-400">Top-P</span>
              <input
                type="number"
                step="0.05"
                value={profile.topP}
                onChange={(e) => patchProfile({ topP: Number(e.target.value) })}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-white"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-slate-400">Max Out Tok</span>
              <input
                type="number"
                value={profile.maxTokens}
                onChange={(e) => patchProfile({ maxTokens: Number(e.target.value) })}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-white"
              />
            </label>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 space-y-1.5 text-[10px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">Context Budget Ceiling (HUD meter)</span>
              <div className="flex items-center gap-1.5">
                {selectedModelMeta?.contextLength && selectedModelMeta.contextLength !== activeBudget && (
                  <button
                    type="button"
                    onClick={() => patchProfile({ contextBudgetTokens: selectedModelMeta.contextLength! })}
                    className="rounded border border-sky-400/30 bg-sky-400/10 px-1.5 py-0.5 font-mono text-[9px] text-sky-200"
                  >
                    Use model max ({Math.round(selectedModelMeta.contextLength / 1000)}k)
                  </button>
                )}
                <input
                  type="number"
                  min={1024}
                  step={1000}
                  value={activeBudget}
                  onChange={(e) =>
                    patchProfile({
                      contextBudgetTokens: Math.max(1024, Math.round(Number(e.target.value) || DEFAULT_CONTEXT_BUDGET_TOKENS)),
                    })
                  }
                  className="w-24 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-right font-mono text-[10px] text-white"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {CONTEXT_BUDGET_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => patchProfile({ contextBudgetTokens: preset.value })}
                  className={`rounded-md border px-2 py-0.5 font-mono text-[9px] font-semibold transition ${
                    activeBudget === preset.value
                      ? 'border-amber-400/60 bg-amber-400/20 text-amber-100'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-600'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <div className="text-[9px] text-slate-500">
              Soft meter for when to compact — does not truncate or block your prompts.
            </div>
          </div>

          {/* Baked-In Caching Settings */}
          {profile.provider === 'openrouter' ? (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-950/15 p-2.5 space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                OpenRouter Caching
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={profile.openrouter.cachingMode}
                  onChange={(e) =>
                    patchProfile({
                      openrouter: {
                        ...profile.openrouter,
                        cachingMode: e.target.value as ApiProfile['openrouter']['cachingMode'],
                      },
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                >
                  <option value="off">Off</option>
                  <option value="auto">Auto (Implicit / Claude Top-Level)</option>
                  <option value="explicit">Explicit (cache_control breakpoints)</option>
                </select>
                <select
                  value={profile.openrouter.ttl}
                  onChange={(e) =>
                    patchProfile({
                      openrouter: {
                        ...profile.openrouter,
                        ttl: e.target.value as ApiProfile['openrouter']['ttl'],
                      },
                    })
                  }
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                >
                  <option value="5m">TTL: 5m (default)</option>
                  <option value="1h">TTL: 1h (Claude only)</option>
                </select>
              </div>
              {profile.openrouter.cachingMode === 'explicit' && /^google\/gemini/i.test(profile.model.trim()) && (
                <div className="rounded bg-sky-950/60 px-2 py-1 text-[10px] text-sky-200">
                  Tip: Gemini charges cache write + 5m storage fees in Explicit mode. Switch to <strong>Auto</strong> for free implicit prefix caching (0 write fee).
                </div>
              )}
              {profile.openrouter.cachingMode === 'auto' && (
                <div className="text-[10px] text-slate-400">
                  Uses top-level automatic caching on Claude and free implicit caching on Gemini 2.5+, OpenAI, DeepSeek, Grok, and Z.AI.
                </div>
              )}
              <input
                value={profile.openrouter.providerOrder}
                onChange={(e) =>
                  patchProfile({
                    openrouter: { ...profile.openrouter, providerOrder: e.target.value },
                  })
                }
                placeholder="Optional provider.order (comma-separated)"
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[10px] text-slate-200"
              />
              {hasProviderOrderWarning && (
                <div className="rounded bg-amber-950/60 px-2 py-1 text-[10px] text-amber-200">
                  ⚠ Manual provider.order overrides Sticky Session routing on OpenRouter.
                </div>
              )}
              <div className="flex flex-wrap gap-3 text-[10px] text-slate-200">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={profile.openrouter.stickySessionId}
                    onChange={(e) =>
                      patchProfile({
                        openrouter: { ...profile.openrouter, stickySessionId: e.target.checked },
                      })
                    }
                    className="accent-emerald-500"
                  />
                  Sticky session_id
                </label>
                <label
                  className="flex items-center gap-1.5"
                  title="Caches exact identical request/response pairs on OpenRouter (not prefix prompt caching)"
                >
                  <input
                    type="checkbox"
                    checked={profile.openrouter.xOpenRouterCache}
                    onChange={(e) =>
                      patchProfile({
                        openrouter: { ...profile.openrouter, xOpenRouterCache: e.target.checked },
                      })
                    }
                    className="accent-emerald-500"
                  />
                  X-OpenRouter-Cache (exact replay)
                </label>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-sky-500/25 bg-sky-950/15 p-2.5 space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                Custom OAI-Compat Protocol, Caching &amp; Rates
              </div>
              <label className="block space-y-0.5 text-[10px]">
                <span className="text-slate-400">Endpoint Protocol</span>
                <select
                  value={profile.customOai.apiProtocol ?? 'chat_completions'}
                  onChange={(e) =>
                    patchProfile({
                      customOai: {
                        ...profile.customOai,
                        apiProtocol: e.target.value as NonNullable<ApiProfile['customOai']['apiProtocol']>,
                      },
                    })
                  }
                  className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                >
                  <option value="chat_completions">Chat Completions (/chat/completions)</option>
                  <option value="responses">OpenAI Responses (/responses)</option>
                  <option value="gemini_native">Google Gemini Native (:generateContent)</option>
                </select>
              </label>
              {profile.customOai.apiProtocol === 'responses' && (
                <div className="text-[9px] text-sky-200/80">
                  Sends merged <code>instructions</code> + <code>input</code> to <code>/responses</code> (matches ModelGo &amp; SillyTavern OpenAI Responses).
                </div>
              )}
              {profile.customOai.apiProtocol === 'gemini_native' && (
                <div className="text-[9px] text-emerald-200/85">
                  Sends native <code>systemInstruction</code> + <code>contents</code> to <code>/v1beta/models/&#123;model&#125;:generateContent</code> via <code>x-goog-api-key</code> and reads <code>usageMetadata.cachedContentTokenCount</code> directly (ModelGo &amp; Google AI Studio).
                </div>
              )}
              <div className="flex flex-wrap gap-3 text-[10px] text-slate-200">
                <label
                  className="flex items-center gap-1.5"
                  title="Send stream: true (SSE) and assemble the streamed response. Matches SillyTavern's default transport on /v1/responses and /v1/chat/completions."
                >
                  <input
                    type="checkbox"
                    checked={Boolean(profile.customOai.stream)}
                    onChange={(e) =>
                      patchProfile({
                        customOai: { ...profile.customOai, stream: e.target.checked },
                      })
                    }
                    className="accent-sky-500"
                  />
                  Stream (SSE)
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={profile.customOai.promptCacheKey}
                    onChange={(e) =>
                      patchProfile({
                        customOai: { ...profile.customOai, promptCacheKey: e.target.checked },
                      })
                    }
                    className="accent-sky-500"
                  />
                  prompt_cache_key
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={profile.customOai.forwardCacheControl}
                    onChange={(e) =>
                      patchProfile({
                        customOai: {
                          ...profile.customOai,
                          forwardCacheControl: e.target.checked,
                        },
                      })
                    }
                    className="accent-amber-500"
                  />
                  Forward cache_control (off safer)
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={profile.customOai.includeUsage}
                    onChange={(e) =>
                      patchProfile({
                        customOai: { ...profile.customOai, includeUsage: e.target.checked },
                      })
                    }
                    className="accent-sky-500"
                  />
                  include_usage
                </label>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                <label>
                  <span className="text-slate-400">$/1M In</span>
                  <input
                    type="number"
                    step="0.01"
                    value={profile.customOai.inputRatePer1M}
                    onChange={(e) =>
                      patchProfile({
                        customOai: { ...profile.customOai, inputRatePer1M: Number(e.target.value) },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-white"
                  />
                </label>
                <label>
                  <span className="text-slate-400">$/1M Cached</span>
                  <input
                    type="number"
                    step="0.01"
                    value={profile.customOai.cachedRatePer1M}
                    onChange={(e) =>
                      patchProfile({
                        customOai: { ...profile.customOai, cachedRatePer1M: Number(e.target.value) },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-white"
                  />
                </label>
                <label>
                  <span className="text-slate-400">$/1M Out</span>
                  <input
                    type="number"
                    step="0.01"
                    value={profile.customOai.outputRatePer1M}
                    onChange={(e) =>
                      patchProfile({
                        customOai: { ...profile.customOai, outputRatePer1M: Number(e.target.value) },
                      })
                    }
                    className="w-full rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-white"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Extra Headers / Body JSON */}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-0.5 text-[10px]">
              <span className="text-slate-400">Custom Headers JSON</span>
              <input
                value={profile.customHeadersJson}
                onChange={(e) => patchProfile({ customHeadersJson: e.target.value })}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[10px] text-slate-200"
              />
            </label>
            <label className="space-y-0.5 text-[10px]">
              <span className="text-slate-400">Extra Body JSON</span>
              <input
                value={profile.extraBodyJson}
                onChange={(e) => patchProfile({ extraBodyJson: e.target.value })}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[10px] text-slate-200"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {llmSettings.mainProfileId !== profile.id && (
              <button
                type="button"
                onClick={() =>
                  onUpdateLlmSettings((prev) => ({ ...prev, mainProfileId: profile.id }))
                }
                className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200"
              >
                Set Main ★
              </button>
            )}
            <button
              type="button"
              disabled={testing}
              onClick={async () => {
                setTesting(true);
                setTestResult(null);
                const r = await onTestProfile(profile);
                setTestResult(r);
                setTesting(false);
              }}
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 disabled:opacity-40"
            >
              {testing ? 'Testing...' : 'Test Connection'}
            </button>
            {llmSettings.profiles.length > 1 && (
              <button
                type="button"
                onClick={deleteSelectedProfile}
                className="ml-auto rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300"
              >
                Delete
              </button>
            )}
          </div>

          {testResult && (
            <div
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                testResult.ok
                  ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
              }`}
            >
              {testResult.message}
            </div>
          )}
        </div>

        {/* Per-Task Router */}
        {!llmSettings.useMainProfileForAll && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Task Router
            </div>
            {TASKS.map((t) => (
              <div key={t} className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-200">{LLM_TASK_LABELS[t]}</span>
                <select
                  value={llmSettings.taskRoutes[t]}
                  onChange={(e) =>
                    onUpdateLlmSettings((prev) => ({
                      ...prev,
                      taskRoutes: { ...prev.taskRoutes, [t]: e.target.value },
                    }))
                  }
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] text-white"
                >
                  {llmSettings.profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (section === 'prompts') {
    const blocks = llmSettings.promptBlocksByTask[selectedTask] ?? [];

    function updateBlocks(nextBlocks: PromptBlock[]) {
      onUpdateLlmSettings((prev) => ({
        ...prev,
        promptBlocksByTask: { ...prev.promptBlocksByTask, [selectedTask]: nextBlocks },
      }));
    }

    function insertVar(token: string) {
      const targetId = activeBlockId ?? blocks[blocks.length - 1]?.id;
      if (!targetId) return;
      updateBlocks(
        blocks.map((b) =>
          b.id === targetId ? { ...b, content: `${b.content}\n${token}` } : b,
        ),
      );
    }

    return (
      <div className="space-y-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <select
            value={selectedTask}
            onChange={(e) => {
              setSelectedTask(e.target.value as LlmTaskKind);
              setActiveBlockId(null);
            }}
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
          >
            {TASKS.map((t) => (
              <option key={t} value={t}>
                {LLM_TASK_LABELS[t]}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() =>
              onUpdateLlmSettings((prev) => ({
                ...prev,
                promptBlocksByTask: createDefaultPromptBlocksByTask(),
              }))
            }
            className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[10px] text-slate-200"
          >
            Reset All
          </button>
        </div>

        {/* Tappable {{variable}} chips */}
        <div className="flex flex-wrap gap-1">
          {AVAILABLE_TEMPLATE_VARS.map((v) => (
            <button
              key={v.token}
              type="button"
              onClick={() => insertVar(v.token)}
              className="rounded-full border border-indigo-500/35 bg-indigo-500/15 px-2 py-0.5 font-mono text-[9px] text-indigo-200 hover:bg-indigo-500/25"
              title={`Insert ${v.token} into active block`}
            >
              +{v.label}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          {blocks.map((blk, idx) => (
            <div
              key={blk.id}
              className={`rounded-xl border p-2.5 space-y-1.5 ${
                activeBlockId === blk.id
                  ? 'border-amber-400/70 bg-slate-900'
                  : 'border-slate-800 bg-slate-900/70'
              }`}
              onClick={() => setActiveBlockId(blk.id)}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="truncate font-semibold text-white">{blk.label}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-px text-[8px] uppercase text-slate-300">
                    {blk.cacheTier.replace('_', ' ')}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => {
                      const next = [...blocks];
                      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                      updateBlocks(next);
                    }}
                    className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={idx === blocks.length - 1}
                    onClick={() => {
                      const next = [...blocks];
                      [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                      updateBlocks(next);
                    }}
                    className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] disabled:opacity-30"
                  >
                    ↓
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3 text-[10px] text-slate-300">
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={blk.enabled}
                    onChange={(e) =>
                      updateBlocks(
                        blocks.map((b) =>
                          b.id === blk.id ? { ...b, enabled: e.target.checked } : b,
                        ),
                      )
                    }
                    className="accent-emerald-500"
                  />
                  Enabled
                </label>
                <label className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={blk.cacheable}
                    onChange={(e) =>
                      updateBlocks(
                        blocks.map((b) =>
                          b.id === blk.id ? { ...b, cacheable: e.target.checked } : b,
                        ),
                      )
                    }
                    className="accent-amber-500"
                  />
                  Cacheable (BP)
                </label>
              </div>

              <textarea
                value={blk.content}
                onFocus={() => setActiveBlockId(blk.id)}
                onChange={(e) =>
                  updateBlocks(
                    blocks.map((b) =>
                      b.id === blk.id ? { ...b, content: e.target.value } : b,
                    ),
                  )
                }
                rows={4}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-[10px] text-slate-200 focus:border-amber-400 focus:outline-none"
              />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (section === 'schema') {
    const schema = llmSettings.npcSheetSchema;

    function updateField(idx: number, patch: Partial<NpcSheetFieldDef>) {
      onUpdateLlmSettings((prev) => ({
        ...prev,
        npcSheetSchema: prev.npcSheetSchema.map((f, i) => (i === idx ? { ...f, ...patch } : f)),
      }));
    }

    function addField() {
      const cleanKey = newFieldKey
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '_');
      if (!cleanKey || schema.some((f) => f.key === cleanKey)) return;
      onUpdateLlmSettings((prev) => ({
        ...prev,
        npcSheetSchema: [
          ...prev.npcSheetSchema,
          {
            key: cleanKey,
            label: newFieldLabel.trim() || cleanKey,
            type: 'text',
            defaultValue: '',
            required: false,
            uiPlacement: 'body',
            cacheTier: 'static',
            genInstruction: '',
          },
        ],
      }));
      setNewFieldKey('');
      setNewFieldLabel('');
    }

    return (
      <div className="space-y-3 text-xs">
        <div className="text-[11px] text-slate-400">
          Single-source-of-truth NPC sheet fields. Editing mid-campaign <strong>never wipes existing NPCs</strong> — new fields automatically appear on Party/Character sheets and XML envelopes with default values.
        </div>

        <div className="flex gap-1.5">
          <input
            value={newFieldKey}
            onChange={(e) => setNewFieldKey(e.target.value)}
            placeholder="key (quirk)"
            className="w-28 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-[11px] text-white"
          />
          <input
            value={newFieldLabel}
            onChange={(e) => setNewFieldLabel(e.target.value)}
            placeholder="Label (e.g. Speech Quirk)"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-[11px] text-white"
          />
          <button
            type="button"
            onClick={addField}
            className="shrink-0 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
          >
            + Add
          </button>
        </div>

        <div className="space-y-2">
          {schema.map((field, idx) => (
            <div key={field.key} className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold text-amber-300">{field.key}</span>
                  <span className="text-white font-medium">{field.label}</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateLlmSettings((prev) => ({
                      ...prev,
                      npcSheetSchema: prev.npcSheetSchema.filter((_, i) => i !== idx),
                    }))
                  }
                  className="text-[10px] text-rose-400"
                >
                  Remove
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                <select
                  value={field.type}
                  onChange={(e) => updateField(idx, { type: e.target.value as NpcFieldType })}
                  className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                >
                  <option value="text">Text</option>
                  <option value="textarea">Textarea</option>
                  <option value="number">Number</option>
                  <option value="list">List</option>
                </select>
                <select
                  value={field.uiPlacement}
                  onChange={(e) =>
                    updateField(idx, { uiPlacement: e.target.value as NpcUiPlacement })
                  }
                  className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                >
                  <option value="header">Header</option>
                  <option value="body">Body</option>
                  <option value="anti_bleed">Anti-Bleed</option>
                </select>
                <select
                  value={field.cacheTier}
                  onChange={(e) =>
                    updateField(idx, { cacheTier: e.target.value as 'static' | 'volatile' })
                  }
                  className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                >
                  <option value="static">BP2 Static</option>
                  <option value="volatile">Volatile Tail</option>
                </select>
              </div>
              <input
                value={field.genInstruction}
                onChange={(e) => updateField(idx, { genInstruction: e.target.value })}
                placeholder="Generation instruction for LLM"
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] text-slate-300"
              />
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() =>
            onUpdateLlmSettings((prev) => ({
              ...prev,
              npcSheetSchema: createDefaultNpcSchemaCopy(),
            }))
          }
          className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-[10px] text-slate-300"
        >
          Reset Default Schema
        </button>
      </div>
    );
  }

  // USAGE & CACHE DASHBOARD + INSPECTOR LOGS
  const mainProfile = resolveProfileForTask(llmSettings, 'main_rp');
  const mainBudget = mainProfile.contextBudgetTokens || DEFAULT_CONTEXT_BUDGET_TOKENS;
  const ctxStats = estimateContextTokens(state, pack, mainBudget);
  return (
    <div className="space-y-3 text-xs">
      {/* Current Next-Call Context Breakdown */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-white">Next-Call Context Estimate</span>
          <span className="font-mono text-[11px] text-amber-300">
            ~{ctxStats.total.toLocaleString()} / {ctxStats.budget.toLocaleString()} ({ctxStats.pct}%)
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="mr-1 text-[9px] uppercase tracking-wider text-slate-500">Ceiling:</span>
          {CONTEXT_BUDGET_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() =>
                onUpdateLlmSettings((prev) => ({
                  ...prev,
                  profiles: prev.profiles.map((p) =>
                    p.id === mainProfile.id ? { ...p, contextBudgetTokens: preset.value } : p,
                  ),
                }))
              }
              className={`rounded-md border px-2 py-0.5 font-mono text-[9px] font-semibold transition ${
                mainBudget === preset.value
                  ? 'border-amber-400/60 bg-amber-400/20 text-amber-100'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
          <div
            className={`h-full transition-all ${
              ctxStats.pct >= 80
                ? 'bg-rose-500'
                : ctxStats.pct >= 55
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
            }`}
            style={{ width: `${ctxStats.pct}%` }}
          />
        </div>
        <div className="grid grid-cols-4 gap-1 text-center text-[10px]">
          <div className="rounded bg-slate-950/70 py-1">
            <div className="text-slate-500">Static</div>
            <div className="font-mono text-slate-200">{ctxStats.staticTokens}</div>
          </div>
          <div className="rounded bg-slate-950/70 py-1">
            <div className="text-slate-500">Cast</div>
            <div className="font-mono text-slate-200">{ctxStats.castTokens}</div>
          </div>
          <div className="rounded bg-slate-950/70 py-1">
            <div className="text-slate-500">History</div>
            <div className="font-mono text-slate-200">{ctxStats.historyTokens}</div>
          </div>
          <div className="rounded bg-slate-950/70 py-1">
            <div className="text-slate-500">Volatile</div>
            <div className="font-mono text-slate-200">{ctxStats.volatileTokens}</div>
          </div>
        </div>
        {ctxStats.staticTokens + ctxStats.castTokens < 1024 && (
          <div className="rounded-lg bg-amber-950/50 border border-amber-500/35 px-2 py-1 text-[10px] text-amber-200">
            ℹ Static prefix (~{ctxStats.staticTokens + ctxStats.castTokens} tok) is below the ~1,024–4,096 token cache floor; explicit cache reads may report 0 until history/codex grows.
          </div>
        )}
      </div>

      {/* Manual Compaction Default + Codex Sweep */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-white">Manual Compaction ({state.feed.length} msgs)</div>
            <div className="text-[10px] text-slate-400">
              {state.chapterSummaries.length} chapter summar{state.chapterSummaries.length === 1 ? 'y' : 'ies'} saved · Review checklist before deleting old turns.
            </div>
          </div>
          <label
            className="flex items-center gap-1 text-[9px] text-slate-400 shrink-0"
            title={`Automatically prepare an offline compaction review draft when context hits ${llmSettings.autoCompactThresholdPct}%`}
          >
            <input
              type="checkbox"
              checked={llmSettings.autoCompactEnabled}
              onChange={(e) =>
                onUpdateLlmSettings((prev) => ({
                  ...prev,
                  autoCompactEnabled: e.target.checked,
                }))
              }
              className="accent-amber-500"
            />
            Auto ({llmSettings.autoCompactThresholdPct}%)
          </label>
        </div>
        <div className="flex items-center gap-2 text-[10px]">
          <span className="text-slate-400">Keep latest</span>
          <input
            type="number"
            min={2}
            max={50}
            value={keepRecentCount}
            onChange={(e) => setKeepRecentCount(Number(e.target.value) || 10)}
            className="w-14 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-white"
          />
          <button
            type="button"
            disabled={llmBusy}
            onClick={async () => {
              const r = await onRequestCompact(keepRecentCount, 'llm');
              setCompactMsg(r.message);
            }}
            className="flex-1 rounded-lg bg-amber-500 py-1.5 font-bold text-slate-950 disabled:opacity-40"
          >
            Compact History
          </button>
          <button
            type="button"
            onClick={async () => {
              const r = await onRequestCompact(keepRecentCount, 'offline');
              setCompactMsg(r.message);
            }}
            className="rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-slate-200"
          >
            Offline
          </button>
        </div>
        {compactMsg && <div className="text-[10px] text-amber-200">{compactMsg}</div>}
      </div>

      {/* Cumulative Trackers */}
      <UsageGrid title="Campaign Usage" totals={state.campaignUsage} />
      <UsageGrid title="All-Time Usage" totals={llmSettings.allTimeUsage} />

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => dispatch({ type: 'RESET_CAMPAIGN_USAGE' })}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-[10px] text-slate-200"
        >
          Reset Campaign Counters
        </button>
        <button
          type="button"
          onClick={onResetAllTimeUsage}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-[10px] text-slate-200"
        >
          Reset All-Time Counters
        </button>
      </div>

      {/* Recent Raw Request Inspector Entries */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Raw Request Inspector ({inspectorLogs.length})
          </span>
          {inspectorLogs.length > 0 && (
            <button
              type="button"
              onClick={onClearInspectorLogs}
              className="text-[10px] text-rose-400"
            >
              Clear Logs
            </button>
          )}
        </div>
        {inspectorLogs.length === 0 ? (
          <div className="text-[10px] text-slate-500">
            No API calls logged yet. Send a message with an API profile configured or tap Test Connection.
          </div>
        ) : (
          <div className="space-y-1.5">
            {inspectorLogs.slice(0, 10).map((rec) => (
              <button
                key={rec.id}
                type="button"
                onClick={() => onInspectRecord(rec)}
                className="w-full rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-2 text-left hover:border-amber-400/60"
              >
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="font-semibold text-white">
                    {rec.task} · {rec.model}
                  </span>
                  <span className={rec.parseError ? 'text-rose-400' : 'text-emerald-300'}>
                    {rec.parseError ? 'Error' : rec.usage ? `${rec.usage.hitRatePct}% hit` : 'OK'}
                  </span>
                </div>
                <div className="mt-0.5 text-[9px] font-mono text-slate-400">
                  {new Date(rec.timestamp).toLocaleTimeString()} · {rec.blockBreakdown.length} blocks
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
