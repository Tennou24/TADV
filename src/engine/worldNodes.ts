import { GameStateSnapshot, NodeExit, WorldNode, WorldPack } from '../types/game';

export interface DiscoverLocationInput {
  name: string;
  region?: string;
  description?: string;
  mode?: 'rumor' | 'enter';
  safeZone?: boolean;
  nodeType?: WorldNode['nodeType'];
  travelMinutes?: number;
  rumorHook?: string;
  hasShop?: boolean;
  hasBountyBoard?: boolean;
  innCost?: number;
  ambientNpcs?: { name: string; blurb: string; profile?: import('../types/game').CharacterAppearance; dialogueLine?: string }[];
  fromNodeId?: string;
}

export interface DiscoverLocationResult {
  state: GameStateSnapshot;
  nodeId?: string;
  nodeName: string;
  mode: 'rumor' | 'enter';
  alreadyHere?: boolean;
  alreadyExisted?: boolean;
  entered?: boolean;
  exitAdded?: boolean;
  note: string;
  warning?: string;
}

/** Returns all seed nodes plus permanently committed/overridden nodes (dynamic wins on ID clash). */
export function getAllWorldNodes(
  pack: WorldPack,
  state?: Pick<GameStateSnapshot, 'dynamicNodes'>,
): WorldNode[] {
  const dynamic = state?.dynamicNodes ?? [];
  if (dynamic.length === 0) return pack.nodes;
  const dynamicById = new Map<string, WorldNode>();
  for (const n of dynamic) dynamicById.set(n.id, n);

  const seen = new Set<string>();
  const out: WorldNode[] = [];
  for (const n of pack.nodes) {
    seen.add(n.id);
    out.push(dynamicById.get(n.id) ?? n);
  }
  for (const n of dynamic) {
    if (seen.has(n.id)) continue;
    seen.add(n.id);
    out.push(n);
  }
  return out;
}

export function findWorldNode(
  pack: WorldPack,
  state: Pick<GameStateSnapshot, 'dynamicNodes' | 'resolvedExitTargets'> | undefined,
  nodeId: string,
): WorldNode | undefined {
  const raw = getAllWorldNodes(pack, state).find((n) => n.id === nodeId);
  if (!raw) return undefined;
  const resolvedSet = new Set(state?.resolvedExitTargets ?? []);
  const exits: NodeExit[] = raw.exits.map((ex) =>
    ex.uncharted && resolvedSet.has(ex.toNodeId) ? { ...ex, uncharted: false } : ex,
  );
  return { ...raw, exits };
}

export function isExitCharted(
  exit: NodeExit,
  state: Pick<GameStateSnapshot, 'dynamicNodes' | 'resolvedExitTargets'>,
  pack: WorldPack,
): boolean {
  if (!exit.uncharted) return true;
  if ((state.resolvedExitTargets ?? []).includes(exit.toNodeId)) return true;
  return getAllWorldNodes(pack, state).some((n) => n.id === exit.toNodeId);
}

export function normalizeLocationName(name: string): string {
  return name.replace(/\s*\(Uncharted\)\s*$/i, '').trim().toLowerCase();
}

export function slugifyNodeId(name: string): string {
  const slug = normalizeLocationName(name)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return slug || 'location';
}

function makeUniqueNodeId(baseName: string, usedIds: Set<string>): string {
  const root = `node_${slugifyNodeId(baseName)}`;
  if (!usedIds.has(root)) return root;
  let i = 2;
  while (usedIds.has(`${root}_${i}`)) i++;
  return `${root}_${i}`;
}

function upsertDynamicNode(dynamicNodes: WorldNode[], node: WorldNode): WorldNode[] {
  const idx = dynamicNodes.findIndex((n) => n.id === node.id);
  if (idx === -1) return [...dynamicNodes, node];
  return dynamicNodes.map((n, i) => (i === idx ? node : n));
}

