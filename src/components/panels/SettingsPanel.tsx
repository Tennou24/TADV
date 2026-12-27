import {
  Activity,
  DatabaseBackup,
  Dices,
  FileJson,
  Globe2,
  Home,
  ImagePlus,
  KeyRound,
  LayoutTemplate,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  UsersRound,
} from 'lucide-react';
import { getAllWorldNodes } from '../../engine';
import { cn } from '../../lib/utils';
import { Entity } from '../../types/game';
import { BackupsPanel } from '../BackupsPanel';
import { LlmSettingsPanels } from '../LlmSettingsPanels';
import { PortraitFrame } from '../PortraitFrame';
import { ActionButton, Badge } from '../ui/AppUI';
import { PanelCard, PanelSectionTitle, PanelTabs } from './PanelShared';
import { DrawerProps } from './types';

const sections = [
  { id: 'general' as const, label: 'General', icon: SlidersHorizontal },
  { id: 'apis' as const, label: 'Narrator', icon: KeyRound },
  { id: 'image_gen' as const, label: 'Image Gen', icon: ImagePlus },
  { id: 'prompts' as const, label: 'Prompts', icon: FileJson },
  { id: 'schema' as const, label: 'Schema', icon: LayoutTemplate },
  { id: 'usage' as const, label: 'Usage', icon: Activity },
  { id: 'backups' as const, label: 'Data', icon: DatabaseBackup },
];

