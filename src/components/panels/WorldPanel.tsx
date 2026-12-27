import { useEffect, useState } from 'react';
import { ArrowRight, Clock3, Compass, LockKeyhole, MapPin, Mountain, ShieldCheck } from 'lucide-react';
import { findWorldNode, getAllWorldNodes, isExitCharted } from '../../engine';
import { cn } from '../../lib/utils';
import { ActionButton, Badge } from '../ui/AppUI';
import { CodexPanel } from '../CodexPanel';
import { PanelCard, PanelSectionTitle, PanelTabs } from './PanelShared';
import { DrawerProps } from './types';

export function WorldPanel(props: DrawerProps) {
  const [section, setSection] = useState<'map' | 'codex'>(props.tab === 'codex' ? 'codex' : 'map');
  const { state, pack } = props;
  const node = findWorldNode(pack, state, state.currentNodeId);
  const allNodes = getAllWorldNodes(pack, state);
  useEffect(() => setSection(props.tab === 'codex' ? 'codex' : 'map'), [props.tab, props.codexPrefill]);

  return (
    <div>
      <PanelTabs value={section} onChange={setSection} options={[{ id: 'map', label: 'World & clock' }, { id: 'codex', label: 'Living Codex' }]} />
      {section === 'codex' ? (
        <CodexPanel state={state} pack={pack} dispatch={props.dispatch} prefill={props.codexPrefill} onClearPrefill={props.onClearCodexPrefill} onTravelExit={props.onTravelExit} onFastTravel={props.onFastTravel} />
      ) : (
        <div className="space-y-4">
          <PanelCard>
            <div className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl border border-amber-200/15 bg-amber-200/[0.06] text-amber-200"><Clock3 size={19} /></span><div><div className="text-[9px] font-extrabold uppercase tracking-widest text-slate-600">In-world time</div><div className="mt-0.5 font-serif text-xl text-slate-100">Day {state.clock.day} · {String(state.clock.hour).padStart(2, '0')}:{String(state.clock.minute).padStart(2, '0')}</div></div></div>
            <div className="mt-3 grid grid-cols-3 gap-2"><ActionButton disabled={Boolean(state.combat?.active)} onClick={() => props.dispatch({ type: 'WAIT_MINUTES', minutes: 60 })}>+1 hour</ActionButton><ActionButton disabled={Boolean(state.combat?.active)} onClick={() => props.dispatch({ type: 'WAIT_MINUTES', minutes: 360 })}>+6 hours</ActionButton><ActionButton disabled={Boolean(state.combat?.active)} onClick={() => props.dispatch({ type: 'WAIT_MINUTES', minutes: 1440 })}>+1 day</ActionButton></div>
            <p className="mt-2 text-[9px] leading-4 text-slate-600">Waiting advances cooldowns, statuses, shops, and daily contracts. Combat must end first.</p>
          </PanelCard>

          {node && <PanelCard className="border-amber-200/15 bg-amber-200/[0.025]">
            <div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-200/[0.07] text-amber-200"><MapPin size={17} /></span><div className="min-w-0 flex-1"><div className="text-[9px] font-extrabold uppercase tracking-widest text-amber-200/50">Current location</div><h3 className="mt-0.5 font-serif text-xl text-white">{node.name}</h3><p className="mt-1 text-[10px] text-slate-500">{node.region}</p></div><Badge tone={node.safeZone ? 'gold' : 'red'}>{node.safeZone ? <ShieldCheck size={9} /> : <Mountain size={9} />}{node.safeZone ? 'Safe' : 'Danger'}</Badge></div>
            <p className="mt-3 font-serif text-[14px] leading-6 text-slate-400">{node.description}</p>
            {node.exits.length > 0 && <div className="mt-4 space-y-2"><PanelSectionTitle title="Paths from here" />{node.exits.map((exit) => {
              const destination = allNodes.find((candidate) => candidate.id === exit.toNodeId);
              const charted = isExitCharted(exit, state, pack);
              return <button type="button" key={exit.toNodeId} disabled={Boolean(state.combat?.active)} onClick={() => props.onTravelExit(exit)} className="pressable flex min-h-12 w-full items-center gap-3 rounded-xl border border-white/[0.07] bg-black/20 px-3 text-left disabled:opacity-40"><span className="min-w-0 flex-1"><span className={cn('block truncate text-xs font-bold', charted ? 'text-slate-200' : 'text-violet-200')}>{destination?.name ?? exit.label}</span><span className="mt-0.5 block text-[9px] text-slate-600">{charted ? `${exit.travelMinutes} minutes` : exit.rumorHook ?? 'Uncharted path'}</span></span>{charted ? <ArrowRight size={15} className="text-amber-200/60" /> : <Compass size={15} className="text-violet-300" />}</button>;
            })}</div>}
          </PanelCard>}

          <PanelCard>
            <PanelSectionTitle title="Known world" detail={`${state.visitedNodeIds.length} visited · ${allNodes.length} discovered`} />
            <div className="space-y-2">{allNodes.map((worldNode) => {
              const current = worldNode.id === state.currentNodeId;
              const visited = state.visitedNodeIds.includes(worldNode.id);
              const dynamic = state.dynamicNodes.some((candidate) => candidate.id === worldNode.id);
              if (visited && !current && props.onFastTravel) {
                return (
                  <button
                    type="button"
                    key={worldNode.id}
                    disabled={Boolean(state.combat?.active)}
                    onClick={() => props.onFastTravel?.(worldNode.id)}
                    className="pressable flex w-full items-center gap-3 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2.5 text-left transition hover:border-amber-200/25 disabled:opacity-40"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-amber-200/80"><MapPin size={14} /></span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-slate-200">{worldNode.name}</div>
                      <div className="mt-0.5 truncate text-[9px] text-slate-500">{worldNode.region}{dynamic ? ' · Expanded' : ''}</div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-amber-200/80">Travel<ArrowRight size={13} /></span>
                  </button>
                );
              }
              return <div key={worldNode.id} className={cn('flex items-center gap-3 rounded-xl border px-3 py-2.5', current ? 'border-amber-200/20 bg-amber-200/[0.05]' : 'border-white/[0.055] bg-black/15')}><span className={cn('flex h-8 w-8 items-center justify-center rounded-lg', visited ? 'bg-white/[0.05] text-slate-400' : 'bg-black/20 text-slate-700')}>{visited ? <MapPin size={14} /> : <LockKeyhole size={13} />}</span><div className="min-w-0 flex-1"><div className="truncate text-xs font-bold text-slate-300">{worldNode.name}</div><div className="mt-0.5 truncate text-[9px] text-slate-600">{worldNode.region}{dynamic ? ' · Expanded' : ''}</div></div>{current ? <Badge tone="gold">Here</Badge> : !visited ? <span className="text-[9px] text-slate-700">Unvisited</span> : null}</div>;
            })}</div>
          </PanelCard>
          <p className="pb-2 text-center font-mono text-[9px] text-slate-700">World seed {state.rngSeed}</p>
        </div>
      )}
    </div>
  );
}
