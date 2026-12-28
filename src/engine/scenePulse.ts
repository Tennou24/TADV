import { getSceneProfile } from '../data/sceneProfiles';
import {
  DateVibe,
  SceneBeatAction,
  SceneProfile,
  SceneProfileId,
  ScenePulseState,
} from '../types/lifeSim';

export function clampBar(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(100, Math.round(val)));
}

export function deriveScenePhase(progress: number, completed: boolean): 0 | 1 | 2 | 3 | 4 {
  if (completed || progress >= 95) return 4;
  if (progress >= 70) return 3;
  if (progress >= 45) return 2;
  if (progress >= 20) return 1;
  return 0;
}

/** Anti-repetition diminishing returns: 1.0 → 0.6 → 0.3 for consecutive/recent repeats. */
export function getRepeatMultiplier(lastActions: string[], actionId: string): 1 | 0.6 | 0.3 {
  const recent = lastActions.slice(-4);
  const count = recent.filter((id) => id === actionId).length;
  if (count <= 0) return 1;
  if (count === 1) return 0.6;
  return 0.3;
}

export function createScenePulseState(
  profileId: SceneProfileId,
  entityIds: string[],
  venueNodeId: string,
  initialEnergy: number,
): ScenePulseState {
  const profile = getSceneProfile(profileId);
  const progress = clampBar(profile.initialBars.progress);
  return {
    profileId,
    entityIds: [...entityIds],
    venueNodeId,
    progress,
    comfort: clampBar(profile.initialBars.comfort),
    intensity: clampBar(profile.initialBars.intensity),
    energy: clampBar(initialEnergy),
    phase: deriveScenePhase(progress, false),
    beatCount: 0,
    lastActions: [],
    completed: false,
  };
}

/** Deterministically maps freeform player text to the best-matching action cue (text never hacks gauges). */
export function matchSceneCue(profile: SceneProfile, freeformText: string): SceneBeatAction {
  const norm = freeformText.trim().toLowerCase();
  let bestAction = profile.actions[0];
  let bestHits = 0;

  if (norm) {
    for (const action of profile.actions) {
      let hits = 0;
      for (const kw of action.cueKeywords) {
        const escaped = kw.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (new RegExp(`\\b${escaped}\\b`, 'i').test(norm)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestAction = action;
      }
    }
  }
  if (bestHits === 0) {
    return {
      id: 'neutral_beat',
      label: 'Stay in the moment',
      hint: 'Neutral beat (no matching cue)',
      progressDelta: 6,
      comfortDelta: 0,
      intensityDelta: 0,
      energyDelta: -1,
      cueKeywords: [],
    };
  }
  return bestAction;
}

function scalePositive(delta: number, mult: number): number {
  if (delta <= 0) return delta;
  return Math.round(delta * mult);
}

export function scoreSceneVibe(pulse: ScenePulseState): DateVibe {
  const isRepair = pulse.profileId === 'repair';
  const score = isRepair
    ? pulse.progress * 0.45 + pulse.comfort * 0.4 + (100 - pulse.intensity) * 0.15
    : pulse.progress * 0.35 + pulse.comfort * 0.4 + pulse.intensity * 0.25;

  if (score >= 76) return 'unforgettable';
  if (score >= 58) return 'great';
  if (score >= 38) return 'nice';
  return 'awkward';
}

export interface SceneBeatOutcome {
  pulse: ScenePulseState;
  action: SceneBeatAction;
  repeatMult: 1 | 0.6 | 0.3;
  summary: string;
}

export function applySceneBeat(
  pulse: ScenePulseState,
  profile: SceneProfile,
  input: { actionId?: string; freeformText?: string },
): SceneBeatOutcome {
  if (pulse.completed) {
    const fallback = profile.actions[profile.actions.length - 1];
    return {
      pulse,
      action: fallback,
      repeatMult: 1,
      summary: `${profile.title} is already ready to finish.`,
    };
  }

  const resolvedAction =
    (input.actionId ? profile.actions.find((a) => a.id === input.actionId) : undefined) ??
    matchSceneCue(profile, input.freeformText ?? '');

  const repeatMult = resolvedAction.isWrap ? 1 : getRepeatMultiplier(pulse.lastActions, resolvedAction.id);
  const nextProgress = clampBar(pulse.progress + scalePositive(resolvedAction.progressDelta, repeatMult));
  const nextComfort = clampBar(pulse.comfort + scalePositive(resolvedAction.comfortDelta, repeatMult));
  // For repair profile, negative intensity delta means reducing strain (don't dampen negative!).
  const nextIntensity = clampBar(
    pulse.intensity +
      (profile.id === 'repair'
        ? resolvedAction.intensityDelta
        : scalePositive(resolvedAction.intensityDelta, repeatMult)),
  );
  const nextEnergy = clampBar(pulse.energy + resolvedAction.energyDelta);
  const nextCompleted =
    profile.id === 'explicit'
      ? Boolean(resolvedAction.isWrap)
      : Boolean(resolvedAction.isWrap || nextProgress >= 100 || nextEnergy <= 0);
  const nextPhase = deriveScenePhase(nextProgress, nextCompleted);
  const nextLast = [...pulse.lastActions, resolvedAction.id].slice(-6);

  const updated: ScenePulseState = {
    ...pulse,
    progress: nextProgress,
    comfort: nextComfort,
    intensity: nextIntensity,
    energy: nextEnergy,
    phase: nextPhase,
    beatCount: pulse.beatCount + 1,
    lastActions: nextLast,
    completed: nextCompleted,
    outcome: nextCompleted ? scoreSceneVibe({
      ...pulse,
      progress: nextProgress,
      comfort: nextComfort,
      intensity: nextIntensity,
      energy: nextEnergy,
      phase: nextPhase,
      beatCount: pulse.beatCount + 1,
      lastActions: nextLast,
      completed: nextCompleted,
    }) : pulse.outcome,
  };

  const repeatNote = repeatMult < 1 ? ` (repeat ×${repeatMult})` : '';
  const summary = `${resolvedAction.label}${repeatNote} → ${profile.barLabels.progress} ${nextProgress}, ${profile.barLabels.comfort} ${nextComfort}, ${profile.barLabels.intensity} ${nextIntensity}.`;
  return {
    pulse: { ...updated, summary },
    action: resolvedAction,
    repeatMult,
    summary,
  };
}

export function quickResolveScenePulse(
  pulse: ScenePulseState,
  profile: SceneProfile,
): ScenePulseState {
  let cur = pulse;
  const sequence = profile.actions.filter((a) => !a.isWrap);
  if (sequence.length > 0) {
    let i = 0;
    while (!cur.completed && i < 4 && cur.beatCount < 6) {
      const act = sequence[i % sequence.length];
      cur = applySceneBeat(cur, profile, { actionId: act.id }).pulse;
      i += 1;
    }
  }
  const rawOutcome = scoreSceneVibe(cur);
  // Skipping via Quick Resolve caps outcome at 'great' unless player already built unforgettable bars beforehand.
  const outcome: DateVibe =
    pulse.beatCount === 0 && rawOutcome === 'unforgettable' ? 'great' : rawOutcome;
  return {
    ...cur,
    completed: true,
    phase: 4,
    outcome,
    summary: `Quick-resolved (${outcome}).`,
  };
}

export function formatScenePulseDirectivesBlock(
  pulse: ScenePulseState,
  profile: SceneProfile,
): string {
  const lines = profile.buildDirectives(pulse);
  return `<scene_pulse>\n${lines.join('\n')}\n</scene_pulse>`;
}