function addExitIfMissing(node: WorldNode, exit: NodeExit): { node: WorldNode; added: boolean } {
  const normLabel = normalizeLocationName(exit.label);
  const existingIdx = node.exits.findIndex(
    (e) => e.toNodeId === exit.toNodeId || normalizeLocationName(e.label) === normLabel,
  );
  if (existingIdx !== -1) {
    const existing = node.exits[existingIdx];
    // Promote an uncharted exit to charted if caller provides a charted exit.
    if (existing.uncharted && !exit.uncharted) {
      const nextExits = node.exits.map((e, i) =>
        i === existingIdx ? { ...e, toNodeId: exit.toNodeId, uncharted: false, rumorHook: exit.rumorHook ?? e.rumorHook } : e,
      );
      return { node: { ...node, exits: nextExits }, added: false };
    }
    return { node, added: false };
  }
  return { node: { ...node, exits: [...node.exits, exit] }, added: true };
}

/**
 * Adds a newly discovered location either as a tappable uncharted exit (`rumor`)
 * or as a persistent charted WorldNode the party enters immediately (`enter`).
 */
export function applyDiscoverLocation(
  state: GameStateSnapshot,
  pack: WorldPack,
  input: DiscoverLocationInput,
): DiscoverLocationResult {
  const cleanName = input.name.replace(/\s*\(Uncharted\)\s*$/i, '').trim();
  const requestedMode: 'rumor' | 'enter' = input.mode === 'enter' ? 'enter' : 'rumor';
  if (!cleanName) {
    return {
      state,
      nodeName: '',
      mode: requestedMode,
      note: 'Skipped empty location',
      warning: 'Skipped discover_location (empty name)',
    };
  }

  const fromNodeId = input.fromNodeId ?? state.currentNodeId;
  const fromNodeRaw = getAllWorldNodes(pack, state).find((n) => n.id === fromNodeId);
  if (!fromNodeRaw) {
    return {
      state,
      nodeName: cleanName,
      mode: requestedMode,
      note: 'Skipped location (missing current scene)',
      warning: `Skipped discover_location "${cleanName}" (origin node missing)`,
    };
  }

  const effectiveMode: 'rumor' | 'enter' =
    requestedMode === 'enter' && state.combat?.active ? 'rumor' : requestedMode;
  const combatDowngradeWarning =
    requestedMode === 'enter' && state.combat?.active
      ? `Added "${cleanName}" as a path (cannot enter during active combat)`
      : undefined;

  const travelMinutes = Math.max(5, Math.min(1440, Math.round(input.travelMinutes ?? 15)));
  const normName = normalizeLocationName(cleanName);
  const allNodes = getAllWorldNodes(pack, state);
  const existingNode = allNodes.find((n) => normalizeLocationName(n.name) === normName);

  let dynamicNodes = [...(state.dynamicNodes ?? [])];
  let resolvedExitTargets = [...(state.resolvedExitTargets ?? [])];
  let visitedNodeIds = [...state.visitedNodeIds];
  let currentNodeId = state.currentNodeId;

  if (existingNode) {
    if (existingNode.id === fromNodeRaw.id) {
      return {
        state,
        nodeId: existingNode.id,
        nodeName: existingNode.name,
        mode: effectiveMode,
        alreadyHere: true,
        alreadyExisted: true,
        note: `Already at ${existingNode.name}`,
        warning: combatDowngradeWarning,
      };
    }

    const exitRes = addExitIfMissing(fromNodeRaw, {
      toNodeId: existingNode.id,
      label: existingNode.name,
      travelMinutes,
      uncharted: false,
    });
    if (exitRes.added || exitRes.node !== fromNodeRaw) {
      dynamicNodes = upsertDynamicNode(dynamicNodes, exitRes.node);
    }
    if (!resolvedExitTargets.includes(existingNode.id)) {
      resolvedExitTargets.push(existingNode.id);
    }

    let entered = false;
    if (effectiveMode === 'enter') {
      currentNodeId = existingNode.id;
      if (!visitedNodeIds.includes(existingNode.id)) {
        visitedNodeIds.push(existingNode.id);
      }
      entered = true;
    }

    return {
      state: {
        ...state,
        dynamicNodes,
        resolvedExitTargets,
        visitedNodeIds,
        currentNodeId,
      },
      nodeId: existingNode.id,
      nodeName: existingNode.name,
      mode: effectiveMode,
      alreadyExisted: true,
      entered,
      exitAdded: exitRes.added,
      note: entered
        ? `Entered ${existingNode.name}`
        : exitRes.added
          ? `Path linked: ${existingNode.name}`
          : `${existingNode.name} already on map`,
      warning: combatDowngradeWarning,
    };
  }

  // Reuse matching uncharted exit target ID if present on current node
  const matchingExit = fromNodeRaw.exits.find((e) => normalizeLocationName(e.label) === normName);
  const usedIds = new Set<string>([
    ...allNodes.map((n) => n.id),
    ...allNodes.flatMap((n) => n.exits.map((e) => e.toNodeId)),
  ]);
  const targetNodeId = matchingExit?.toNodeId ?? makeUniqueNodeId(cleanName, usedIds);
  const rumorHook = input.rumorHook?.trim() || input.description?.trim().slice(0, 180) || undefined;

  if (effectiveMode === 'rumor') {
    const exitRes = addExitIfMissing(fromNodeRaw, {
      toNodeId: targetNodeId,
      label: cleanName,
      travelMinutes,
      uncharted: true,
      rumorHook,
    });
    if (exitRes.added) {
      dynamicNodes = upsertDynamicNode(dynamicNodes, exitRes.node);
    }
    return {
      state: {
        ...state,
        dynamicNodes,
      },
      nodeId: targetNodeId,
      nodeName: cleanName,
      mode: 'rumor',
      exitAdded: exitRes.added,
      note: exitRes.added
        ? `Path charted: ${cleanName}`
        : `${cleanName} already listed`,
      warning: combatDowngradeWarning,
    };
  }

  // mode === 'enter': create persistent WorldNode immediately and link both directions
  const newNode: WorldNode = {
    id: targetNodeId,
    name: cleanName,
    region: input.region?.trim() || fromNodeRaw.region || 'Discovered Reach',
    description:
      input.description?.trim() ||
      rumorHook ||
      `A newly discovered location beyond ${fromNodeRaw.name}.`,
    safeZone: input.safeZone ?? true,
    nodeType: input.nodeType ?? 'field',
    exits: [
      {
        toNodeId: fromNodeRaw.id,
        label: fromNodeRaw.name,
        travelMinutes,
      },
    ],
    ambientNpcs: (input.ambientNpcs ?? [])
      .filter((npc) => npc.name.trim())
      .slice(0, 4)
      .map((npc, idx) => ({
        id: `amb_${targetNodeId}_${idx + 1}`,
        name: npc.name.trim(),
        blurb: npc.blurb.trim() || 'Local figure',
        profile: npc.profile ? { ...npc.profile } : undefined,
        dialogueFlag: `met_${targetNodeId}_${idx + 1}`,
        dialogueLine: npc.dialogueLine?.trim() || undefined,
      })),
    hasShop: input.hasShop,
    hasBountyBoard: input.hasBountyBoard,
    innCost: input.innCost,
    encounterTable: [],
  };

  const exitRes = addExitIfMissing(fromNodeRaw, {
    toNodeId: targetNodeId,
    label: cleanName,
    travelMinutes,
    uncharted: false,
  });
  dynamicNodes = upsertDynamicNode(dynamicNodes, exitRes.node);
  dynamicNodes = upsertDynamicNode(dynamicNodes, newNode);
  if (!resolvedExitTargets.includes(targetNodeId)) {
    resolvedExitTargets.push(targetNodeId);
  }
  if (!visitedNodeIds.includes(targetNodeId)) {
    visitedNodeIds.push(targetNodeId);
  }
  currentNodeId = targetNodeId;

  return {
    state: {
      ...state,
      dynamicNodes,
      resolvedExitTargets,
      visitedNodeIds,
      currentNodeId,
    },
    nodeId: targetNodeId,
    nodeName: cleanName,
    mode: 'enter',
    entered: true,
    exitAdded: exitRes.added,
    note: `Discovered & entered: ${cleanName}`,
  };
}
