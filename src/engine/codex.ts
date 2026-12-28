import { CodexCategory, CodexEntry, CodexVisibility, GameStateSnapshot, WorldPack } from '../types/game';
import { findWorldNode } from './worldNodes';

export interface CodexDraftInput {
  title: string;
  category: CodexCategory;
  summary: string;
  keywords: string[];
  linkedEntityIds: string[];
  visibility: CodexVisibility;
  pinned: boolean;
  sourceTurn?: number;
}

export function normalizeKeywords(raw: string | string[]): string[] {
  const parts = Array.isArray(raw) ? raw : raw.split(',');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const cleaned = part.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

export function createCodexEntry(
  entries: CodexEntry[],
  input: CodexDraftInput,
  idCounter: number,
): { entries: CodexEntry[]; created: CodexEntry; nextIdCounter: number } {
  const title = input.title.trim() || 'Untitled Fact';
  const normTitle = title.toLowerCase();
  const existingIdx = entries.findIndex((e) => e.title.trim().toLowerCase() === normTitle);
  if (existingIdx !== -1) {
    const existing = entries[existingIdx];
    const updated: CodexEntry = {
      ...existing,
      category: input.category || existing.category,
      summary: input.summary.trim() || existing.summary,
      keywords: normalizeKeywords([...existing.keywords, ...input.keywords]),
      linkedEntityIds: Array.from(new Set([...existing.linkedEntityIds, ...input.linkedEntityIds.filter(Boolean)])),
      visibility: input.visibility ?? existing.visibility,
      pinned: existing.pinned || input.pinned,
      sourceTurn: input.sourceTurn ?? existing.sourceTurn,
      updatedAt: Date.now(),
    };
    const next = entries.map((e, i) => (i === existingIdx ? updated : e));
    return {
      entries: next,
      created: updated,
      nextIdCounter: idCounter,
    };
  }
  const created: CodexEntry = {
    id: `codex_${idCounter}`,
    title,
    category: input.category,
    summary: input.summary.trim(),
    keywords: normalizeKeywords(input.keywords),
    linkedEntityIds: Array.from(new Set(input.linkedEntityIds.filter(Boolean))),
    visibility: input.visibility,
    pinned: input.pinned,
    sourceTurn: input.sourceTurn,
    updatedAt: Date.now(),
  };
  return {
    entries: [created, ...entries],
    created,
    nextIdCounter: idCounter + 1,
  };
}

export function updateCodexEntry(
  entries: CodexEntry[],
  id: string,
  patch: Partial<CodexDraftInput>,
): CodexEntry[] {
  return entries.map((entry) => {
    if (entry.id !== id) return entry;
    return {
      ...entry,
      ...patch,
      title: patch.title !== undefined ? patch.title.trim() || entry.title : entry.title,
      summary: patch.summary !== undefined ? patch.summary.trim() : entry.summary,
      keywords: patch.keywords !== undefined ? normalizeKeywords(patch.keywords) : entry.keywords,
      linkedEntityIds:
        patch.linkedEntityIds !== undefined
          ? Array.from(new Set(patch.linkedEntityIds.filter(Boolean)))
          : entry.linkedEntityIds,
      updatedAt: Date.now(),
    };
  });
}

export function deleteCodexEntry(entries: CodexEntry[], id: string): CodexEntry[] {
  return entries.filter((entry) => entry.id !== id);
}

/**
 * Deterministic Codex lookup for volatile `<relevant_codex>` injection (used in Milestone 3).
 * Matches non-pinned entries by linked entity IDs or keywords in room / cast / recent turns.
 */
function compareCodexCreationOrder(a: CodexEntry, b: CodexEntry): number {
  const numA = /^codex_(\d+)$/.exec(a.id);
  const numB = /^codex_(\d+)$/.exec(b.id);
  if (numA && numB) {
    return Number(numA[1]) - Number(numB[1]);
  }
  return a.id.localeCompare(b.id);
}

export function matchRelevantCodex(
  entries: CodexEntry[],
  context: {
    activeEntityIds: string[];
    recentText: string;
    includeHiddenGm?: boolean;
  },
): { pinned: CodexEntry[]; relevant: CodexEntry[] } {
  const lowerText = context.recentText.toLowerCase();
  const activeIds = new Set(context.activeEntityIds);
  const pinned: CodexEntry[] = [];
  const relevant: CodexEntry[] = [];

  for (const entry of entries) {
    if (!context.includeHiddenGm && entry.visibility === 'hidden_gm') continue;
    if (entry.pinned) {
      pinned.push(entry);
      continue;
    }
    const entityMatch = entry.linkedEntityIds.some((id) => activeIds.has(id));
    const keywordMatch = entry.keywords.some((kw) => kw.length >= 2 && lowerText.includes(kw.toLowerCase()));
    if (entityMatch || keywordMatch) {
      relevant.push(entry);
    }
  }

  // Keep pinned facts strictly append-only by creation ID so adding a new pinned entry never shifts BP1.
  pinned.sort(compareCodexCreationOrder);
  relevant.sort(compareCodexCreationOrder);

  return { pinned, relevant };
}

/**
 * Rough offline token estimate (~4 chars/token) used by the top HUD Context Fill pill
 * until Milestone 3 introduces exact provider prompt/cache usage accounting.
 */
export function estimateContextTokens(
  state: GameStateSnapshot,
  pack: WorldPack,
  budgetTokens = 16000,
): {
  total: number;
  budget: number;
  pct: number;
  staticTokens: number;
  castTokens: number;
  historyTokens: number;
  volatileTokens: number;
} {
  const node = findWorldNode(pack, state, state.currentNodeId);
  const pinnedChars = state.codex
    .filter((c) => c.pinned)
    .reduce((sum, c) => sum + c.title.length + c.summary.length + 32, 0);
  const staticChars = 1600 + pinnedChars; // base ruleset/prompt contract estimate

  const castChars = state.partyIds.reduce((sum, id) => {
    const ent = state.entities[id];
    if (!ent) return sum;
    return sum + ent.name.length + ent.blurb.length + (ent.voice?.length ?? 0) + (ent.never?.length ?? 0) + 180;
  }, 0);

  const historyChars = state.feed.reduce((sum, f) => sum + f.text.length + (f.speaker?.name.length ?? 0) + 28, 0);

  const volatileChars =
    (node?.description.length ?? 0) +
    state.bounties.filter((q) => q.status === 'active' || q.status === 'completed').length * 95 +
    state.inventory.length * 24 +
    (state.combat ? Object.keys(state.combat.enemies).length * 140 : 0) +
    220;

  const staticTokens = Math.ceil(staticChars / 4);
  const castTokens = Math.ceil(castChars / 4);
  const historyTokens = Math.ceil(historyChars / 4);
  const volatileTokens = Math.ceil(volatileChars / 4);
  const total = staticTokens + castTokens + historyTokens + volatileTokens;
  const pct = Math.min(100, Math.round((total / Math.max(1, budgetTokens)) * 100));

  return {
    total,
    budget: budgetTokens,
    pct,
    staticTokens,
    castTokens,
    historyTokens,
    volatileTokens,
  };
}
