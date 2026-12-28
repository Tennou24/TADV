import {
  LifeProfile,
  LifeSimConfig,
  LifeStatKey,
  OrientationTag,
  PronounPreset,
  RelationshipModel,
  StructuredPronouns,
} from '../types/lifeSim';

export const PRONOUN_PRESETS: Record<Exclude<PronounPreset, 'custom'>, StructuredPronouns> = {
  'she/her': {
    preset: 'she/her',
    sub: 'she',
    obj: 'her',
    pos: 'hers',
    posAdj: 'her',
    ref: 'herself',
    pluralVerb: false,
  },
  'he/him': {
    preset: 'he/him',
    sub: 'he',
    obj: 'him',
    pos: 'his',
    posAdj: 'his',
    ref: 'himself',
    pluralVerb: false,
  },
  'they/them': {
    preset: 'they/them',
    sub: 'they',
    obj: 'them',
    pos: 'theirs',
    posAdj: 'their',
    ref: 'themself',
    pluralVerb: true,
  },
  'she/they': {
    preset: 'she/they',
    sub: 'she',
    obj: 'her',
    pos: 'hers',
    posAdj: 'her',
    ref: 'herself',
    pluralVerb: false,
  },
  'he/they': {
    preset: 'he/they',
    sub: 'he',
    obj: 'him',
    pos: 'his',
    posAdj: 'his',
    ref: 'himself',
    pluralVerb: false,
  },
};

export const LIFE_STATS_META: Record<
  LifeStatKey,
  { label: string; shortLabel: string; description: string; color: string }
> = {
  charm: {
    label: 'Charm',
    shortLabel: 'CHM',
    description: 'Presence, warmth, and first impressions.',
    color: '#d0705a',
  },
  wit: {
    label: 'Wit',
    shortLabel: 'WIT',
    description: 'Quick thinking, study, and conversation flow.',
    color: '#4e79a7',
  },
  craft: {
    label: 'Craft',
    shortLabel: 'CRF',
    description: 'Cooking, making things, and practical skill.',
    color: '#c48f3b',
  },
  fitness: {
    label: 'Fitness',
    shortLabel: 'FIT',
    description: 'Stamina, posture, and active errands.',
    color: '#5a9465',
  },
  empathy: {
    label: 'Empathy',
    shortLabel: 'EMP',
    description: 'Reading moods, listening, and steady care.',
    color: '#8a6aa8',
  },
};

export const MIN_ADULT_AGE = 18;
export const MAX_ADULT_AGE = 120;

export function validateAdultAge(
  raw: unknown,
): { ok: true; age: number } | { ok: false; error: string } {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || !Number.isInteger(raw)) {
      return { ok: false, error: 'Age must be a whole number (18+).' };
    }
    if (raw < MIN_ADULT_AGE) {
      return { ok: false, error: 'All characters in Slice of Life must be adults aged 18 or older.' };
    }
    if (raw > MAX_ADULT_AGE) {
      return { ok: false, error: `Age must be between ${MIN_ADULT_AGE} and ${MAX_ADULT_AGE}.` };
    }
    return { ok: true, age: raw };
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { ok: false, error: 'Age is required (must be a number 18 or older).' };
    }
    if (!/^\d+$/.test(trimmed)) {
      return {
        ok: false,
        error: 'Age must be an exact whole number (18+) with no ambiguous text.',
      };
    }
    const parsed = Number.parseInt(trimmed, 10);
    return validateAdultAge(parsed);
  }

  return { ok: false, error: 'Age is required (must be a number 18 or older).' };
}

export function createCustomPronouns(input: {
  sub: string;
  obj: string;
  pos?: string;
  posAdj?: string;
  ref?: string;
  pluralVerb?: boolean;
}): StructuredPronouns {
  const sub = input.sub.trim().toLowerCase() || 'they';
  const obj = input.obj.trim().toLowerCase() || sub;
  const posAdj = input.posAdj?.trim().toLowerCase() || `${obj}s`;
  const pos = input.pos?.trim().toLowerCase() || posAdj;
  const ref = input.ref?.trim().toLowerCase() || `${obj}self`;
  return {
    preset: 'custom',
    sub,
    obj,
    pos,
    posAdj,
    ref,
    pluralVerb: Boolean(input.pluralVerb),
  };
}

