import { ChangeEvent, useRef, useState } from 'react';
import { GameAction } from '../engine';
import { SavedCampaignRecord } from '../store/db';
import { AutoBackupEntry, GameState } from '../types/game';
import { LlmGlobalSettings } from '../types/llm';
import { ConfirmDialog } from './ui/AppUI';

interface BackupsPanelProps {
  state: GameState;
  dispatch: (action: GameAction) => void;
  llmSettings: LlmGlobalSettings;
  onUpdateLlmSettings: (updater: (prev: LlmGlobalSettings) => LlmGlobalSettings) => void;
  rollingBackups: AutoBackupEntry[];
  savedCopies: SavedCampaignRecord[];
  onExportZip: (opts: { includeProfiles: boolean; stripApiKeys: boolean }) => Promise<string>;
  onImportZip: (file: File) => Promise<{ ok: boolean; message: string }>;
  onSaveManualCopy: (label?: string) => Promise<string>;
  onRestoreBackup: (snap: GameState | AutoBackupEntry['state']) => void;
}

export function BackupsPanel({
  state,
  dispatch,
  llmSettings,
  onUpdateLlmSettings,
  rollingBackups,
  savedCopies,
  onExportZip,
  onImportZip,
  onSaveManualCopy,
  onRestoreBackup,
}: BackupsPanelProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [includeProfiles, setIncludeProfiles] = useState(true);
  const [stripApiKeys, setStripApiKeys] = useState(true); // ON by default per design.md
  const [copyLabel, setCopyLabel] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<{ label: string; snapshot: GameState | AutoBackupEntry['state'] } | null>(null);

  async function handleExport() {
    setBusy(true);
    setStatusMsg(null);
    try {
      const msg = await onExportZip({ includeProfiles, stripApiKeys });
      setStatusMsg({ ok: true, text: msg });
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : 'Export failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setStatusMsg(null);
    const res = await onImportZip(file);
    setStatusMsg({ ok: res.ok, text: res.message });
    setBusy(false);
  }

  async function handleSaveCopy() {
    const msg = await onSaveManualCopy(copyLabel);
    setCopyLabel('');
    setStatusMsg({ ok: true, text: msg });
  }

  return (
    <>
    <div className="space-y-3 text-xs">
      {/* .zip Export / Import */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            Portable .zip Export &amp; Import
          </div>
          <p className="mt-0.5 text-[10px] text-slate-400">
            Bundles <code>campaign.json</code> + <code>ruleset.json</code> + <code>portraits/*.webp</code> + optional API profiles.
          </p>
        </div>

        <div className="space-y-1.5 text-[11px] text-slate-200">
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span>Include API Profiles</span>
            <input
              type="checkbox"
              checked={includeProfiles}
              onChange={(e) => setIncludeProfiles(e.target.checked)}
              className="accent-amber-500 h-4 w-4"
            />
          </label>
          {includeProfiles && (
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <div>
                <span>Strip API Keys (Safe Share)</span>
                <span className="ml-1 rounded bg-emerald-500/20 px-1.5 py-px text-[9px] text-emerald-300">
                  ON by default
                </span>
              </div>
              <input
                type="checkbox"
                checked={stripApiKeys}
                onChange={(e) => setStripApiKeys(e.target.checked)}
                className="accent-emerald-500 h-4 w-4"
              />
            </label>
          )}
        </div>

        <input ref={fileRef} type="file" accept=".zip,application/zip" onChange={handleImport} className="hidden" />
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleExport()}
            className="flex-1 rounded-xl bg-amber-500 py-2 font-bold text-slate-950 disabled:opacity-40"
          >
            Export .zip
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => fileRef.current?.click()}
            className="flex-1 rounded-xl border border-slate-600 bg-slate-800 py-2 font-semibold text-slate-100 disabled:opacity-40"
          >
            Import .zip
          </button>
        </div>

        {statusMsg && (
          <div
            className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
              statusMsg.ok
                ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200'
                : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
            }`}
          >
            {statusMsg.text}
          </div>
        )}
      </div>

      {/* Manual Save Copy & Rolling Auto-Backup */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Save Copies &amp; Auto-Backup
          </div>
          <label className="flex items-center gap-1.5 text-[10px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={llmSettings.rollingAutoBackupEnabled}
              onChange={(e) =>
                onUpdateLlmSettings((prev) => ({
                  ...prev,
                  rollingAutoBackupEnabled: e.target.checked,
                }))
              }
              className="accent-emerald-500"
            />
            Rolling snapshots
          </label>
        </div>

        <div className="flex gap-1.5">
          <input
            value={copyLabel}
            onChange={(e) => setCopyLabel(e.target.value)}
            placeholder="Manual copy name (optional)"
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-white"
          />
          <button
            type="button"
            onClick={() => void handleSaveCopy()}
            className="shrink-0 rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-bold text-slate-950"
          >
            Save Copy
          </button>
        </div>

        {rollingBackups.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold text-slate-400">
              Rolling Snapshots ({rollingBackups.length})
            </div>
            {rollingBackups.map((bak) => (
              <div
                key={bak.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-[10px]"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium text-white">{bak.label}</div>
                  <div className="text-slate-400">
                    Day {bak.day} · {new Date(bak.createdAt).toLocaleTimeString()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingRestore({ label: bak.label, snapshot: bak.state })}
                  className="shrink-0 rounded bg-slate-800 px-2 py-1 text-amber-200 hover:bg-slate-700"
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}

        {savedCopies.filter((c) => c.campaignId !== state.campaignId).length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold text-slate-400">Manual Copies</div>
            {savedCopies
              .filter((c) => c.campaignId !== state.campaignId)
              .slice(0, 5)
              .map((copy) => (
                <div
                  key={copy.campaignId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-[10px]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-white">{copy.name}</div>
                    <div className="text-slate-400">
                      Day {copy.state.clock.day} · {new Date(copy.updatedAt).toLocaleDateString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingRestore({ label: copy.name, snapshot: copy.state })}
                    className="shrink-0 rounded bg-slate-800 px-2 py-1 text-sky-200 hover:bg-slate-700"
                  >
                    Restore
                  </button>
                </div>
              ))}
          </div>
        )}

        <div className="text-[9px] text-slate-500">
          Snapshots stay on this device. Export a portable <code>.zip</code> bundle for off-device backups or sharing.
        </div>
      </div>

      {/* God Mode Quick-Edit */}
      <div className="rounded-2xl border border-rose-500/25 bg-rose-950/15 p-3 space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
          Manual God Mode (Quick Fixes)
        </div>
        {state.combat?.active && (
          <div className="text-[10px] text-rose-300/80">
            Disabled while combat is active.
          </div>
        )}
        <div className="grid grid-cols-3 gap-1.5 text-[11px]">
          <button
            type="button"
            disabled={Boolean(state.combat?.active)}
            onClick={() => dispatch({ type: 'GOD_MODE_PATCH', goldDelta: 100 })}
            className="rounded-lg border border-amber-500/40 bg-amber-500/15 py-1.5 font-semibold text-amber-200 disabled:opacity-40"
          >
            +100g
          </button>
          <button
            type="button"
            disabled={Boolean(state.combat?.active)}
            onClick={() => dispatch({ type: 'GOD_MODE_PATCH', healPartyFull: true })}
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 py-1.5 font-semibold text-emerald-200 disabled:opacity-40"
          >
            Full Heal/MP
          </button>
          <button
            type="button"
            disabled={Boolean(state.combat?.active)}
            onClick={() => dispatch({ type: 'GOD_MODE_PATCH', advanceHours: 6 })}
            className="rounded-lg border border-sky-500/40 bg-sky-500/15 py-1.5 font-semibold text-sky-200 disabled:opacity-40"
          >
            +6 Hours
          </button>
        </div>
      </div>
    </div>
    {pendingRestore && <ConfirmDialog title={`Restore “${pendingRestore.label}”?`} description="This replaces the current campaign’s progress with the selected snapshot. The existing rolling backups and other saved adventures are preserved." confirmLabel="Restore snapshot" danger onClose={() => setPendingRestore(null)} onConfirm={() => { onRestoreBackup(pendingRestore.snapshot); setStatusMsg({ ok: true, text: `Restored “${pendingRestore.label}”.` }); }} />}
    </>
  );
}
