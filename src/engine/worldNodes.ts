import { GameStateSnapshot, NodeExit, WorldNode, WorldPack } from '../types/game';

/** Returns all seed nodes plus any permanently committed Fog-of-War expanded nodes. */
export function getAllWorldNodes(
  pack: WorldPack,
  state?: Pick<GameStateSnapshot, 'dynamicNodes'>,
): WorldNode[] {
  const dynamic = state?.dynamicNodes ?? [];
  if (dynamic.length === 0) return pack.nodes;
  const seen = new Set<string>();
  const out: WorldNode[] = [];
  for (const n of [...pack.nodes, ...dynamic]) {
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