export function parsePronounInput(raw?: string): StructuredPronouns {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!cleaned) return { ...PRONOUN_PRESETS['they/them'] };
  if (cleaned in PRONOUN_PRESETS) {
    return { ...PRONOUN_PRESETS[cleaned as Exclude<PronounPreset, 'custom'>] };
  }
  const parts = cleaned.split('/').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const joined = `${parts[0]}/${parts[1]}`;
    if (joined in PRONOUN_PRESETS) {
      return { ...PRONOUN_PRESETS[joined as Exclude<PronounPreset, 'custom'>] };
    }
    return createCustomPronouns({
      sub: parts[0],
      obj: parts[1],
      posAdj: parts[2],
      pos: parts[3],
      ref: parts[4],
      pluralVerb: parts[0] === 'they',
    });
  }
  return createCustomPronouns({
    sub: cleaned,
    obj: cleaned,
    pluralVerb: false,
  });
}

export function formatPronounLabel(pronouns: StructuredPronouns): string {
  return pronouns.preset === 'custom'
    ? `${pronouns.sub}/${pronouns.obj}`
    : pronouns.preset;
}

function capitalize(word: string): string {
  return word ? word[0].toUpperCase() + word.slice(1) : '';
}

export function formatPronounTemplate(template: string, pronouns: StructuredPronouns): string {
  const map: Record<string, string> = {
    sub: pronouns.sub,
    obj: pronouns.obj,
    pos: pronouns.pos,
    pos_adj: pronouns.posAdj,
    ref: pronouns.ref,
    is_are: pronouns.pluralVerb ? 'are' : 'is',
    has_have: pronouns.pluralVerb ? 'have' : 'has',
    was_were: pronouns.pluralVerb ? 'were' : 'was',
    Sub: capitalize(pronouns.sub),
    Obj: capitalize(pronouns.obj),
    Pos: capitalize(pronouns.pos),
    Pos_adj: capitalize(pronouns.posAdj),
    Ref: capitalize(pronouns.ref),
    Is_are: capitalize(pronouns.pluralVerb ? 'are' : 'is'),
    Has_have: capitalize(pronouns.pluralVerb ? 'have' : 'has'),
    Was_were: capitalize(pronouns.pluralVerb ? 'were' : 'was'),
  };

  return template.replace(/\{(sub|obj|pos|pos_adj|ref|is_are|has_have|was_were|Sub|Obj|Pos|Pos_adj|Ref|Is_are|Has_have|Was_were)\}/g, (match, key) => {
    return map[key] ?? match;
  });
}

function normalizeGenderBucket(gender?: string): 'woman' | 'man' | 'nonbinary' | 'unspecified' {
  const low = (gender ?? '').trim().toLowerCase();
  if (!low) return 'unspecified';
  if (/\b(non[- ]?binary|nb|enby|agender|genderfluid|genderqueer|bigender)\b/.test(low)) {
    return 'nonbinary';
  }
  if (/\b(woman|female|trans woman|femme|lady)\b/.test(low)) return 'woman';
  if (/\b(man|male|trans man|masc|gentleman)\b/.test(low)) return 'man';
  return 'unspecified';
}