export function SettingsPanel(props: DrawerProps) {
  const { state, dispatch, isLandingSettings } = props;
  const allAmbient = isLandingSettings ? [] : getAllWorldNodes(props.pack, state).flatMap((node) => node.ambientNpcs);
  const visibleSections = isLandingSettings
    ? sections.filter((s) => s.id !== 'backups')
    : sections;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {visibleSections.map(({ id, label, icon: Icon }) => (
          <button
            type="button"
            key={id}
            onClick={() => props.onChangeSettingsSection(id)}
            aria-pressed={props.settingsSection === id}
            className={cn(
              'pressable flex min-h-14 flex-col items-center justify-center gap-1.5 rounded-xl border text-[11px] font-bold',
              props.settingsSection === id
                ? 'border-amber-200/30 bg-amber-200/[0.09] text-amber-100'
                : 'border-white/[0.07] bg-black/20 text-slate-400',
            )}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>

      {props.settingsSection === 'backups' ? (
        <BackupsPanel
          state={state}
          dispatch={dispatch}
          llmSettings={props.llmSettings}
          onUpdateLlmSettings={props.onUpdateLlmSettings}
          rollingBackups={props.rollingBackups}
          savedCopies={props.savedCopies}
          onExportZip={props.onExportZip}
          onImportZip={props.onImportZip}
          onSaveManualCopy={props.onSaveManualCopy}
          onRestoreBackup={props.onRestoreBackup}
        />
      ) : props.settingsSection !== 'general' ? (
        <div>
          {props.settingsSection !== 'apis' && props.settingsSection !== 'image_gen' && (
            <div className="mb-3 rounded-xl border border-indigo-300/15 bg-indigo-300/[0.04] px-3 py-2 text-[11px] leading-4 text-indigo-200/75">
              <strong className="font-bold">Advanced workspace.</strong> Prompt, schema, and routing changes affect future AI calls without altering saved Worlds.
            </div>
          )}
          <LlmSettingsPanels
            section={props.settingsSection}
            state={state}
            pack={props.pack}
            dispatch={dispatch}
            llmSettings={props.llmSettings}
            onUpdateLlmSettings={props.onUpdateLlmSettings}
            onResetAllTimeUsage={props.onResetAllTimeUsage}
            inspectorLogs={props.inspectorLogs}
            onClearInspectorLogs={props.onClearInspectorLogs}
            onInspectRecord={props.onInspectRecord}
            onTestProfile={props.onTestProfile}
            onRequestCompact={props.onRequestCompact}
            llmBusy={props.llmBusy}
          />
        </div>
      ) : (
        <>
          {!isLandingSettings && (
            <PanelCard className="border-amber-200/15">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-200/[0.08] text-amber-200">
                  <Globe2 size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">Current world</div>
                  <div className="truncate text-sm font-bold text-slate-100">{state.campaignName}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">Day {state.clock.day} · Turn {state.turnCount}</div>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {props.onReturnHome && (
                  <ActionButton onClick={props.onReturnHome}>
                    <Home size={14} />Home
                  </ActionButton>
                )}
                <ActionButton onClick={props.onOpenCampaigns}>Manage Worlds</ActionButton>
              </div>
            </PanelCard>
          )}

          <PanelCard>
            <PanelSectionTitle title="Reading & motion" detail="These preferences apply across all Worlds on this device." />
            <div className="space-y-4">
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-200">Story text size</div>
                <PanelTabs
                  value={props.textScale}
                  onChange={props.onTextScaleChange}
                  options={[
                    { id: 'small', label: 'Compact' },
                    { id: 'normal', label: 'Comfortable' },
                    { id: 'large', label: 'Large' },
                  ]}
                />
              </div>
              <div className="flex min-h-11 items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-200">Reduce motion</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">Minimize story and battle animations</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label="Reduce motion"
                  aria-checked={props.reduceMotion}
                  onClick={() => props.onReduceMotionChange(!props.reduceMotion)}
                  className={cn(
                    'pressable relative h-7 w-12 rounded-full border transition',
                    props.reduceMotion ? 'border-emerald-300/30 bg-emerald-400/25' : 'border-white/10 bg-black/30',
                  )}
                >
                  <span className={cn('absolute top-1 h-4.5 w-4.5 rounded-full bg-white transition-all', props.reduceMotion ? 'left-6.5' : 'left-1')} />
                </button>
              </div>
            </div>
          </PanelCard>

          {!isLandingSettings && (
            <>
              <PanelCard>
                <PanelSectionTitle title="Play presentation" />
                <div className="space-y-4">
                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-200">Dialogue presentation</div>
                    <PanelTabs
                      value={state.uiPrefs.speechStyle}
                      onChange={(speechStyle) => dispatch({ type: 'SET_UI_PREFS', patch: { speechStyle } })}
                      options={[
                        { id: 'inline_tag', label: 'Inline name tags' },
                        { id: 'avatar_bubble', label: 'Portrait bubbles' },
                      ]}
                    />
                  </div>
                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-200">Combat presentation</div>
                    <PanelTabs
                      value={state.uiPrefs.battleViewMode}
                      onChange={(battleViewMode) => dispatch({ type: 'SET_UI_PREFS', patch: { battleViewMode } })}
                      options={[
                        { id: 'stage', label: 'Cinematic stage' },
                        { id: 'feed', label: 'Classic feed' },
                      ]}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-200">Automatic dice rolls</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">Also fast-forwards combat sequences</div>
                    </div>
                    <ActionButton variant={state.autoRoll ? 'primary' : 'secondary'} onClick={() => dispatch({ type: 'SET_AUTO_ROLL', enabled: !state.autoRoll })}>
                      <Dices size={14} />{state.autoRoll ? 'Auto on' : 'Tap to roll'}
                    </ActionButton>
                  </div>
                </div>
              </PanelCard>

              <PanelCard>
                <PanelSectionTitle title="Portrait vault" detail="Upload or generate character art once, then reuse it across Worlds." />
                <PortraitGroup title="Party & companions" icon={<UsersRound size={12} />} entities={Object.values(state.entities).filter((entity) => !entity.isEnemy)} props={props} />
                <PortraitGroup title="Enemies" icon={<Sparkles size={12} />} entities={props.pack.mobs.map((mob) => ({ ...mob, isEnemy: true }))} props={props} />
                {allAmbient.length > 0 && (
                  <div className="mt-4">
                    <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold text-slate-500">
                      <Settings2 size={12} />Scene NPCs
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {allAmbient.map((npc) => {
                        const entity = { id: npc.id, name: npc.name, role: 'NPC' as const, monogram: npc.name.slice(0, 1), accentColor: '#94a3b8' };
                        return (
                          <button
                            type="button"
                            key={npc.id}
                            onClick={() => props.onOpenPortrait({ targetKind: 'ambient', targetId: npc.id, ...entity })}
                            className="pressable rounded-xl border border-white/[0.07] bg-black/20 p-1.5"
                          >
                            <PortraitFrame entity={entity} overrides={state.portraitOverrides} variant="stage" />
                            <div className="mt-1.5 truncate text-[10px] font-bold text-slate-300">{npc.name}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </PanelCard>
            </>
          )}
        </>
      )}
    </div>
  );
}

type PortraitEntity = Pick<Entity, 'id' | 'name' | 'role' | 'monogram' | 'accentColor' | 'portraitId' | 'portraitFit' | 'isEnemy'>;

function PortraitGroup({ title, icon, entities, props }: { title: string; icon: React.ReactNode; entities: PortraitEntity[]; props: DrawerProps }) {
  if (!entities.length) return null;
  return (
    <div className="mb-4">
      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold text-slate-500">
        {icon}{title}<Badge className="ml-auto">{entities.length}</Badge>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {entities.map((entity) => (
          <button
            type="button"
            key={entity.id}
            onClick={() =>
              props.onOpenPortrait({
                targetKind: entity.isEnemy ? 'mob' : 'entity',
                targetId: entity.id,
                name: entity.name,
                role: entity.role,
                monogram: entity.monogram,
                accentColor: entity.accentColor,
                portraitId: entity.portraitId,
                portraitFit: entity.portraitFit,
                isEnemy: entity.isEnemy,
              })
            }
            className="pressable rounded-xl border border-white/[0.07] bg-black/20 p-1.5"
          >
            <PortraitFrame entity={entity} overrides={props.state.portraitOverrides} variant="stage" />
            <div className="mt-1.5 truncate text-[10px] font-bold text-slate-300">{entity.name}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
