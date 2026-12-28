import { createDefaultLlmSettings, CURRENT_PROMPT_CONTRACT_VERSION } from '../data/llmDefaults';
import { AutoBackupEntry } from '../types/game';
import {
  EMPTY_USAGE_TOTALS,
  LlmGlobalSettings,
  RequestInspectorRecord,
  TurnUsageRecord,
  UsageTotals,
} from '../types/llm';
import { loadGlobalSetting, saveGlobalSetting } from './db';

const LLM_SETTINGS_KEY = 'llm_global_settings';
const INSPECTOR_KEY = 'llm_inspector_logs';
const AUTO_BACKUPS_KEY = 'rolling_auto_backups';
const MAX_INSPECTOR_RECORDS = 25;
const MAX_ROLLING_BACKUPS = 5;

export function addUsageToTotals(totals: UsageTotals, turn: TurnUsageRecord): UsageTotals {
  return {
    calls: totals.calls + 1,
    freshInputTokens: totals.freshInputTokens + turn.freshInputTokens,
    cachedReadTokens: totals.cachedReadTokens + turn.cachedReadTokens,
    cacheWriteTokens: totals.cacheWriteTokens + turn.cacheWriteTokens,
    outputTokens: totals.outputTokens + turn.outputTokens,
    reasoningTokens: totals.reasoningTokens + turn.reasoningTokens,
    totalTokens: totals.totalTokens + turn.totalTokens,
    costUsd: Number((totals.costUsd + turn.costUsd).toFixed(6)),
    cacheDiscountUsd: Number((totals.cacheDiscountUsd + turn.cacheDiscountUsd).toFixed(6)),
  };
}

export function migrateLlmSettings(raw: Partial<LlmGlobalSettings> | null): LlmGlobalSettings {
  const defaults = createDefaultLlmSettings();
  if (!raw || !Array.isArray(raw.profiles) || raw.profiles.length === 0) {
    return defaults;
  }
  const mergedBlocks = { ...defaults.promptBlocksByTask, ...(raw.promptBlocksByTask ?? {}) };
  const needsContractUpgrade = (raw.promptContractVersion ?? 1) < CURRENT_PROMPT_CONTRACT_VERSION;
  if (needsContractUpgrade) {
    mergedBlocks.main_rp = defaults.promptBlocksByTask.main_rp;
    mergedBlocks.intent_parser = defaults.promptBlocksByTask.intent_parser;
  }
  return {
    ...defaults,
    ...raw,
    promptContractVersion: CURRENT_PROMPT_CONTRACT_VERSION,
    profiles: raw.profiles.map((p) => {
      const fallback = defaults.profiles[0];
      return {
        ...fallback,
        ...p,
        contextBudgetTokens:
          typeof p.contextBudgetTokens === 'number' && Number.isFinite(p.contextBudgetTokens) && p.contextBudgetTokens >= 1024
            ? Math.round(p.contextBudgetTokens)
            : fallback.contextBudgetTokens,
        promptPostProcessing:
          p.promptPostProcessing === 'merge' ||
          p.promptPostProcessing === 'semi_strict' ||
          p.promptPostProcessing === 'strict'
            ? p.promptPostProcessing
            : 'none',
        openrouter: { ...fallback.openrouter, ...(p.openrouter ?? {}) },
        customOai: {
          ...defaults.profiles[1].customOai,
          ...(p.customOai ?? {}),
          apiProtocol:
            p.customOai?.apiProtocol === 'responses' || p.customOai?.apiProtocol === 'gemini_native'
              ? p.customOai.apiProtocol
              : 'chat_completions',
          stream: Boolean(p.customOai?.stream),
        },
      };
    }),
    taskRoutes: { ...defaults.taskRoutes, ...(raw.taskRoutes ?? {}) },
    promptBlocksByTask: mergedBlocks,
    npcSheetSchema:
      Array.isArray(raw.npcSheetSchema) && raw.npcSheetSchema.length > 0
        ? raw.npcSheetSchema
        : defaults.npcSheetSchema,
    novelAi: {
      ...defaults.novelAi,
      ...(raw.novelAi ?? {}),
      effort: raw.novelAi?.effort === 'medium' ? 'medium' : 'high',
      cfgRescale:
        typeof raw.novelAi?.cfgRescale === 'number' && Number.isFinite(raw.novelAi.cfgRescale)
          ? raw.novelAi.cfgRescale
          : defaults.novelAi.cfgRescale,
      noiseSchedule: raw.novelAi?.noiseSchedule?.trim() || defaults.novelAi.noiseSchedule,
    },
    allTimeUsage: { ...EMPTY_USAGE_TOTALS, ...(raw.allTimeUsage ?? {}) },
  };
}

export async function loadLlmSettings(): Promise<LlmGlobalSettings> {
  const saved = await loadGlobalSetting<Partial<LlmGlobalSettings>>(LLM_SETTINGS_KEY);
  return migrateLlmSettings(saved);
}

export async function saveLlmSettings(settings: LlmGlobalSettings): Promise<void> {
  await saveGlobalSetting(LLM_SETTINGS_KEY, settings);
}

export async function loadInspectorLogs(): Promise<RequestInspectorRecord[]> {
  const saved = await loadGlobalSetting<RequestInspectorRecord[]>(INSPECTOR_KEY);
  return Array.isArray(saved) ? saved : [];
}

export async function saveInspectorLogs(records: RequestInspectorRecord[]): Promise<void> {
  await saveGlobalSetting(INSPECTOR_KEY, records.slice(0, MAX_INSPECTOR_RECORDS));
}

export async function loadRollingBackups(): Promise<AutoBackupEntry[]> {
  const saved = await loadGlobalSetting<AutoBackupEntry[]>(AUTO_BACKUPS_KEY);
  return Array.isArray(saved) ? saved : [];
}

export async function pushRollingBackup(entry: AutoBackupEntry): Promise<AutoBackupEntry[]> {
  const existing = await loadRollingBackups();
  const next = [entry, ...existing.filter((b) => b.id !== entry.id)].slice(0, MAX_ROLLING_BACKUPS);
  await saveGlobalSetting(AUTO_BACKUPS_KEY, next);
  return next;
}