function isAttractedTo(
  seeker: LifeProfile,
  target: LifeProfile,
): { romantic: boolean; reason?: string } {
  const orientation: OrientationTag = seeker.orientation ?? 'open';
  if (orientation === 'ace_aro') {
    return { romantic: false, reason: 'ace_aro' };
  }
  if (orientation === 'open' || orientation === 'bi_pan') {
    return { romantic: true };
  }
  if (orientation === 'custom') {
    const allowed = (seeker.openToGenders ?? []).map((g) => g.trim().toLowerCase()).filter(Boolean);
    if (allowed.length === 0) return { romantic: true };
    const targetRaw = (target.genderIdentity ?? '').trim().toLowerCase();
    const targetBucket = normalizeGenderBucket(target.genderIdentity);
    const matches = allowed.some(
      (entry) =>
        entry === 'all' ||
        entry === 'everyone' ||
        entry === targetRaw ||
        normalizeGenderBucket(entry) === targetBucket,
    );
    return matches ? { romantic: true } : { romantic: false, reason: 'orientation_mismatch' };
  }

  const seekerBucket = normalizeGenderBucket(seeker.genderIdentity);
  const targetBucket = normalizeGenderBucket(target.genderIdentity);
  if (seekerBucket === 'unspecified' || targetBucket === 'unspecified') {
    return { romantic: true };
  }
  if (orientation === 'straight') {
    const ok =
      (seekerBucket === 'woman' && targetBucket === 'man') ||
      (seekerBucket === 'man' && targetBucket === 'woman');
    return ok ? { romantic: true } : { romantic: false, reason: 'orientation_mismatch' };
  }
  if (orientation === 'gay') {
    return seekerBucket === 'man' && targetBucket === 'man'
      ? { romantic: true }
      : { romantic: false, reason: 'orientation_mismatch' };
  }
  if (orientation === 'lesbian') {
    return seekerBucket === 'woman' && targetBucket === 'woman'
      ? { romantic: true }
      : { romantic: false, reason: 'orientation_mismatch' };
  }
  return { romantic: true };
}

export interface PairingCompatibilityResult {
  compatible: boolean;
  romanticAllowed: boolean;
  qppAllowed: boolean;
  reason: string;
}

export function checkPairingCompatibility(
  a: LifeProfile,
  b: LifeProfile,
  config: Pick<LifeSimConfig, 'pairingMode'>,
): PairingCompatibilityResult {
  const ageA = validateAdultAge(a.age);
  const ageB = validateAdultAge(b.age);
  if (!ageA.ok || !ageB.ok) {
    return {
      compatible: false,
      romanticAllowed: false,
      qppAllowed: false,
      reason: 'age_under_18_or_invalid',
    };
  }

  if (config.pairingMode === 'platonic_only') {
    return {
      compatible: true,
      romanticAllowed: false,
      qppAllowed: true,
      reason: 'platonic_only_world',
    };
  }

  if (config.pairingMode === 'everyone_open') {
    return {
      compatible: true,
      romanticAllowed: true,
      qppAllowed: true,
      reason: 'everyone_open',
    };
  }

  const aToB = isAttractedTo(a, b);
  const bToA = isAttractedTo(b, a);
  if (!aToB.romantic || !bToA.romantic) {
    return {
      compatible: true,
      romanticAllowed: false,
      qppAllowed: true,
      reason: aToB.reason === 'ace_aro' || bToA.reason === 'ace_aro'
        ? 'ace_aro_qpp_only'
        : 'orientation_mismatch',
    };
  }

  return {
    compatible: true,
    romanticAllowed: true,
    qppAllowed: true,
    reason: 'custom_match',
  };
}

export function evaluateMonogamyStatus(
  existingPartnerIds: string[],
  targetEntityId: string,
  model: RelationshipModel,
): { clear: boolean; conflictPartnerIds: string[] } {
  if (model === 'polyamorous') {
    return { clear: true, conflictPartnerIds: [] };
  }
  const conflicts = existingPartnerIds.filter((id) => id !== targetEntityId);
  return {
    clear: conflicts.length === 0,
    conflictPartnerIds: conflicts,
  };
}

export function createDefaultLifeProfile(
  partial: Partial<Omit<LifeProfile, 'age' | 'pronouns'>> & {
    age: unknown;
    pronouns?: StructuredPronouns | string;
  },
): LifeProfile {
  const ageCheck = validateAdultAge(partial.age);
  if (!ageCheck.ok) {
    throw new Error(ageCheck.error);
  }
  const pronouns =
    typeof partial.pronouns === 'string'
      ? parsePronounInput(partial.pronouns)
      : partial.pronouns ?? { ...PRONOUN_PRESETS['they/them'] };

  return {
    ...partial,
    age: ageCheck.age,
    pronouns,
  };
}
