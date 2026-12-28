import { useEffect, useMemo, useState } from 'react';
import {
  CodexDraftInput,
  findWorldNode,
  GameAction,
  getAllWorldNodes,
  normalizeLocationName,
} from '../engine';
import { CodexCategory, CodexEntry, CodexVisibility, GameState, NodeExit, WorldPack } from '../types/game';
import { ConfirmDialog } from './ui/AppUI';

interface CodexPanelProps {
  state: GameState;
  pack: WorldPack;
  dispatch: (action: GameAction) => void;
  prefill?: CodexDraftInput | null;
  onClearPrefill?: () => void;
  onTravelExit?: (exit: NodeExit) => void;
  onFastTravel?: (nodeId: string) => void;
}

const CATEGORIES: { value: CodexCategory; label: string }[] = [
  { value: 'lore', label: 'Lore' },
  { value: 'location', label: 'Location' },
  { value: 'npc', label: 'NPC' },
  { value: 'faction', label: 'Faction' },
  { value: 'item', label: 'Item' },
  { value: 'rumor', label: 'Rumor' },
  { value: 'event', label: 'Event' },
];

export function CodexPanel({ state, pack, dispatch, prefill, onClearPrefill, onTravelExit, onFastTravel }: CodexPanelProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'pinned' | 'hidden_gm'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState<CodexEntry | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CodexCategory>('lore');
  const [summary, setSummary] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [linkedIds, setLinkedIds] = useState<string[]>([]);
  const [visibility, setVisibility] = useState<CodexVisibility>('player');
  const [pinned, setPinned] = useState(false);
  const [sourceTurn, setSourceTurn] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!prefill) return;
    setEditingId(null);
    setTitle(prefill.title);
    setCategory(prefill.category);
    setSummary(prefill.summary);
    setKeywordsText(prefill.keywords.join(', '));
    setLinkedIds(prefill.linkedEntityIds);
    setVisibility(prefill.visibility);
    setPinned(prefill.pinned);
    setSourceTurn(prefill.sourceTurn);
    setFormOpen(true);
    onClearPrefill?.();
  }, [prefill, onClearPrefill]);

  const allNodes = useMemo(() => getAllWorldNodes(pack, state), [pack, state.dynamicNodes, state.resolvedExitTargets]);
  const currentNode = useMemo(
    () => findWorldNode(pack, state, state.currentNodeId),
    [pack, state.dynamicNodes, state.resolvedExitTargets, state.currentNodeId],
  );
  const inCombat = Boolean(state.combat?.active);

  const entityChoices = useMemo(() => {
    const party = Object.values(state.entities)
      .filter((e) => !e.isEnemy)
      .map((e) => ({ id: e.id, label: e.name }));
    const ambients = allNodes.flatMap((n) => n.ambientNpcs.map((a) => ({ id: a.id, label: a.name })));
    const seen = new Set<string>();
    return [...party, ...ambients].filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
  }, [state.entities, allNodes]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (state.codex ?? []).filter((entry) => {
      if (filter === 'pinned' && !entry.pinned) return false;
      if (filter === 'hidden_gm' && entry.visibility !== 'hidden_gm') return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        entry.keywords.some((k) => k.toLowerCase().includes(q)) ||
        entry.category.toLowerCase().includes(q)
      );
    });
  }, [state.codex, search, filter]);

  function openNew() {
    setEditingId(null);
    setTitle('');
    setCategory('lore');
    setSummary('');
    setKeywordsText('');
    setLinkedIds([]);
    setVisibility('player');
    setPinned(false);
    setSourceTurn(state.turnCount);
    setFormOpen(true);
  }

  function openEdit(entry: CodexEntry) {
    setEditingId(entry.id);
    setTitle(entry.title);
    setCategory(entry.category);
    setSummary(entry.summary);
    setKeywordsText(entry.keywords.join(', '));
    setLinkedIds(entry.linkedEntityIds);
    setVisibility(entry.visibility);
    setPinned(entry.pinned);
    setSourceTurn(entry.sourceTurn);
    setFormOpen(true);
  }

  function handleSave() {
    const payload: CodexDraftInput = {
      title,
      category,
      summary,
      keywords: keywordsText
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      linkedEntityIds: linkedIds,
      visibility,
      pinned,
      sourceTurn,
    };
    if (editingId) {
      dispatch({ type: 'UPDATE_CODEX_ENTRY', id: editingId, patch: payload });
    } else {
      dispatch({ type: 'ADD_CODEX_ENTRY', entry: payload });
    }
    setFormOpen(false);
    setEditingId(null);
  }

  function toggleLinked(id: string) {
    setLinkedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  return (
    <>
    <div className="space-y-3">
      <div className="text-[11px] text-slate-400">
        Living Lorebook (deterministic keyword match, no RAG). <strong>Pinned</strong> facts stay in static context;
        non-pinned facts inject only when mentioned or linked.
      </div>

      {/* Search + Filter + New */}
      <div className="flex items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search title, summary, keywords..."
          className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400/70 focus:outline-none"
        />
        <button
          type="button"
          onClick={openNew}
          className="shrink-0 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950"
        >
          + Entry
        </button>
      </div>

      <div className="flex gap-1.5 text-[11px]">
        {(
          [
            ['all', `All (${state.codex?.length ?? 0})`],
            ['pinned', `Pinned (${(state.codex ?? []).filter((c) => c.pinned).length})`],
            ['hidden_gm', `Hidden GM (${(state.codex ?? []).filter((c) => c.visibility === 'hidden_gm').length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full border px-2.5 py-0.5 font-medium transition ${
              filter === key
                ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-900 text-slate-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Create / Edit Form */}
      {formOpen && (
        <div className="rounded-2xl border border-amber-500/40 bg-slate-900/90 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-200">
              {editingId ? 'Edit Codex Entry' : 'New Codex Entry'}
            </span>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-[11px] text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (e.g., Iron Lantern Pact)"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white focus:border-amber-400 focus:outline-none"
          />

          <div className="grid grid-cols-2 gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as CodexCategory)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as CodexVisibility)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-100"
            >
              <option value="player">Player Visible</option>
              <option value="hidden_gm">Hidden GM Note</option>
            </select>
          </div>

          <textarea
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            rows={3}
            placeholder="Concise durable fact..."
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
          />

          <input
            value={keywordsText}
            onChange={(e) => setKeywordsText(e.target.value)}
            placeholder="Trigger keywords (comma-separated, e.g., crypt, lantern, Toma)"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 focus:border-amber-400 focus:outline-none"
          />

          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Linked Characters / NPCs
            </div>
            <div className="flex flex-wrap gap-1">
              {entityChoices.map((ch) => {
                const active = linkedIds.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => toggleLinked(ch.id)}
                    className={`rounded-full border px-2 py-0.5 text-[10px] transition ${
                      active
                        ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700 bg-slate-950 text-slate-400'
                    }`}
                  >
                    {ch.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
                className="rounded border-slate-600 accent-amber-500"
              />
              <span>Pin to Static Context (BP1)</span>
            </label>

            <button
              type="button"
              onClick={handleSave}
              disabled={!title.trim() && !summary.trim()}
              className="rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 disabled:opacity-40"
            >
              {editingId ? 'Save Changes' : 'Add to Codex'}
            </button>
          </div>
        </div>
      )}

      {/* Entries List */}
      <div className="space-y-2">
        {filtered.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-800 py-6 text-center text-xs text-slate-500 space-y-2">
            <div>
              No {filter === 'all' ? '' : filter === 'pinned' ? 'pinned ' : 'Hidden GM '}codex entries match.
            </div>
            {filter !== 'all' && (
              <button
                type="button"
                onClick={() => setFilter('all')}
                className="rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 text-[10px] text-amber-200"
              >
                Show All Entries
              </button>
            )}
          </div>
        )}
        {filtered.map((entry) => {
          const normTitle = normalizeLocationName(entry.title);
          const isLocation = entry.category === 'location' && normTitle.length > 0;
          const matchingNode = isLocation
            ? allNodes.find((n) => normalizeLocationName(n.name) === normTitle)
            : undefined;
          const matchingExit = isLocation
            ? currentNode?.exits.find((ex) => normalizeLocationName(ex.label) === normTitle)
            : undefined;
          const isHere = Boolean(matchingNode && matchingNode.id === state.currentNodeId);
          const canFastTravelNode = Boolean(
            matchingNode && !isHere && state.visitedNodeIds.includes(matchingNode.id),
          );

          return (
          <div
            key={entry.id}
            className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-white">{entry.title}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-px text-[9px] uppercase text-slate-300">
                    {entry.category}
                  </span>
                  {entry.pinned && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-px text-[9px] font-semibold text-amber-200">
                      Pinned
                    </span>
                  )}
                  {entry.visibility === 'hidden_gm' && (
                    <span className="rounded bg-purple-500/20 px-1.5 py-px text-[9px] font-semibold text-purple-200">
                      GM Only
                    </span>
                  )}
                  {isHere && (
                    <span className="rounded bg-emerald-500/20 px-1.5 py-px text-[9px] font-semibold text-emerald-200">
                      Here
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {isLocation && !isHere && (
                  canFastTravelNode && onFastTravel ? (
                    <button
                      type="button"
                      disabled={inCombat}
                      onClick={() => onFastTravel(matchingNode!.id)}
                      className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
                    >
                      Travel
                    </button>
                  ) : matchingExit && onTravelExit ? (
                    <button
                      type="button"
                      disabled={inCombat}
                      onClick={() => onTravelExit(matchingExit)}
                      className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/30 disabled:opacity-40"
                    >
                      {matchingExit.uncharted ? 'Explore' : 'Go'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={inCombat}
                      onClick={() =>
                        dispatch({
                          type: 'DISCOVER_LOCATION',
                          input: {
                            name: entry.title,
                            mode: 'rumor',
                            rumorHook: entry.summary.slice(0, 180),
                            description: entry.summary,
                          },
                        })
                      }
                      className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
                      title={inCombat ? 'Finish combat before charting a new path' : 'Add this Codex location as a tappable uncharted path on the current scene'}
                    >
                      Chart Path
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: 'UPDATE_CODEX_ENTRY',
                      id: entry.id,
                      patch: { pinned: !entry.pinned },
                    })
                  }
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
                  title={entry.pinned ? 'Unpin' : 'Pin to Static BP1'}
                >
                  {entry.pinned ? 'Unpin' : 'Pin'}
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(entry)}
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteCandidate(entry)}
                  className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-rose-400 hover:bg-rose-950"
                >
                  Del
                </button>
              </div>
            </div>

            {entry.summary && <div className="text-[11px] leading-relaxed text-slate-300">{entry.summary}</div>}

            {(entry.keywords.length > 0 || entry.linkedEntityIds.length > 0) && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {entry.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="rounded-full border border-slate-700 bg-slate-950/70 px-1.5 py-px text-[9px] text-slate-400"
                  >
                    #{kw}
                  </span>
                ))}
                {entry.linkedEntityIds.map((eid) => {
                  const entName = entityChoices.find((e) => e.id === eid)?.label ?? eid;
                  return (
                    <span
                      key={eid}
                      className="rounded-full border border-sky-500/30 bg-sky-500/10 px-1.5 py-px text-[9px] text-sky-300"
                    >
                      @{entName}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          );
        })}
      </div>
    </div>
    {deleteCandidate && <ConfirmDialog title={`Delete “${deleteCandidate.title}”?`} description="This Codex entry will no longer be available to you or included in future narrator context. Campaign progress is not affected." confirmLabel="Delete entry" danger onClose={() => setDeleteCandidate(null)} onConfirm={() => dispatch({ type: 'DELETE_CODEX_ENTRY', id: deleteCandidate.id })} />}
    </>
  );
}
