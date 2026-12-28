import { SceneProfile, SceneProfileId, ScenePulseState } from '../types/lifeSim';

function commonWrapRules(pulse: ScenePulseState, sceneLabel: string): string[] {
  const lines: string[] = [];
  if (!pulse.completed && pulse.phase < 4) {
    lines.push(`DO NOT end the ${sceneLabel} early, jump to leaving, or skip ahead to tomorrow.`);
    lines.push(`MUST stay inside the current phase (${pulse.phase}/4) and react to the player's last beat.`);
  } else {
    lines.push(`MUST bring the ${sceneLabel} to a clear, grounded close matching the final bars.`);
  }
  if (pulse.energy <= 20) {
    lines.push('MUST acknowledge low energy and keep pacing gentle.');
  }
  return lines;
}

export const SCENE_PROFILES: Record<SceneProfileId, SceneProfile> = {
  date: {
    id: 'date',
    title: 'Hangout / Date',
    barLabels: {
      progress: 'Momentum',
      comfort: 'Warmth',
      intensity: 'Spark',
      energy: 'Energy',
    },
    phaseNames: ['Arrival', 'Warm-Up', 'Connection', 'High Note', 'Wrap-Up'],
    initialBars: { progress: 12, comfort: 45, intensity: 18 },
    actions: [
      {
        id: 'share_story',
        label: 'Share a story',
        hint: 'Steady momentum + warm rapport',
        progressDelta: 22,
        comfortDelta: 14,
        intensityDelta: 6,
        energyDelta: -5,
        cueKeywords: ['story', 'tell', 'talk', 'share', 'remember', 'laugh', 'joke', 'chat'],
      },
      {
        id: 'listen_close',
        label: 'Listen closely',
        hint: 'Big warmth gain, low energy',
        progressDelta: 18,
        comfortDelta: 20,
        intensityDelta: 4,
        energyDelta: -3,
        cueKeywords: ['listen', 'ask', 'hear', 'nod', 'understand', 'care', 'focus'],
      },
      {
        id: 'playful_tease',
        label: 'Playful tease',
        hint: 'Boosts spark and momentum',
        progressDelta: 24,
        comfortDelta: 6,
        intensityDelta: 22,
        energyDelta: -7,
        cueKeywords: ['tease', 'flirt', 'wink', 'smirk', 'dare', 'banter', 'blush'],
      },
      {
        id: 'walk_closer',
        label: 'Step closer',
        hint: 'Raises spark strongly',
        progressDelta: 20,
        comfortDelta: 8,
        intensityDelta: 26,
        energyDelta: -6,
        cueKeywords: ['closer', 'hand', 'shoulder', 'touch', 'lean', 'hug', 'arm', 'sit beside'],
      },
      {
        id: 'wrap_date',
        label: 'Wrap up nicely',
        hint: 'Closes the hangout now',
        progressDelta: 20,
        comfortDelta: 10,
        intensityDelta: 0,
        energyDelta: -2,
        cueKeywords: ['goodbye', 'wrap up', 'head home', 'walk back', 'goodnight', 'leave'],
        isWrap: true,
      },
    ],
    buildDirectives: (pulse) => [
      `Scene=date | Phase=${pulse.phase}/4 (${SCENE_PROFILES.date.phaseNames[pulse.phase]}) | Momentum=${pulse.progress} Warmth=${pulse.comfort} Spark=${pulse.intensity} Energy=${pulse.energy}`,
      ...commonWrapRules(pulse, 'date'),
      pulse.comfort >= 70
        ? 'MUST write relaxed, easy body language and genuine reciprocal warmth.'
        : 'DO NOT force heavy romantic declarations while Warmth is still building.',
      pulse.intensity >= 65
        ? 'MUST include clear chemistry and closer attention between participants.'
        : 'MUST keep physical closeness proportional to the current Spark bar.',
    ],
  },
  repair: {
    id: 'repair',
    title: 'Apology & Repair',
    barLabels: {
      progress: 'Resolution',
      comfort: 'Trust',
      intensity: 'Strain',
      energy: 'Energy',
    },
    phaseNames: ['Opening', 'Air Out', 'Common Ground', 'Repair', 'Reset'],
    initialBars: { progress: 10, comfort: 25, intensity: 65 },
    actions: [
      {
        id: 'own_up',
        label: 'Own up plainly',
        hint: 'Cuts strain, lifts resolution',
        progressDelta: 28,
        comfortDelta: 18,
        intensityDelta: -18,
        energyDelta: -6,
        cueKeywords: ['sorry', 'apologize', 'my fault', 'wrong', 'own up', 'admit'],
      },
      {
        id: 'hear_them',
        label: 'Hear them out',
        hint: 'Builds trust calmly',
        progressDelta: 20,
        comfortDelta: 22,
        intensityDelta: -14,
        energyDelta: -5,
        cueKeywords: ['listen', 'understand', 'hear', 'feel', 'explain'],
      },
      {
        id: 'offer_plan',
        label: 'Offer concrete fix',
        hint: 'Strong resolution progress',
        progressDelta: 30,
        comfortDelta: 12,
        intensityDelta: -10,
        energyDelta: -6,
        cueKeywords: ['promise', 'next time', 'fix', 'make up', 'plan', 'change'],
      },
      {
        id: 'give_space',
        label: 'Steady & patient',
        hint: 'Lowers strain gently',
        progressDelta: 14,
        comfortDelta: 14,
        intensityDelta: -20,
        energyDelta: -3,
        cueKeywords: ['space', 'no rush', 'wait', 'breathe', 'calm'],
      },
      {
        id: 'close_repair',
        label: 'Close talk',
        hint: 'Finishes repair conversation',
        progressDelta: 15,
        comfortDelta: 8,
        intensityDelta: -5,
        energyDelta: -2,
        cueKeywords: ['wrap', 'thanks', 'good night', 'step back'],
        isWrap: true,
      },
    ],
    buildDirectives: (pulse) => [
      `Scene=repair | Phase=${pulse.phase}/4 (${SCENE_PROFILES.repair.phaseNames[pulse.phase]}) | Resolution=${pulse.progress} Trust=${pulse.comfort} Strain=${pulse.intensity} Energy=${pulse.energy}`,
      ...commonWrapRules(pulse, 'apology talk'),
      'DO NOT dismiss the reason for tension with jokes or instant forgiveness.',
      pulse.comfort >= 60
        ? 'MUST show guarded tension visibly softening as Trust recovers.'
        : 'MUST keep the NPC cautious until the player owns up and listens.',
    ],
  },
  confession_dtr: {
    id: 'confession_dtr',
    title: 'Confession / Define Talk',
    barLabels: {
      progress: 'Clarity',
      comfort: 'Safety',
      intensity: 'Nerves',
      energy: 'Energy',
    },
    phaseNames: ['Quiet Pause', 'Opening Up', 'Honesty', 'Decision', 'Afterword'],
    initialBars: { progress: 15, comfort: 40, intensity: 45 },
    actions: [
      {
        id: 'speak_plainly',
        label: 'Speak plainly',
        hint: 'Big clarity step',
        progressDelta: 30,
        comfortDelta: 10,
        intensityDelta: 14,
        energyDelta: -6,
        cueKeywords: ['like you', 'love', 'feelings', 'honest', 'confess', 'want'],
      },
      {
        id: 'check_pace',
        label: 'Check their pace',
        hint: 'Raises safety & calm',
        progressDelta: 20,
        comfortDelta: 24,
        intensityDelta: -10,
        energyDelta: -4,
        cueKeywords: ['pace', 'comfortable', 'no pressure', 'okay', 'what do you think'],
      },
      {
        id: 'set_boundaries',
        label: 'Clarify labels',
        hint: 'Balances clarity & safety',
        progressDelta: 26,
        comfortDelta: 16,
        intensityDelta: -4,
        energyDelta: -5,
        cueKeywords: ['label', 'dating', 'qpp', 'exclusive', 'poly', 'friends', 'boundary'],
      },
      {
        id: 'hold_moment',
        label: 'Hold the silence',
        hint: 'Heightens focus gently',
        progressDelta: 16,
        comfortDelta: 10,
        intensityDelta: 18,
        energyDelta: -3,
        cueKeywords: ['quiet', 'breathe', 'eyes', 'smile', 'hold'],
      },
      {
        id: 'close_dtr',
        label: 'Hear their answer',
        hint: 'Resolves the talk now',
        progressDelta: 20,
        comfortDelta: 8,
        intensityDelta: 0,
        energyDelta: -2,
        cueKeywords: ['answer', 'decide', 'ready', 'wrap'],
        isWrap: true,
      },
    ],
    buildDirectives: (pulse) => [
      `Scene=confession_dtr | Phase=${pulse.phase}/4 (${SCENE_PROFILES.confession_dtr.phaseNames[pulse.phase]}) | Clarity=${pulse.progress} Safety=${pulse.comfort} Nerves=${pulse.intensity} Energy=${pulse.energy}`,
      ...commonWrapRules(pulse, 'define-the-relationship talk'),
      'DO NOT answer for the player or override the configured relationship model (mono/poly/platonic).',
      'MUST respect stated boundaries with zero guilt-tripping.',
    ],
  },
  comfort_friend: {
    id: 'comfort_friend',
    title: 'Quiet Comfort',
    barLabels: {
      progress: 'Relief',
      comfort: 'Ease',
      intensity: 'Care',
      energy: 'Energy',
    },
    phaseNames: ['Check-In', 'Unwind', 'Reassurance', 'Lighter Air', 'Send-Off'],
    initialBars: { progress: 15, comfort: 45, intensity: 30 },
    actions: [
      {
        id: 'warm_drink',
        label: 'Share warm drink',
        hint: 'Gentle ease & care',
        progressDelta: 22,
        comfortDelta: 18,
        intensityDelta: 12,
        energyDelta: -3,
        cueKeywords: ['tea', 'coffee', 'drink', 'snack', 'blanket', 'warm'],
      },
      {
        id: 'validate_feeling',
        label: 'Validate feelings',
        hint: 'Strong relief & ease',
        progressDelta: 26,
        comfortDelta: 20,
        intensityDelta: 14,
        energyDelta: -4,
        cueKeywords: ['makes sense', 'hard', 'tired', 'here for you', 'valid', 'okay to'],
      },
      {
        id: 'sit_quietly',
        label: 'Sit quietly',
        hint: 'Steady low-energy comfort',
        progressDelta: 18,
        comfortDelta: 16,
        intensityDelta: 8,
        energyDelta: -2,
        cueKeywords: ['quiet', 'sit', 'beside', 'stay', 'calm', 'rest'],
      },
      {
        id: 'light_distract',
        label: 'Light distraction',
        hint: 'Lifts momentum warmly',
        progressDelta: 24,
        comfortDelta: 10,
        intensityDelta: 10,
        energyDelta: -4,
        cueKeywords: ['joke', 'story', 'walk', 'music', 'show', 'distract'],
      },
      {
        id: 'close_comfort',
        label: 'Wrap up softly',
        hint: 'Ends check-in cleanly',
        progressDelta: 15,
        comfortDelta: 10,
        intensityDelta: 0,
        energyDelta: -1,
        cueKeywords: ['leave', 'goodnight', 'head out', 'wrap'],
        isWrap: true,
      },
    ],
    buildDirectives: (pulse) => [
      `Scene=comfort_friend | Phase=${pulse.phase}/4 (${SCENE_PROFILES.comfort_friend.phaseNames[pulse.phase]}) | Relief=${pulse.progress} Ease=${pulse.comfort} Care=${pulse.intensity} Energy=${pulse.energy}`,
      ...commonWrapRules(pulse, 'comfort check-in'),
      'DO NOT turn a platonic comfort scene into unsolicited flirting.',
      'MUST keep tone grounded, attentive, and unhurried.',
    ],
  },
  explicit: {
    id: 'explicit',
    title: 'Explicit Sex Scene',
    barLabels: {
      progress: 'Arousal',
      comfort: 'Sync',
      intensity: 'Heat',
      energy: 'Stamina',
    },
    phaseNames: ['Build-up', 'Foreplay', 'Main Act', 'Peak / Edge', 'Orgasm & Aftercare'],
    initialBars: { progress: 15, comfort: 55, intensity: 35 },
    actions: [
      {
        id: 'kiss_touch',
        label: 'Kiss / Touch',
        hint: 'Raises arousal & sync softly',
        progressDelta: 12,
        comfortDelta: 10,
        intensityDelta: 10,
        energyDelta: -3,
        cueKeywords: ['kiss', 'touch', 'caress', 'hold', 'lick', 'neck', 'lips'],
      },
      {
        id: 'undress',
        label: 'Undress',
        hint: 'Shifts clothing state forward',
        progressDelta: 10,
        comfortDelta: 4,
        intensityDelta: 12,
        energyDelta: -3,
        cueKeywords: ['undress', 'strip', 'shirt', 'pants', 'unbutton', 'unzip', 'clothes'],
      },
      {
        id: 'foreplay',
        label: 'Foreplay',
        hint: 'Hands, mouth, grinding, teasing',
        progressDelta: 18,
        comfortDelta: 8,
        intensityDelta: 20,
        energyDelta: -6,
        cueKeywords: ['foreplay', 'hands', 'oral', 'grind', 'stroke', 'finger', 'suck'],
      },
      {
        id: 'main_act',
        label: 'Main Act',
        hint: 'Explicit sex act (hands/oral/penetration/toys/kink)',
        progressDelta: 22,
        comfortDelta: 6,
        intensityDelta: 25,
        energyDelta: -10,
        cueKeywords: ['fuck', 'thrust', 'ride', 'enter', 'inside', 'penetr', 'main act'],
      },
      {
        id: 'aftercare',
        label: 'Aftercare / Wrap Up',
        hint: 'Cuddles, talking, closing the scene',
        progressDelta: 0,
        comfortDelta: 18,
        intensityDelta: -30,
        energyDelta: -2,
        cueKeywords: ['aftercare', 'cuddle', 'water', 'clean up', 'wrap up', 'pillow talk'],
        isWrap: true,
      },
    ],
    buildDirectives: (pulse) => [
      `Scene=explicit | Phase=${pulse.phase}/4 (${SCENE_PROFILES.explicit.phaseNames[pulse.phase]}) | Arousal=${pulse.progress} Sync=${pulse.comfort} Heat=${pulse.intensity} Stamina=${pulse.energy}`,
      pulse.phase < 4 && !pulse.completed
        ? 'DO NOT fade to black, skip ahead, or end the sex scene early. Stay strictly inside the current phase and narrate the requested act plainly.'
        : 'MUST match the player-chosen wrap-up or aftercare without abrupt skips.',
      pulse.energy <= 20
        ? 'MUST reflect heavy fatigue and labored breathing from low Stamina.'
        : 'MUST match physical pacing to the current Heat and Stamina bars.',
    ],
  },
};

export function getSceneProfile(profileId: SceneProfileId): SceneProfile {
  return SCENE_PROFILES[profileId];
}
