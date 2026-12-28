import { createInitialClock } from '../engine/clock';
import { appendFeed } from '../engine/combat';
import { DEFAULT_UI_PREFS } from '../engine/gameEngine';
import {
  createInitialLifeSimState,
  DEFAULT_SOL_CONFIG,
  SEASON_LABELS,
  WEATHER_LABELS,
} from '../engine/lifeClock';
import {
  createDefaultLifeProfile,
  parsePronounInput,
  PRONOUN_PRESETS,
  validateAdultAge,
} from '../engine/lifeProfile';
import {
  CharacterAppearance,
  Entity,
  GameState,
  GameStateSnapshot,
  ItemDef,
  ShopStockEntry,
  WorldNode,
} from '../types/game';
import { EMPTY_USAGE_TOTALS } from '../types/llm';
import { createStarterErrands } from '../engine/jobs';
import { LifeEventDef, JobDef, LifeProfile, LifeSimConfig } from '../types/lifeSim';
import { Ruleset } from '../types/ruleset';
import type { CustomWorldDraft } from './sandboxWorld';
import { SANDBOX_WORLD_PACK_ID } from './sandboxWorld';

export const HARBORLIGHT_START_NODE_ID = 'hl_home';

export const HARBORLIGHT_ITEMS: ItemDef[] = [
  {
    id: 'sol_coffee',
    name: 'Harbor Drip Coffee',
    type: 'consumable',
    rarity: 'common',
    description: 'Warm dark roast poured to order at Beacon Roast Cafe.',
    stackable: true,
    maxStack: 10,
    baseValue: 12,
    giftable: true,
    energyRestore: 20,
    moodRestore: 8,
    lifeTags: ['coffee', 'warm', 'drink'],
  },
  {
    id: 'sol_matcha',
    name: 'Oat Matcha Latte',
    type: 'consumable',
    rarity: 'common',
    description: 'Lightly sweetened matcha with velvety oat foam.',
    stackable: true,
    maxStack: 10,
    baseValue: 15,
    giftable: true,
    energyRestore: 15,
    moodRestore: 12,
    lifeTags: ['tea', 'sweet', 'drink'],
  },
  {
    id: 'sol_pastry',
    name: 'Salt-Butter Croissant',
    type: 'consumable',
    rarity: 'common',
    description: 'Flaky morning pastry baked right beside the pier.',
    stackable: true,
    maxStack: 10,
    baseValue: 14,
    giftable: true,
    energyRestore: 25,
    moodRestore: 10,
    lifeTags: ['snack', 'sweet', 'baked'],
  },
  {
    id: 'sol_bento',
    name: 'Protein Sea-Bento',
    type: 'consumable',
    rarity: 'common',
    description: 'Grilled salmon, soft egg, and rice packed for busy days.',
    stackable: true,
    maxStack: 5,
    baseValue: 22,
    giftable: true,
    energyRestore: 40,
    moodRestore: 8,
    lifeTags: ['snack', 'savory', 'fitness'],
  },
  {
    id: 'sol_paperback',
    name: 'Coastal Essay Paperback',
    type: 'material',
    rarity: 'uncommon',
    description: 'A pocket collection of quiet essays about lighthouse towns.',
    stackable: true,
    maxStack: 5,
    baseValue: 28,
    giftable: true,
    lifeTags: ['book', 'cozy', 'art'],
  },
  {
    id: 'sol_bookmark',
    name: 'Pressed Sea-Lavender Bookmark',
    type: 'material',
    rarity: 'uncommon',
    description: 'Laminated coastal blossoms tied with twine.',
    stackable: true,
    maxStack: 5,
    baseValue: 20,
    giftable: true,
    lifeTags: ['botanical', 'craft', 'book'],
  },
  {
    id: 'sol_candle',
    name: 'Cedar & Rain Candle',
    type: 'material',
    rarity: 'uncommon',
    description: 'Small amber jar candle with a soft driftwood scent.',
    stackable: true,
    maxStack: 5,
    baseValue: 32,
    giftable: true,
    lifeTags: ['cozy', 'home', 'scent'],
  },
  {
    id: 'sol_vinyl',
    name: 'Late-Night Acoustic 7"',
    type: 'material',
    rarity: 'rare',
    description: 'Indie guitar single picked up from Saltwind’s dusty bin.',
    stackable: true,
    maxStack: 3,
    baseValue: 45,
    giftable: true,
    lifeTags: ['music', 'vintage', 'evening'],
  },
  {
    id: 'sol_scarf',
    name: 'Knit Harbor Scarf',
    type: 'trinket',
    rarity: 'common',
    description: 'Soft cream-and-navy knit scarf for breezy evenings by the water.',
    stackable: false,
    maxStack: 1,
    baseValue: 40,
    giftable: true,
    outfitStyle: 'cozy',
    lifeTags: ['outfit', 'cozy', 'warm'],
  },
];

export const HARBORLIGHT_SHOPS: Record<string, ShopStockEntry[]> = {
  hl_cafe: [
    { itemId: 'sol_coffee', baseQty: 8, currentQty: 8 },
    { itemId: 'sol_matcha', baseQty: 6, currentQty: 6 },
    { itemId: 'sol_pastry', baseQty: 6, currentQty: 6 },
    { itemId: 'sol_bento', baseQty: 4, currentQty: 4 },
  ],
  hl_bookstore: [
    { itemId: 'sol_paperback', baseQty: 4, currentQty: 4 },
    { itemId: 'sol_bookmark', baseQty: 5, currentQty: 5 },
    { itemId: 'sol_candle', baseQty: 3, currentQty: 3 },
    { itemId: 'sol_vinyl', baseQty: 2, currentQty: 2 },
    { itemId: 'sol_scarf', baseQty: 1, currentQty: 1 },
  ],
};

export function createHarborlightNodes(): WorldNode[] {
  return [
    {
      id: 'hl_home',
      name: 'Boardwalk Studio',
      region: 'Harborlight Town',
      description: 'Your sunlit second-floor studio overlooking the quiet harbor lane. Kettle on the counter, desk by the window.',
      safeZone: true,
      nodeType: 'town',
      innCost: 0,
      exits: [
        { toNodeId: 'hl_cafe', label: 'Beacon Roast Cafe', travelMinutes: 0 },
        { toNodeId: 'hl_bookstore', label: 'Saltwind Bookstore', travelMinutes: 0 },
        { toNodeId: 'hl_park', label: 'Tidepool Park', travelMinutes: 0 },
        { toNodeId: 'hl_pier', label: 'Sunset Pier', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'hl_cafe',
      name: 'Beacon Roast Cafe',
      region: 'Harborlight Town',
      description: 'Steam, roasted beans, and handwritten chalkboard specials behind curved bay windows.',
      safeZone: true,
      nodeType: 'shop',
      hasShop: true,
      exits: [
        { toNodeId: 'hl_home', label: 'Boardwalk Studio', travelMinutes: 0 },
        { toNodeId: 'hl_bookstore', label: 'Saltwind Bookstore', travelMinutes: 0 },
        { toNodeId: 'hl_library', label: 'Harborlight Library', travelMinutes: 0 },
        { toNodeId: 'hl_pier', label: 'Sunset Pier', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'hl_bookstore',
      name: 'Saltwind Bookstore',
      region: 'Harborlight Town',
      description: 'Narrow cedar shelves packed with paperbacks, stationery, candles, and a corner crate of used vinyl.',
      safeZone: true,
      nodeType: 'shop',
      hasShop: true,
      exits: [
        { toNodeId: 'hl_home', label: 'Boardwalk Studio', travelMinutes: 0 },
        { toNodeId: 'hl_cafe', label: 'Beacon Roast Cafe', travelMinutes: 0 },
        { toNodeId: 'hl_library', label: 'Harborlight Library', travelMinutes: 0 },
        { toNodeId: 'hl_park', label: 'Tidepool Park', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'hl_park',
      name: 'Tidepool Park',
      region: 'Harborlight Town',
      description: 'Wind-combed grass, stone steps to low-tide pools, and wooden benches facing the breakwater.',
      safeZone: true,
      nodeType: 'town',
      exits: [
        { toNodeId: 'hl_home', label: 'Boardwalk Studio', travelMinutes: 0 },
        { toNodeId: 'hl_bookstore', label: 'Saltwind Bookstore', travelMinutes: 0 },
        { toNodeId: 'hl_gym', label: 'Seawall Gym', travelMinutes: 0 },
        { toNodeId: 'hl_pier', label: 'Sunset Pier', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'hl_library',
      name: 'Harborlight Library',
      region: 'Harborlight Town',
      description: 'Quiet oak reading tables, tall coastal windows, and a bulletin board tucked inside the vestibule.',
      safeZone: true,
      nodeType: 'town',
      exits: [
        { toNodeId: 'hl_cafe', label: 'Beacon Roast Cafe', travelMinutes: 0 },
        { toNodeId: 'hl_bookstore', label: 'Saltwind Bookstore', travelMinutes: 0 },
        { toNodeId: 'hl_gym', label: 'Seawall Gym', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'hl_gym',
      name: 'Seawall Gym',
      region: 'Harborlight Town',
      description: 'Bright lap pool, small weight room, and an outdoor track smelling faintly of sea salt.',
      safeZone: true,
      nodeType: 'town',
      exits: [
        { toNodeId: 'hl_park', label: 'Tidepool Park', travelMinutes: 0 },
        { toNodeId: 'hl_library', label: 'Harborlight Library', travelMinutes: 0 },
        { toNodeId: 'hl_pier', label: 'Sunset Pier', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'hl_pier',
      name: 'Sunset Pier',
      region: 'Harborlight Town',
      description: 'String lights humming above weathered planks, fishing skiffs, and the wide orange sweep of the bay.',
      safeZone: true,
      nodeType: 'town',
      exits: [
        { toNodeId: 'hl_home', label: 'Boardwalk Studio', travelMinutes: 0 },
        { toNodeId: 'hl_cafe', label: 'Beacon Roast Cafe', travelMinutes: 0 },
        { toNodeId: 'hl_park', label: 'Tidepool Park', travelMinutes: 0 },
        { toNodeId: 'hl_gym', label: 'Seawall Gym', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
  ];
}

function makeSolEntity(params: {
  id: string;
  name: string;
  isPlayer?: boolean;
  blurb: string;
  accentColor: string;
  lifeProfile: LifeProfile;
  profile?: CharacterAppearance;
  appearance?: string;
  voice?: string;
  never?: string;
  samples?: string[];
  portraitId?: string;
  portraitFit?: 'cover' | 'contain';
  homeNodeId?: string;
}): Entity {
  const pronounLabel =
    params.lifeProfile.pronouns.preset === 'custom'
      ? `${params.lifeProfile.pronouns.sub}/${params.lifeProfile.pronouns.obj}`
      : params.lifeProfile.pronouns.preset;

  return {
    id: params.id,
    name: params.name,
    tier: 2,
    role: 'NPC',
    isPlayer: params.isPlayer,
    blurb: params.blurb,
    monogram: params.name.slice(0, 1).toUpperCase(),
    accentColor: params.accentColor,
    portraitId: params.portraitId,
    portraitFit: params.portraitFit ?? 'cover',
    level: 1,
    xp: 0,
    baseAttributes: {},
    pools: { hp: 100, mp: 100 },
    derived: { max_hp: 100, max_mp: 100 },
    equipment: {},
    skillIds: [],
    cooldowns: {},
    statuses: [],
    gambits: [],
    defaultBand: 'Close',
    downed: false,
    dead: false,
    deathSaves: { successes: 0, failures: 0 },
    age: String(params.lifeProfile.age),
    pronouns: pronounLabel,
    profile: {
      ...(params.profile ?? {}),
      age: String(params.lifeProfile.age),
      gender: params.profile?.gender?.trim() || params.lifeProfile.genderIdentity,
      outfit: params.profile?.outfit?.trim() || params.lifeProfile.outfitStyle,
    },
    ...(params.appearance?.trim() ? { appearance: params.appearance.trim() } : {}),
    lifeProfile: params.lifeProfile,
    relationship: params.isPlayer
      ? undefined
      : {
          bond: 0,
          tier: 0,
          ready: false,
          status: 'unmet',
          met: false,
          hangoutsCompleted: 0,
          dailyBondGain: 0,
          dailyGiftGiven: false,
          dailyAdviseDone: false,
          discoveredTags: [],
        },
    locationNodeId: params.homeNodeId,
    voice: params.voice,
    never: params.never,
    samples: params.samples,
    mood: 'Calm',
  };
}

export function createHarborlightCast(): Record<string, Entity> {
  const mika = makeSolEntity({
    id: 'sol_mika',
    name: 'Mika Sato',
    blurb: 'Head barista at Beacon Roast Cafe with a sharp eye for regulars and warm, quick teasing.',
    accentColor: '#d0705a',
    homeNodeId: 'hl_cafe',
    voice: 'Bright, lightly teasing, remembers coffee orders effortlessly.',
    never: 'Never cruel or cold without cause.',
    samples: ['Morning. Tell me you got real sleep before I pour the good roast.'],
    lifeProfile: createDefaultLifeProfile({
      age: 24,
      pronouns: PRONOUN_PRESETS['she/her'],
      genderIdentity: 'woman',
      orientation: 'open',
      birthday: { season: 'spring', day: 9 },
      homeNodeId: 'hl_cafe',
      favoriteDateSpot: 'hl_pier',
      occupation: 'Head Barista',
      outfitStyle: 'cozy',
      lovedTags: ['coffee', 'music'],
      likedTags: ['sweet', 'warm'],
      dislikedTags: ['fitness'],
      hatedTags: ['scent'],
      staticSchedule: {
        weekday: { morning: 'hl_cafe', afternoon: 'hl_cafe', evening: 'hl_pier', night: 'hl_cafe' },
        weekend: { morning: 'hl_cafe', afternoon: 'hl_park', evening: 'hl_pier', night: 'hl_pier' },
      },
    }),
  });

  const ren = makeSolEntity({
    id: 'sol_ren',
    name: 'Ren Takahashi',
    blurb: 'Quiet archivist who runs Saltwind Bookstore’s rare shelf and reads late at the harbor library.',
    accentColor: '#4e79a7',
    homeNodeId: 'hl_bookstore',
    voice: 'Dry, soft-spoken, observant, warms up through shared quiet.',
    never: 'Never loud, bragging, or dismissive of curiosity.',
    samples: ['You picked the version with the stained margin notes. Good instinct.'],
    lifeProfile: createDefaultLifeProfile({
      age: 27,
      pronouns: PRONOUN_PRESETS['he/him'],
      genderIdentity: 'man',
      orientation: 'open',
      birthday: { season: 'autumn', day: 6 },
      homeNodeId: 'hl_bookstore',
      favoriteDateSpot: 'hl_library',
      occupation: 'Bookseller & Archivist',
      outfitStyle: 'sharp',
      lovedTags: ['book', 'tea'],
      likedTags: ['cozy', 'scent'],
      dislikedTags: ['sweet'],
      hatedTags: ['fitness'],
      staticSchedule: {
        weekday: { morning: 'hl_bookstore', afternoon: 'hl_library', evening: 'hl_bookstore', night: 'hl_home' },
        weekend: { morning: 'hl_cafe', afternoon: 'hl_bookstore', evening: 'hl_library', night: 'hl_pier' },
      },
    }),
  });

  const noa = makeSolEntity({
    id: 'sol_noa',
    name: 'Noa Lind',
    blurb: 'Coastal botanist tending Tidepool Park’s native beds with soil on their sleeves and curious questions.',
    accentColor: '#5a9465',
    homeNodeId: 'hl_park',
    voice: 'Thoughtful, grounded, easily delighted by small coastal finds.',
    never: 'Never rushes someone who is figuring things out.',
    samples: ['Low tide is ten minutes out. Want to see if the purple anemones opened up?'],
    lifeProfile: createDefaultLifeProfile({
      age: 25,
      pronouns: PRONOUN_PRESETS['they/them'],
      genderIdentity: 'nonbinary',
      orientation: 'open',
      birthday: { season: 'summer', day: 11 },
      homeNodeId: 'hl_park',
      favoriteDateSpot: 'hl_park',
      occupation: 'Coastal Botanist',
      outfitStyle: 'casual',
      lovedTags: ['botanical', 'craft'],
      likedTags: ['warm', 'tea'],
      dislikedTags: ['vintage'],
      hatedTags: ['fitness'],
      staticSchedule: {
        weekday: { morning: 'hl_park', afternoon: 'hl_park', evening: 'hl_cafe', night: 'hl_library' },
        weekend: { morning: 'hl_park', afternoon: 'hl_bookstore', evening: 'hl_pier', night: 'hl_pier' },
      },
    }),
  });

  const devon = makeSolEntity({
    id: 'sol_devon',
    name: 'Devon Reyes',
    blurb: 'Seawall Gym swim coach who swaps whistle for an acoustic guitar on Sunset Pier after dusk.',
    accentColor: '#8a6aa8',
    homeNodeId: 'hl_gym',
    voice: 'Direct, encouraging, relaxed laugh, hates small-talk stalling.',
    never: 'Never condescending about someone’s pace or energy.',
    samples: ['Five good minutes counts as showing up. What’s the plan after your shift?'],
    lifeProfile: createDefaultLifeProfile({
      age: 29,
      pronouns: PRONOUN_PRESETS['she/they'],
      genderIdentity: 'nonbinary woman',
      orientation: 'open',
      birthday: { season: 'winter', day: 4 },
      homeNodeId: 'hl_gym',
      favoriteDateSpot: 'hl_pier',
      occupation: 'Swim Coach & Guitarist',
      outfitStyle: 'sporty',
      lovedTags: ['music', 'fitness'],
      likedTags: ['savory', 'coffee'],
      dislikedTags: ['scent'],
      hatedTags: ['book'],
      staticSchedule: {
        weekday: { morning: 'hl_gym', afternoon: 'hl_gym', evening: 'hl_pier', night: 'hl_pier' },
        weekend: { morning: 'hl_gym', afternoon: 'hl_park', evening: 'hl_pier', night: 'hl_cafe' },
      },
    }),
  });

  return {
    [mika.id]: mika,
    [ren.id]: ren,
    [noa.id]: noa,
    [devon.id]: devon,
  };
}

export function buildHarborlightWorldState(options: {
  campaignId: string;
  rulesetId?: string;
  seed?: number;
  protagonistName?: string;
  protagonistAge?: number | string;
  protagonistPronouns?: string;
  protagonistGender?: string;
  protagonistProfile?: CharacterAppearance;
  protagonistAppearance?: string;
  protagonistAccentColor?: string;
  protagonistPortraitId?: string;
  protagonistPortraitFit?: 'cover' | 'contain';
  protagonistBackground?: string;
  protagonistVoice?: string;
  protagonistNever?: string;
  explicitProfile?: Partial<LifeProfile>;
  config?: Partial<LifeSimConfig>;
}): GameState {
  const ageCheck = validateAdultAge(options.protagonistAge ?? 23);
  if (!ageCheck.ok) throw new Error(ageCheck.error);

  const seed = options.seed ?? Date.now();
  const lifeSim = {
    ...createInitialLifeSimState(
      { ...DEFAULT_SOL_CONFIG, ...(options.config ?? {}), templateId: 'harborlight' },
      seed,
    ),
    jobs: structuredClone(HARBORLIGHT_JOBS),
    events: structuredClone(HARBORLIGHT_EVENTS),
    indoorNodeIds: [...HARBORLIGHT_INDOOR_NODE_IDS],
  };

  const protagName = options.protagonistName?.trim() || 'Alex';
  const protagProfile = createDefaultLifeProfile({
    age: ageCheck.age,
    pronouns: parsePronounInput(options.protagonistPronouns || 'they/them'),
    genderIdentity: options.protagonistGender?.trim() || undefined,
    orientation: 'open',
    homeNodeId: HARBORLIGHT_START_NODE_ID,
    outfitStyle: 'casual',
    ...(lifeSim.config.contentMode === 'explicit' && options.explicitProfile
      ? options.explicitProfile
      : {}),
  });

  const protagonist = makeSolEntity({
    id: 'pc_protagonist',
    name: protagName,
    isPlayer: true,
    blurb:
      options.protagonistBackground?.trim().slice(0, 140) ||
      'New resident settling into a quiet second-floor studio above Harborlight’s boardwalk.',
    accentColor: options.protagonistAccentColor || '#2f5d8a',
    portraitId: options.protagonistPortraitId,
    portraitFit: options.protagonistPortraitFit,
    voice: options.protagonistVoice?.trim() || undefined,
    never: options.protagonistNever?.trim() || undefined,
    homeNodeId: HARBORLIGHT_START_NODE_ID,
    profile: options.protagonistProfile,
    appearance: options.protagonistAppearance,
    lifeProfile: protagProfile,
  });

  const cast = createHarborlightCast();
  const entities: Record<string, Entity> = {
    pc_protagonist: protagonist,
    ...cast,
  };

  const nodes = createHarborlightNodes();
  const clock = createInitialClock({ day: 1, hour: 8, minute: 0 });
  const portraitOverrides: GameStateSnapshot['portraitOverrides'] = {};
  if (options.protagonistPortraitId) {
    portraitOverrides.pc_protagonist = {
      portraitId: options.protagonistPortraitId,
      fit: options.protagonistPortraitFit ?? 'cover',
    };
  }

  const snapshot: GameStateSnapshot = {
    version: 1,
    campaignId: options.campaignId,
    campaignName: 'Harborlight Town',
    rulesetId: options.rulesetId ?? 'mmorpg_v1',
    gameMode: 'slice_of_life',
    worldPackId: SANDBOX_WORLD_PACK_ID,
    startNodeId: HARBORLIGHT_START_NODE_ID,
    worldConfig: {
      genre: 'Slice of Life',
      tone: 'Cozy coastal daily life',
      worldBible:
        'Harborlight Town is a small coastal town of brick cafes, cedar bookstores, low-tide parks, a quiet library, seawall gym, and string-lit sunset pier. All residents are adults (18+).',
      startingCurrency: 180,
      races: [],
      classes: [],
      rulesetOverrides: {
        presetId: 'custom',
        genreLabel: 'Slice of Life',
        currencyName: 'Coins',
        currencyShortLabel: '¢',
        poolLabels: { hp: 'Energy', mp: 'Mood' },
      },
    },
    playMode: 'narrative',
    autoRoll: false,
    rngSeed: seed,
    turnCount: 0,
    currentNodeId: HARBORLIGHT_START_NODE_ID,
    visitedNodeIds: nodes.map((n) => n.id),
    dialogueFlags: [],
    clock,
    currencies: { gold: 180 },
    partyIds: ['pc_protagonist'],
    benchedCompanionIds: [],
    entities,
    inventory: [
      { itemId: 'sol_pastry', qty: 1 },
      { itemId: 'sol_scarf', qty: 1 },
    ],
    shopStock: structuredClone(HARBORLIGHT_SHOPS),
    bounties: createStarterErrands(1),
    nodeGatherReadyDay: {},
    nodeChestLooted: {},
    combat: null,
    pendingRoll: null,
    feed: [],
    codex: [],
    portraitOverrides,
    nodeBackgroundOverrides: {},
    uiPrefs: { ...DEFAULT_UI_PREFS },
    chapterSummaries: [],
    campaignUsage: { ...EMPTY_USAGE_TOTALS },
    dynamicItems: structuredClone(HARBORLIGHT_ITEMS),
    ambientNpcState: {},
    dynamicNodes: nodes,
    resolvedExitTargets: [],
    storyArcs: [],
    lifeSim,
    nextIdCounter: 100,
  };

  const withIntro = appendFeed(
    snapshot,
    'narration',
    `${protagName} unlocks the second-floor windows of Boardwalk Studio. Salt air rolls in across ${SEASON_LABELS[lifeSim.season]} morning light (${WEATHER_LABELS[lifeSim.weather]}). Unpacked boxes lean by the sofa, a spare Harbor Scarf hangs on the door hook, and the town waits below — free to wander at your own pace.`,
    { pills: ['Harborlight Town', `${SEASON_LABELS[lifeSim.season]} 1`] },
  );

  return {
    ...withIntro,
    previousState: null,
  };
}

export function buildCustomSolWorldState(
  draft: CustomWorldDraft,
  baseRuleset: Ruleset,
  options: { campaignId: string; seed?: number },
): GameState {
  const solCfg: LifeSimConfig = {
    ...DEFAULT_SOL_CONFIG,
    ...(draft.solConfig ?? {}),
  };

  if (solCfg.templateId === 'harborlight') {
    return buildHarborlightWorldState({
      campaignId: options.campaignId,
      rulesetId: baseRuleset.id,
      seed: options.seed,
      protagonistName: draft.protagonist.name,
      protagonistAge: draft.protagonist.profile?.age ?? draft.protagonist.age,
      protagonistPronouns: draft.protagonist.pronouns,
      protagonistGender: draft.protagonist.profile?.gender,
      protagonistProfile: draft.protagonist.profile,
      protagonistAppearance: draft.protagonist.appearance,
      protagonistAccentColor: draft.protagonist.accentColor,
      protagonistPortraitId: draft.protagonist.portraitId,
      protagonistPortraitFit: draft.protagonist.portraitFit,
      protagonistBackground: draft.protagonist.background,
      protagonistVoice: draft.protagonist.voice,
      protagonistNever: draft.protagonist.never,
      explicitProfile: draft.protagonist.explicitProfile,
      config: solCfg,
    });
  }

  if (solCfg.templateId === 'aoi_hill') {
    const aoiAge = validateAdultAge(draft.protagonist.profile?.age ?? draft.protagonist.age);
    if (!aoiAge.ok) throw new Error(`Protagonist: ${aoiAge.error}`);
    return buildAoiHillWorldState({
      campaignId: options.campaignId,
      rulesetId: baseRuleset.id,
      campaignName: 'Aoi Hill Sharehouse',
      seed: options.seed,
      protagonistName: draft.protagonist.name,
      protagonistAge: aoiAge.age,
      protagonistPronouns: draft.protagonist.pronouns,
      protagonistGender: draft.protagonist.profile?.gender,
      protagonistProfile: draft.protagonist.profile,
      protagonistAppearance: draft.protagonist.appearance,
      protagonistAccentColor: draft.protagonist.accentColor,
      protagonistPortraitId: draft.protagonist.portraitId,
      protagonistPortraitFit: draft.protagonist.portraitFit,
      protagonistBackground: draft.protagonist.background,
      protagonistVoice: draft.protagonist.voice,
      protagonistNever: draft.protagonist.never,
      explicitProfile: draft.protagonist.explicitProfile,
      config: solCfg,
    });
  }

  // Validate protagonist adult age strictly before creating custom SoL world
  const ageRaw = draft.protagonist.profile?.age ?? draft.protagonist.age;
  const ageCheck = validateAdultAge(ageRaw);
  if (!ageCheck.ok) {
    throw new Error(`Protagonist: ${ageCheck.error}`);
  }

  const seed = options.seed ?? Date.now();
  const lifeSim = createInitialLifeSimState(solCfg, seed);
  const worldName = draft.worldName.trim() || 'Cozy Town';
  const startNodeId = 'sol_origin';
  const startLocName = draft.startingLocationName.trim() || 'Home Studio';
  const startLocDesc =
    draft.startingLocationDesc.trim() ||
    draft.worldBible.trim().slice(0, 260) ||
    'A quiet room with sunlit windows and room to breathe.';

  const protagName = draft.protagonist.name.trim() || 'Alex';
  const protagProfile = createDefaultLifeProfile({
    age: ageCheck.age,
    pronouns: parsePronounInput(draft.protagonist.pronouns || 'they/them'),
    genderIdentity: draft.protagonist.profile?.gender?.trim() || undefined,
    orientation: 'open',
    homeNodeId: startNodeId,
    outfitStyle: 'casual',
    ...(solCfg.contentMode === 'explicit' && draft.protagonist.explicitProfile
      ? draft.protagonist.explicitProfile
      : {}),
  });

  const entities: Record<string, Entity> = {
    pc_protagonist: makeSolEntity({
      id: 'pc_protagonist',
      name: protagName,
      isPlayer: true,
      blurb: draft.protagonist.background.trim().slice(0, 140) || 'Protagonist',
      accentColor: draft.protagonist.accentColor || '#2f5d8a',
      portraitId: draft.protagonist.portraitId,
      portraitFit: draft.protagonist.portraitFit,
      homeNodeId: startNodeId,
      profile: draft.protagonist.profile,
      appearance: draft.protagonist.appearance,
      voice: draft.protagonist.voice.trim() || undefined,
      never: draft.protagonist.never.trim() || undefined,
      lifeProfile: protagProfile,
    }),
  };

  const portraitOverrides: GameStateSnapshot['portraitOverrides'] = {};
  if (draft.protagonist.portraitId) {
    portraitOverrides.pc_protagonist = {
      portraitId: draft.protagonist.portraitId,
      fit: draft.protagonist.portraitFit ?? 'cover',
    };
  }

  const seenVenueIds = new Set<string>([startNodeId]);
  const extraVenueDefs = (draft.solVenues ?? [])
    .filter((v) => v.name.trim())
    .map((v, idx) => {
      const baseId = (v.id || `venue_${idx + 1}`).trim();
      let id = baseId;
      let n = 2;
      while (seenVenueIds.has(id)) id = `${baseId}_${n++}`;
      seenVenueIds.add(id);
      return { ...v, id };
    });
  const allVenueIds = [startNodeId, ...extraVenueDefs.map((v) => v.id)];

  const inferPronounsFromGender = (gender?: string): string => {
    const g = (gender ?? '').trim().toLowerCase();
    if (/\b(woman|female|trans woman|femme|lady)\b/.test(g)) return 'she/her';
    if (/\b(man|male|trans man|masc|gentleman)\b/.test(g)) return 'he/him';
    return 'they/them';
  };

  draft.people.forEach((person, idx) => {
    const cleanName = person.name.trim();
    if (!cleanName) return;
    const npcAgeCheck = validateAdultAge(person.profile?.age);
    if (!npcAgeCheck.ok) {
      throw new Error(`${cleanName}: ${npcAgeCheck.error}`);
    }
    const id = `sol_npc_${idx + 1}`;
    const meta = person.lifeMeta;
    const home = allVenueIds[idx % allVenueIds.length] ?? startNodeId;
    const alt = allVenueIds[(idx + 1) % allVenueIds.length] ?? startNodeId;
    entities[id] = makeSolEntity({
      id,
      name: cleanName,
      blurb: person.blurb.trim() || meta?.occupation || 'Neighbor',
      accentColor: ['#d0705a', '#4e79a7', '#5a9465', '#8a6aa8'][idx % 4],
      portraitId: person.portraitId,
      homeNodeId: home,
      profile: person.profile,
      voice: person.voice.trim() || undefined,
      never: person.never.trim() || undefined,
      samples: person.samples
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      lifeProfile: createDefaultLifeProfile({
        age: npcAgeCheck.age,
        pronouns: parsePronounInput(meta?.pronouns || inferPronounsFromGender(person.profile?.gender)),
        genderIdentity: person.profile?.gender?.trim() || undefined,
        orientation: 'open',
        homeNodeId: home,
        occupation: meta?.occupation,
        bio: person.blurb.trim() || undefined,
        birthday: meta?.birthday,
        lovedTags: meta?.lovedTags,
        likedTags: meta?.likedTags,
        dislikedTags: meta?.dislikedTags,
        staticSchedule: {
          weekday: { morning: home, afternoon: alt, evening: home, night: startNodeId },
          weekend: { morning: startNodeId, afternoon: alt, evening: home, night: home },
        },
        ...(solCfg.contentMode === 'explicit' && meta?.explicitProfile ? meta.explicitProfile : {}),
      }),
    });
    if (person.portraitId) {
      portraitOverrides[id] = { portraitId: person.portraitId, fit: 'cover' };
    }
  });

  const nodes: WorldNode[] = [
    {
      id: startNodeId,
      name: startLocName,
      region: draft.startingRegion.trim() || worldName,
      description: startLocDesc,
      safeZone: true,
      nodeType: 'town',
      innCost: 0,
      exits: extraVenueDefs.map((v) => ({ toNodeId: v.id, label: v.name, travelMinutes: 0 })),
      ambientNpcs: [],
      encounterTable: [],
      backgroundId: draft.startingBackgroundId,
    },
    ...extraVenueDefs.map((v) => ({
      id: v.id,
      name: v.name.trim(),
      region: draft.startingRegion.trim() || worldName,
      description: v.description.trim() || `${v.name.trim()} in ${worldName}.`,
      safeZone: true,
      nodeType: 'town' as const,
      exits: [
        { toNodeId: startNodeId, label: startLocName, travelMinutes: 0 },
        ...extraVenueDefs
          .filter((other) => other.id !== v.id)
          .slice(0, 3)
          .map((other) => ({ toNodeId: other.id, label: other.name, travelMinutes: 0 })),
      ],
      ambientNpcs: [],
      encounterTable: [],
    })),
  ];

  const customJobs: JobDef[] = [];
  const seenJobIds = new Set<string>();
  const venueIdByName = new Map(nodes.map((n) => [n.name.trim().toLowerCase(), n.id]));
  for (const [idx, j] of (draft.solJobs ?? []).entries()) {
    const title = j.title.trim();
    if (!title) continue;
    const rawId =
      (j.id || `job_${idx + 1}`).trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') ||
      `job_${idx + 1}`;
    let id = rawId;
    let n = 2;
    while (seenJobIds.has(id)) id = `${rawId}_${n++}`;
    seenJobIds.add(id);
    const rawVenue = (j.venueId ?? '').trim();
    const venueNodeId = allVenueIds.includes(rawVenue)
      ? rawVenue
      : venueIdByName.get(rawVenue.toLowerCase()) ?? startNodeId;
    const venueName = nodes.find((node) => node.id === venueNodeId)?.name ?? startLocName;
    customJobs.push({
      id,
      title,
      venueNodeId,
      statKey: j.statKey,
      basePay: Math.max(10, Math.round(Number(j.basePay) || 60)),
      tipMin: 10,
      tipMax: 30,
      energyCost: 28,
      statXp: 35,
      description: `Part-time shift at ${venueName}.`,
    });
  }

  const customLifeSim = {
    ...lifeSim,
    jobs: customJobs,
    events: [] as LifeEventDef[],
    indoorNodeIds: allVenueIds,
  };

  const snapshot: GameStateSnapshot = {
    version: 1,
    campaignId: options.campaignId,
    campaignName: worldName,
    rulesetId: baseRuleset.id,
    gameMode: 'slice_of_life',
    worldPackId: SANDBOX_WORLD_PACK_ID,
    startNodeId,
    worldConfig: {
      genre: draft.genre.trim() || 'Slice of Life',
      tone: draft.tone.trim() || 'Cozy everyday life',
      worldBible: draft.worldBible.trim(),
      startingCurrency: Math.max(0, Math.floor(Number(draft.mechanics.startingCurrency) || 180)),
      initialEntities: structuredClone(entities),
      initialPartyIds: ['pc_protagonist'],
      initialStartNode: structuredClone(nodes[0]),
      initialNodes: structuredClone(nodes),
      initialItems: structuredClone(HARBORLIGHT_ITEMS),
      initialShopStock: {},
      initialInventory: structuredClone(HARBORLIGHT_ITEMS.slice(0, 1).map((i) => ({ itemId: i.id, qty: 1 }))),
      races: [],
      classes: [],
      rulesetOverrides: {
        presetId: 'custom',
        genreLabel: draft.genre.trim() || 'Slice of Life',
        currencyName: 'Coins',
        currencyShortLabel: '¢',
        poolLabels: { hp: 'Energy', mp: 'Mood' },
      },
    },
    playMode: 'narrative',
    autoRoll: false,
    rngSeed: seed,
    turnCount: 0,
    currentNodeId: startNodeId,
    visitedNodeIds: [startNodeId],
    dialogueFlags: [],
    clock: createInitialClock({ day: 1, hour: 8, minute: 0 }),
    currencies: { gold: Math.max(0, Math.floor(Number(draft.mechanics.startingCurrency) || 180)) },
    partyIds: ['pc_protagonist'],
    benchedCompanionIds: [],
    entities,
    inventory: structuredClone(HARBORLIGHT_ITEMS.slice(0, 1).map((i) => ({ itemId: i.id, qty: 1 }))),
    shopStock: {},
    bounties: [],
    nodeGatherReadyDay: {},
    nodeChestLooted: {},
    combat: null,
    pendingRoll: null,
    feed: [],
    codex: [],
    portraitOverrides,
    nodeBackgroundOverrides: draft.startingBackgroundId ? { [startNodeId]: draft.startingBackgroundId } : {},
    uiPrefs: { ...DEFAULT_UI_PREFS },
    chapterSummaries: [],
    campaignUsage: { ...EMPTY_USAGE_TOTALS },
    dynamicItems: structuredClone(HARBORLIGHT_ITEMS),
    ambientNpcState: {},
    dynamicNodes: nodes,
    resolvedExitTargets: [],
    storyArcs: [],
    lifeSim: customLifeSim,
    nextIdCounter: 100,
  };

  const opening =
    draft.openingNarration.trim() ||
    `${protagName} steps into ${startLocName} on a quiet ${SEASON_LABELS[lifeSim.season]} morning (${WEATHER_LABELS[lifeSim.weather]}).`;
  const withIntro = appendFeed(snapshot, 'narration', opening, {
    pills: [worldName, `${SEASON_LABELS[lifeSim.season]} 1`],
  });

  return {
    ...withIntro,
    previousState: null,
  };
}

export const HARBORLIGHT_INDOOR_NODE_IDS: string[] = [
  'hl_home',
  'hl_cafe',
  'hl_bookstore',
  'hl_library',
  'hl_gym',
];

export const HARBORLIGHT_JOBS: JobDef[] = [
  {
    id: 'job_cafe',
    title: 'Beacon Roast Barista',
    venueNodeId: 'hl_cafe',
    statKey: 'charm',
    basePay: 65,
    tipMin: 10,
    tipMax: 35,
    energyCost: 28,
    statXp: 35,
    coworkerNpcId: 'sol_mika',
    description: 'Pull espresso shots and remember regulars during the harbor rush.',
  },
  {
    id: 'job_bookstore',
    title: 'Saltwind Archivist',
    venueNodeId: 'hl_bookstore',
    statKey: 'wit',
    basePay: 65,
    tipMin: 10,
    tipMax: 35,
    energyCost: 26,
    statXp: 35,
    coworkerNpcId: 'sol_ren',
    description: 'Shelve rare editions, wrap orders, and curate the coastal display table.',
  },
  {
    id: 'job_gym',
    title: 'Seawall Deck Hand',
    venueNodeId: 'hl_gym',
    statKey: 'fitness',
    basePay: 65,
    tipMin: 10,
    tipMax: 35,
    energyCost: 30,
    statXp: 35,
    coworkerNpcId: 'sol_devon',
    description: 'Prep lap lanes, check gear logs, and keep the seawall deck spotless.',
  },
];

export const HARBORLIGHT_EVENTS: LifeEventDef[] = [
  // Mika Sato — Heart Events T2-T5
  {
    id: 'ev_mika_t2',
    title: 'After-Hours Pour Over',
    kind: 'heart',
    entityId: 'sol_mika',
    venueNodeId: 'hl_cafe',
    requiredTier: 2,
    summary: 'Mika flips the sign to Closed and slides two ceramic mugs across the counter to test a secret roast.',
    choices: [
      { id: 'mika_t2_honest', label: 'Give honest tasting notes', statCheck: { stat: 'wit', minLevel: 2 }, setsFlag: 'mika_t2_honest', bondDelta: 35, moodDelta: 8, advancesTier: true, outcomeText: 'Mika grins and scribbles your notes directly on the chalkboard menu.' },
      { id: 'mika_t2_warm', label: 'Toast to quiet evenings', setsFlag: 'mika_t2_warm', bondDelta: 25, moodDelta: 10, advancesTier: true, outcomeText: 'She laughs softly and leans her elbows on the cedar bar beside you.' },
    ],
  },
  {
    id: 'ev_mika_t3',
    title: 'Old Harbor Vinyl',
    kind: 'heart',
    entityId: 'sol_mika',
    venueNodeId: 'hl_pier',
    requiredTier: 3,
    summary: 'Under Sunset Pier string lights, Mika admits she almost moved inland before opening Beacon Roast.',
    choices: [
      { id: 'mika_t3_stay', label: 'Glad you stayed in Harborlight', setsFlag: 'mika_t3_stayed', bondDelta: 35, moodDelta: 8, advancesTier: true, outcomeText: 'Her shoulders relax. "Yeah. Starting to feel glad about it too."' },
      { id: 'mika_t3_dream', label: 'Ask where she’d still visit', setsFlag: 'mika_t3_wander', bondDelta: 30, moodDelta: 6, advancesTier: true, outcomeText: 'She paints half a map in the air with both hands over the dark tide.' },
    ],
  },
  {
    id: 'ev_mika_t4',
    title: 'Midnight Bakery Run',
    kind: 'heart',
    entityId: 'sol_mika',
    venueNodeId: 'hl_cafe',
    requiredTier: 4,
    summary: 'A power flicker pushes closing late; Mika invites you into the warm back kitchen while ovens cool.',
    choices: [
      { id: 'mika_t4_help', label: 'Pack boxes side by side', setsFlag: 'mika_t4_partnered', bondDelta: 40, moodDelta: 10, advancesTier: true, outcomeText: 'Flour smudges both cuffs; she laughs until the harbor lights blink back on.' },
      { id: 'mika_t4_tease', label: 'Steal the first warm croissant', setsFlag: 'mika_t4_playful', bondDelta: 35, moodDelta: 12, advancesTier: true, outcomeText: '"Unbelievable!" — she tears the other half and steals your sleeve.' },
    ],
  },
  {
    id: 'ev_mika_t5',
    title: 'Your Mug on the Shelf',
    kind: 'heart',
    entityId: 'sol_mika',
    venueNodeId: 'hl_cafe',
    requiredTier: 5,
    summary: 'Mika hangs a hand-thrown stoneware mug on the reserved regulars’ hook — right beside her own.',
    choices: [
      { id: 'mika_t5_keep', label: 'Promise not to break it', setsFlag: 'mika_t5_finale', bondDelta: 40, moodDelta: 15, advancesTier: true, outcomeText: '"No replacements — it’s yours as long as you want a chair here."' },
    ],
  },
  // Ren Takahashi — Heart Events T2-T5
  {
    id: 'ev_ren_t2',
    title: 'The Rain-Stained Margin',
    kind: 'heart',
    entityId: 'sol_ren',
    venueNodeId: 'hl_bookstore',
    requiredTier: 2,
    summary: 'Ren shares a decades-old town almanac tucked behind Saltwind’s cedar ladder.',
    choices: [
      { id: 'ren_t2_read', label: 'Read aloud together', setsFlag: 'ren_t2_shared', bondDelta: 30, moodDelta: 8, advancesTier: true, outcomeText: 'He listens with his chin resting on one hand, quieter and warmer than usual.' },
      { id: 'ren_t2_ask', label: 'Ask about his favorite margin note', statCheck: { stat: 'empathy', minLevel: 2 }, setsFlag: 'ren_t2_empathy', bondDelta: 38, moodDelta: 10, advancesTier: true, outcomeText: 'He smiles faintly and shows you the page he folded twice.' },
    ],
  },
  {
    id: 'ev_ren_t3',
    title: 'Skylight Silence',
    kind: 'heart',
    entityId: 'sol_ren',
    venueNodeId: 'hl_library',
    requiredTier: 3,
    summary: 'Rain drums above the reading room as Ren confesses he worries about letting Saltwind slip out of date.',
    choices: [
      { id: 'ren_t3_reassure', label: 'Quiet places matter most', setsFlag: 'ren_t3_anchor', bondDelta: 35, moodDelta: 8, advancesTier: true, outcomeText: 'He exhales slowly. "You make that easy to believe."' },
      { id: 'ren_t3_plan', label: 'Pitch a late-night reading shelf', setsFlag: 'ren_t3_idea', bondDelta: 32, moodDelta: 6, advancesTier: true, outcomeText: 'He reaches for a pencil right away, eyes already scanning the wall.' },
    ],
  },
  {
    id: 'ev_ren_t4',
    title: 'Tea Over Maps',
    kind: 'heart',
    entityId: 'sol_ren',
    venueNodeId: 'hl_library',
    requiredTier: 4,
    summary: 'Ren brings two thermoses of roasted green tea and spreads Harborlight’s oldest coastline charts across the oak table.',
    choices: [
      { id: 'ren_t4_stay', label: 'Trace the harbor path together', setsFlag: 'ren_t4_close', bondDelta: 40, moodDelta: 10, advancesTier: true, outcomeText: 'His fingers linger an inch beside yours on the faded ink line.' },
    ],
  },
  {
    id: 'ev_ren_t5',
    title: 'First-Edition Dedication',
    kind: 'heart',
    entityId: 'sol_ren',
    venueNodeId: 'hl_bookstore',
    requiredTier: 5,
    summary: 'Ren presses a clothbound essay collection into your hands — one tiny line written in pencil inside the cover.',
    choices: [
      { id: 'ren_t5_keep', label: 'Keep it close', setsFlag: 'ren_t5_finale', bondDelta: 40, moodDelta: 15, advancesTier: true, outcomeText: '"For the quietest good change this harbor has had."' },
    ],
  },
  // Noa Lind — Heart Events T2-T5
  {
    id: 'ev_noa_t2',
    title: 'Low-Tide Lanterns',
    kind: 'heart',
    entityId: 'sol_noa',
    venueNodeId: 'hl_park',
    requiredTier: 2,
    summary: 'Noa spots rare violet sea anemones right as the evening tide dips past the lower steps.',
    choices: [
      { id: 'noa_t2_sketch', label: 'Sketch them in the fieldbook', setsFlag: 'noa_t2_sketch', bondDelta: 32, moodDelta: 10, advancesTier: true, outcomeText: 'Noa beams and lets you keep the pressed leaf bookmark tucked in the margin.' },
      { id: 'noa_t2_listen', label: 'Ask how they fell for botany', setsFlag: 'noa_t2_story', bondDelta: 30, moodDelta: 8, advancesTier: true, outcomeText: 'They grin and tell the story of turning their kitchen windowsill into a mini nursery.' },
    ],
  },
  {
    id: 'ev_noa_t3',
    title: 'Windbreak Cuttings',
    kind: 'heart',
    entityId: 'sol_noa',
    venueNodeId: 'hl_park',
    requiredTier: 3,
    summary: 'After a windy week, Noa trusts you with helping re-stake the hillside lavender beds before dusk.',
    choices: [
      { id: 'noa_t3_help', label: 'Stay until every row is firm', setsFlag: 'noa_t3_steady', bondDelta: 36, moodDelta: 8, advancesTier: true, outcomeText: 'They brush salt dust off both palms and bump your shoulder warmly.' },
    ],
  },
  {
    id: 'ev_noa_t4',
    title: 'Greenhouse Rain',
    kind: 'heart',
    entityId: 'sol_noa',
    venueNodeId: 'hl_park',
    requiredTier: 4,
    summary: 'A sudden squall traps both of you under the cedar potting awning smelling of wet rosemary.',
    choices: [
      { id: 'noa_t4_stay', label: 'Watch the storm roll over the bay', setsFlag: 'noa_t4_rain', bondDelta: 40, moodDelta: 12, advancesTier: true, outcomeText: 'They hum softly, shoulder warm against yours until blue sky cracks open.' },
    ],
  },
  {
    id: 'ev_noa_t5',
    title: 'Seedlings Named After Us',
    kind: 'heart',
    entityId: 'sol_noa',
    venueNodeId: 'hl_park',
    requiredTier: 5,
    summary: 'Noa plants a new corner cutting right by the overlook bench and hands you the little painted slate marker.',
    choices: [
      { id: 'noa_t5_keep', label: 'Set the marker in place', setsFlag: 'noa_t5_finale', bondDelta: 40, moodDelta: 15, advancesTier: true, outcomeText: '"Every season we come back, it’ll be bigger."' },
    ],
  },
  // Devon Reyes — Heart Events T2-T5
  {
    id: 'ev_devon_t2',
    title: 'Sunset Soundcheck',
    kind: 'heart',
    entityId: 'sol_devon',
    venueNodeId: 'hl_pier',
    requiredTier: 2,
    summary: 'Devon tests three rough chord progressions above the lapping pilings after gym close.',
    choices: [
      { id: 'devon_t2_pick', label: 'Pick the moody minor bridge', setsFlag: 'devon_t2_music', bondDelta: 34, moodDelta: 10, advancesTier: true, outcomeText: 'She laughs loudly and replays it slower just for you.' },
      { id: 'devon_t2_tempo', label: 'Clap a steady seawall rhythm', setsFlag: 'devon_t2_rhythm', bondDelta: 30, moodDelta: 8, advancesTier: true, outcomeText: 'They nod along — "Okay, you’ve got natural timing."' },
    ],
  },
  {
    id: 'ev_devon_t3',
    title: 'After the Last Whistle',
    kind: 'heart',
    entityId: 'sol_devon',
    venueNodeId: 'hl_gym',
    requiredTier: 3,
    summary: 'Sitting on the pool edge with shoes off, Devon admits coaching burns them out when nobody checks on the coach.',
    choices: [
      { id: 'devon_t3_check', label: 'I’ll always check in on you', setsFlag: 'devon_t3_trusted', bondDelta: 36, moodDelta: 10, advancesTier: true, outcomeText: 'A quiet, relieved laugh skips across the tile. "Deal."' },
    ],
  },
  {
    id: 'ev_devon_t4',
    title: 'Harbor Laps at Dusk',
    kind: 'heart',
    entityId: 'sol_devon',
    venueNodeId: 'hl_gym',
    requiredTier: 4,
    summary: 'Empty lanes turn mirror-gold through the high windows; Devon challenges you to a friendly cooldown relay.',
    choices: [
      { id: 'devon_t4_race', label: 'Accept the sprint', statCheck: { stat: 'fitness', minLevel: 2 }, setsFlag: 'devon_t4_race', bondDelta: 40, moodDelta: 12, advancesTier: true, outcomeText: 'Water splashes everywhere as you both collapse laughing at the wall.' },
      { id: 'devon_t4_float', label: 'Trade lanes and talk easy', setsFlag: 'devon_t4_easy', bondDelta: 35, moodDelta: 10, advancesTier: true, outcomeText: 'She drifts beside you, talking soft about next summer’s open-mic night.' },
    ],
  },
  {
    id: 'ev_devon_t5',
    title: 'First Track on the Tape',
    kind: 'heart',
    entityId: 'sol_devon',
    venueNodeId: 'hl_pier',
    requiredTier: 5,
    summary: 'Devon drops a hand-labeled cassette demo into your palm while the pier lights warm the water.',
    choices: [
      { id: 'devon_t5_keep', label: 'Take the tape with a grin', setsFlag: 'devon_t5_finale', bondDelta: 40, moodDelta: 15, advancesTier: true, outcomeText: '"Track one’s yours. You heard every draft anyway."' },
    ],
  },
  // 4 Seasonal Festivals
  {
    id: 'ev_fest_spring',
    title: 'Harbor Blossom Market',
    kind: 'festival',
    season: 'spring',
    dayOfSeason: 12,
    venueNodeId: 'hl_park',
    summary: 'Lanterns and flower stalls line Tidepool Park as bakeries hand out warm honey biscuits.',
    choices: [
      { id: 'fest_sp_browse', label: 'Browse the stalls & taste samples', moodDelta: 18, energyDelta: 10, goldDelta: 25, outcomeText: 'You pick up small keepsakes and a warm lift in spirits from the crowd.' },
    ],
  },
  {
    id: 'ev_fest_summer',
    title: 'Tide Lantern Night',
    kind: 'festival',
    season: 'summer',
    dayOfSeason: 10,
    venueNodeId: 'hl_pier',
    summary: 'Paper floats drift away from Sunset Pier while acoustic guitars play softly down the planks.',
    choices: [
      { id: 'fest_su_float', label: 'Launch a cedar lantern', moodDelta: 22, goldDelta: 20, outcomeText: 'Orange light ripples out toward the breakwater until the whole bay glows.' },
    ],
  },
  {
    id: 'ev_fest_autumn',
    title: 'Saltwind Book Fair',
    kind: 'festival',
    season: 'autumn',
    dayOfSeason: 10,
    venueNodeId: 'hl_bookstore',
    summary: 'Fold-out tables spill out onto the boardwalk with rare zines, tea samples, and autumn chapbooks.',
    choices: [
      { id: 'fest_au_trade', label: 'Swap notes with town readers', moodDelta: 16, goldDelta: 30, outcomeText: 'You score a crisp bookmark stack and a generous stipend for helping stack boxes.' },
    ],
  },
  {
    id: 'ev_fest_winter',
    title: 'Solstice Pier Lights',
    kind: 'festival',
    season: 'winter',
    dayOfSeason: 12,
    venueNodeId: 'hl_pier',
    summary: 'Cocoa steam curls beneath bright pine garlands along the entire harborfront.',
    choices: [
      { id: 'fest_wi_toast', label: 'Share hot cocoa by the rail', moodDelta: 24, energyDelta: 15, outcomeText: 'The bay wind softens under warm lights and quiet laughter.' },
    ],
  },
  // ZZZ-style optional Street Encounters
  {
    id: 'enc_stray_cat',
    title: 'Boardwalk Ginger Cat',
    kind: 'encounter',
    venueNodeId: 'hl_home',
    summary: 'A sleepy ginger cat sunning itself on the mailbox blinks up slowly and bumps your knuckles.',
    choices: [
      { id: 'enc_cat_pet', label: 'Pause for a minute & scratch behind its ears', moodDelta: 8, outcomeText: 'A tiny diesel purr resets your whole morning.' },
      { id: 'enc_cat_wave', label: 'Smile and head on', moodDelta: 3, outcomeText: 'The cat goes right back to dreaming in the sun.' },
    ],
  },
  {
    id: 'enc_cafe_sample',
    title: 'Spare Espresso Shot',
    kind: 'encounter',
    venueNodeId: 'hl_cafe',
    summary: 'A trainee barista waves you over with an extra oat cortado poured just slightly too foamy.',
    choices: [
      { id: 'enc_cafe_drink', label: 'Accept the free test cup', energyDelta: 15, moodDelta: 6, outcomeText: 'Smooth, sweet, and zero cost — great harbor luck.' },
    ],
  },
  {
    id: 'enc_lost_coin',
    title: 'Shiny Token by the Steps',
    kind: 'encounter',
    venueNodeId: 'hl_pier',
    summary: 'A small coin jar tips beside the pier fisherman’s bucket, scattering change across the boards.',
    choices: [
      { id: 'enc_coin_help', label: 'Help scoop them back in', goldDelta: 18, moodDelta: 6, outcomeText: 'He grins and tosses you a lucky handful for the trouble.' },
    ],
  },
  {
    id: 'enc_book_note',
    title: 'Folded Postcard in the Stacks',
    kind: 'encounter',
    venueNodeId: 'hl_library',
    summary: 'An old harbor postcard slips out of a travel guide — encouraging words inked on the back.',
    choices: [
      { id: 'enc_note_read', label: 'Read and tuck it safely back', moodDelta: 10, outcomeText: '"Go slow. The tide remembers who shows up." Nice reminder.' },
    ],
  },
  {
    id: 'enc_tidal_shell',
    title: 'Sea-Glass Find',
    kind: 'encounter',
    venueNodeId: 'hl_park',
    summary: 'Frosted cobalt sea glass glints in the wet pebbles near the low-tide curve.',
    choices: [
      { id: 'enc_glass_keep', label: 'Pocket the sea glass', goldDelta: 15, moodDelta: 8, outcomeText: 'Smooth as silk — a tiny keepsake from the morning tide.' },
    ],
  },
];

/* ============================================================================
   Template #2: Aoi Hill Sharehouse (Campus / Roommates, All Adults 18+)
   ============================================================================ */

export const AOI_HILL_START_NODE_ID = 'ah_living';

export const AOI_HILL_INDOOR_NODE_IDS: string[] = [
  'ah_living',
  'ah_kitchen',
  'ah_cafe',
  'ah_mart',
];

export const AOI_HILL_JOBS: JobDef[] = [
  {
    id: 'ah_job_cafe',
    title: 'Slope Coffee Barista',
    venueNodeId: 'ah_cafe',
    statKey: 'charm',
    basePay: 65,
    tipMin: 10,
    tipMax: 30,
    energyCost: 28,
    statXp: 35,
    coworkerNpcId: 'aoi_hana',
    description: 'Pull espresso tonics and keep late-night cram booths topped up on the hill.',
  },
  {
    id: 'ah_job_mart',
    title: 'Konbini Corner Clerk',
    venueNodeId: 'ah_mart',
    statKey: 'empathy',
    basePay: 62,
    tipMin: 10,
    tipMax: 25,
    energyCost: 26,
    statXp: 35,
    coworkerNpcId: 'aoi_maya',
    description: 'Restock warm buns, ring up evening regulars, and tidy the stationery aisle.',
  },
  {
    id: 'ah_job_campus',
    title: 'Campus Studio Assistant',
    venueNodeId: 'ah_campus',
    statKey: 'wit',
    basePay: 68,
    tipMin: 10,
    tipMax: 30,
    energyCost: 28,
    statXp: 35,
    coworkerNpcId: 'aoi_sora',
    description: 'Label herb trays, organize studio slides, and prep the seminar annex.',
  },
];

export const AOI_HILL_EVENTS: LifeEventDef[] = [
  {
    id: 'ah_fest_spring',
    title: 'Ginkgo Courtyard Fair',
    kind: 'festival',
    season: 'spring',
    dayOfSeason: 12,
    venueNodeId: 'ah_campus',
    summary: 'Food stalls and student art prints line the brick paths across Aoi Campus Quad.',
    choices: [
      { id: 'ah_sp_browse', label: 'Browse the art tables & snacks', moodDelta: 18, energyDelta: 10, goldDelta: 25, outcomeText: 'You pick up a crisp print and catch up with neighbors between stalls.' },
    ],
  },
  {
    id: 'ah_fest_summer',
    title: 'Rooftop Sparkler Night',
    kind: 'festival',
    season: 'summer',
    dayOfSeason: 10,
    venueNodeId: 'ah_rooftop',
    summary: 'Paper lanterns swing above the veranda herbs as everyone shares chilled melon soda.',
    choices: [
      { id: 'ah_su_stay', label: 'Watch the skyline from the rail', moodDelta: 22, goldDelta: 20, outcomeText: 'Warm breeze rolls up the hill while distant fireworks blink past the towers.' },
    ],
  },
  {
    id: 'ah_fest_autumn',
    title: 'Slope Roast Tasting',
    kind: 'festival',
    season: 'autumn',
    dayOfSeason: 10,
    venueNodeId: 'ah_cafe',
    summary: 'Slope Coffee Bar opens its side shutters for pour-over flights and roasted chestnut tarts.',
    choices: [
      { id: 'ah_au_taste', label: 'Sample the autumn flight', moodDelta: 16, goldDelta: 30, outcomeText: 'You vote on the seasonal roast and help pack sample bags for a quick stipend.' },
    ],
  },
  {
    id: 'ah_fest_winter',
    title: 'Kotatsu Nabe Supper',
    kind: 'festival',
    season: 'winter',
    dayOfSeason: 12,
    venueNodeId: 'ah_living',
    summary: 'Steam fogs the veranda glass while the whole sharehouse gathers around a bubbling hot pot.',
    choices: [
      { id: 'ah_wi_toast', label: 'Refill everyone’s bowls', moodDelta: 24, energyDelta: 15, outcomeText: 'Laughter keeps the room warm long after the heater clicks off.' },
    ],
  },
  {
    id: 'ah_enc_kotatsu_tea',
    title: 'Freshly Steeped Hojicha',
    kind: 'encounter',
    venueNodeId: 'ah_living',
    summary: 'Someone left a warm clay pot of roasted green tea under a cozy beside the kotatsu.',
    choices: [
      { id: 'ah_enc_tea_sip', label: 'Pour a small cup', energyDelta: 10, moodDelta: 8, outcomeText: 'Toasty, calm, and just what the afternoon needed.' },
    ],
  },
  {
    id: 'ah_enc_curry_pot',
    title: 'Extra Bowl of Midnight Curry',
    kind: 'encounter',
    venueNodeId: 'ah_kitchen',
    summary: 'A sticky note taped to the rice cooker reads: "Made too much — eat up!"',
    choices: [
      { id: 'ah_enc_curry_eat', label: 'Take a warm bowl', energyDelta: 18, moodDelta: 8, outcomeText: 'Rich spices and zero dishes left in the sink.' },
    ],
  },
  {
    id: 'ah_enc_veranda_breeze',
    title: 'Clear Skyline View',
    kind: 'encounter',
    venueNodeId: 'ah_rooftop',
    summary: 'The wind swept the haze away completely; you can see all the way to the bay from the rail.',
    choices: [
      { id: 'ah_enc_sky_breathe', label: 'Take five quiet minutes', moodDelta: 10, outcomeText: 'Your head feels lighter before you even head back downstairs.' },
    ],
  },
  {
    id: 'ah_enc_cafe_tonic',
    title: 'Test Espresso Tonic',
    kind: 'encounter',
    venueNodeId: 'ah_cafe',
    summary: 'The barista asks if you want to try a spare yuzu espresso tonic poured for fun.',
    choices: [
      { id: 'ah_enc_tonic_try', label: 'Give it a taste', energyDelta: 14, moodDelta: 6, outcomeText: 'Bright citrus, crisp foam, and on the house.' },
    ],
  },
];

export function getSolWorldJobs(state: Pick<GameStateSnapshot, 'lifeSim'>): JobDef[] {
  const life = state.lifeSim;
  if (!life) return [];
  if (Array.isArray(life.jobs)) return life.jobs;
  if (life.config.templateId === 'aoi_hill') return AOI_HILL_JOBS;
  if (life.config.templateId === 'harborlight') return HARBORLIGHT_JOBS;
  return [];
}

export function getSolWorldEvents(state: Pick<GameStateSnapshot, 'lifeSim'>): LifeEventDef[] {
  const life = state.lifeSim;
  if (!life) return [];
  if (Array.isArray(life.events)) return life.events;
  if (life.config.templateId === 'aoi_hill') return AOI_HILL_EVENTS;
  if (life.config.templateId === 'harborlight') return HARBORLIGHT_EVENTS;
  return [];
}

export function createAoiHillNodes(): WorldNode[] {
  return [
    {
      id: 'ah_living',
      name: 'Sharehouse Living Room',
      region: 'Aoi Hill',
      description: 'Low wooden kotatsu, stacked manga crates, cork chore chart, and glass doors opening onto a sunny veranda.',
      safeZone: true,
      nodeType: 'town',
      innCost: 0,
      exits: [
        { toNodeId: 'ah_kitchen', label: 'Shared Kitchen', travelMinutes: 0 },
        { toNodeId: 'ah_rooftop', label: 'Veranda Rooftop', travelMinutes: 0 },
        { toNodeId: 'ah_campus', label: 'Aoi Campus Quad', travelMinutes: 0 },
        { toNodeId: 'ah_cafe', label: 'Slope Coffee Bar', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'ah_kitchen',
      name: 'Shared Kitchen',
      region: 'Aoi Hill',
      description: 'Four mismatched mugs on the drying rack, rice cooker humming, and labeled shelves in the fridge.',
      safeZone: true,
      nodeType: 'town',
      exits: [
        { toNodeId: 'ah_living', label: 'Sharehouse Living Room', travelMinutes: 0 },
        { toNodeId: 'ah_mart', label: 'Konbini Corner', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'ah_rooftop',
      name: 'Veranda Rooftop',
      region: 'Aoi Hill',
      description: 'Laundry lines, potted herbs, and a wide city skyline turning amber every evening.',
      safeZone: true,
      nodeType: 'town',
      exits: [{ toNodeId: 'ah_living', label: 'Sharehouse Living Room', travelMinutes: 0 }],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'ah_campus',
      name: 'Aoi Campus Quad',
      region: 'Aoi Hill',
      description: 'Ginkgo trees lining brick paths between the studio annex, library tower, and student union.',
      safeZone: true,
      nodeType: 'town',
      exits: [
        { toNodeId: 'ah_living', label: 'Sharehouse Living Room', travelMinutes: 0 },
        { toNodeId: 'ah_cafe', label: 'Slope Coffee Bar', travelMinutes: 0 },
        { toNodeId: 'ah_mart', label: 'Konbini Corner', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'ah_cafe',
      name: 'Slope Coffee Bar',
      region: 'Aoi Hill',
      description: 'Tiny counter café halfway up the hill known for iced espresso tonics and late-night cram booths.',
      safeZone: true,
      nodeType: 'shop',
      hasShop: true,
      exits: [
        { toNodeId: 'ah_living', label: 'Sharehouse Living Room', travelMinutes: 0 },
        { toNodeId: 'ah_campus', label: 'Aoi Campus Quad', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
    {
      id: 'ah_mart',
      name: 'Konbini Corner',
      region: 'Aoi Hill',
      description: 'Bright fluorescent aisle stocked with warm buns, chilled green tea, bento trays, and stationery.',
      safeZone: true,
      nodeType: 'shop',
      hasShop: true,
      exits: [
        { toNodeId: 'ah_kitchen', label: 'Shared Kitchen', travelMinutes: 0 },
        { toNodeId: 'ah_campus', label: 'Aoi Campus Quad', travelMinutes: 0 },
      ],
      ambientNpcs: [],
      encounterTable: [],
    },
  ];
}

export function buildAoiHillWorldState(options: {
  campaignId?: string;
  rulesetId?: string;
  campaignName?: string;
  seed?: number;
  protagonistName?: string;
  protagonistPronouns?: string;
  protagonistGender?: string;
  protagonistProfile?: CharacterAppearance;
  protagonistAppearance?: string;
  protagonistAccentColor?: string;
  protagonistPortraitId?: string;
  protagonistPortraitFit?: 'cover' | 'contain';
  protagonistBackground?: string;
  protagonistVoice?: string;
  protagonistNever?: string;
  explicitProfile?: Partial<LifeProfile>;
  protagonistAge?: number;
  config?: Partial<LifeSimConfig>;
}): GameState {
  const ageCheck = validateAdultAge(options.protagonistAge ?? 22);
  if (!ageCheck.ok) {
    throw new Error(ageCheck.error);
  }
  const seed = options.seed ?? 2027;
  const campaignId = options.campaignId ?? `sol_aoi_${seed}`;
  const lifeSim = {
    ...createInitialLifeSimState(
      {
        ...DEFAULT_SOL_CONFIG,
        ...options.config,
        templateId: 'aoi_hill',
      },
      seed,
    ),
    jobs: structuredClone(AOI_HILL_JOBS),
    events: structuredClone(AOI_HILL_EVENTS),
    indoorNodeIds: [...AOI_HILL_INDOOR_NODE_IDS],
  };
  const playerPronouns = parsePronounInput(options.protagonistPronouns ?? 'they/them');
  const player = makeSolEntity({
    id: 'pc_player',
    name: options.protagonistName?.trim() || 'Kai',
    isPlayer: true,
    blurb:
      options.protagonistBackground?.trim().slice(0, 140) ||
      'Just moved into Room 203 of Aoi Hill Sharehouse for the new term.',
    accentColor: options.protagonistAccentColor || '#D0705A',
    portraitId: options.protagonistPortraitId,
    portraitFit: options.protagonistPortraitFit,
    voice: options.protagonistVoice?.trim() || undefined,
    never: options.protagonistNever?.trim() || undefined,
    homeNodeId: AOI_HILL_START_NODE_ID,
    profile: options.protagonistProfile,
    appearance: options.protagonistAppearance,
    lifeProfile: createDefaultLifeProfile({
      age: ageCheck.age,
      pronouns: playerPronouns,
      genderIdentity: options.protagonistGender?.trim() || undefined,
      orientation: 'open',
      occupation: 'Grad Student / Freelancer',
      homeNodeId: AOI_HILL_START_NODE_ID,
      ...(lifeSim.config.contentMode === 'explicit' && options.explicitProfile
        ? options.explicitProfile
        : {}),
    }),
  });

  const makeRoommate = (cfg: {
    id: string;
    name: string;
    age: number;
    pronouns: 'she/her' | 'he/him' | 'they/them' | 'she/they';
    accentColor: string;
    occupation: string;
    blurb: string;
    lovedTags: string[];
    likedTags: string[];
    dislikedTags: string[];
    birthday: { season: 'spring' | 'summer' | 'autumn' | 'winter'; day: number };
    weekday: { morning: string; afternoon: string; evening: string; night: string };
    weekend: { morning: string; afternoon: string; evening: string; night: string };
    voice: string;
  }): Entity => {
    const ent = makeSolEntity({
      id: cfg.id,
      name: cfg.name,
      blurb: cfg.blurb,
      accentColor: cfg.accentColor,
      voice: cfg.voice,
      never: 'Never breaks roommate respect or ignores stated boundaries.',
      homeNodeId: AOI_HILL_START_NODE_ID,
      lifeProfile: {
        age: cfg.age,
        pronouns: PRONOUN_PRESETS[cfg.pronouns],
        occupation: cfg.occupation,
        bio: cfg.blurb,
        homeNodeId: AOI_HILL_START_NODE_ID,
        favoriteDateSpot: 'ah_rooftop',
        birthday: cfg.birthday,
        lovedTags: cfg.lovedTags,
        likedTags: cfg.likedTags,
        dislikedTags: cfg.dislikedTags,
        staticSchedule: { weekday: cfg.weekday, weekend: cfg.weekend },
      },
    });
    return {
      ...ent,
      relationship: {
        bond: 40,
        tier: 0,
        ready: false,
        status: 'acquaintance',
        met: true, // Already Known roommate start!
        hangoutsCompleted: 0,
        dailyBondGain: 0,
        dailyGiftGiven: false,
        dailyAdviseDone: false,
        discoveredTags: [],
        discoveredMatrix: {},
        milestones: [{ id: `ms_${cfg.id}_room`, tier: 0, day: 1, label: 'Sharehouse roommate' }],
      },
    };
  };

  const roommates = [
    makeRoommate({
      id: 'aoi_hana',
      name: 'Hana Morita',
      age: 22,
      pronouns: 'she/her',
      accentColor: '#D97B6C',
      occupation: 'Architecture Senior',
      blurb: 'Runs the sharehouse coffee pot, leaves clean blueprint rolls by the kotatsu, and hates cluttered sinks.',
      lovedTags: ['coffee', 'art'],
      likedTags: ['cozy', 'sweet'],
      dislikedTags: ['fitness'],
      birthday: { season: 'spring', day: 8 },
      weekday: { morning: 'ah_kitchen', afternoon: 'ah_campus', evening: 'ah_living', night: 'ah_rooftop' },
      weekend: { morning: 'ah_cafe', afternoon: 'ah_living', evening: 'ah_rooftop', night: 'ah_living' },
      voice: 'Direct, dry humor, warm when someone actually does the dishes.',
    }),
    makeRoommate({
      id: 'aoi_kenji',
      name: 'Kenji Watanabe',
      age: 24,
      pronouns: 'he/him',
      accentColor: '#5D89B3',
      occupation: 'Night-Shift Sound Tech',
      blurb: 'Sleeps late, cooks giant midnight curry pots, and repairs anyone’s headphones for free.',
      lovedTags: ['music', 'savory'],
      likedTags: ['snack', 'warm'],
      dislikedTags: ['sweet'],
      birthday: { season: 'autumn', day: 6 },
      weekday: { morning: 'ah_living', afternoon: 'ah_cafe', evening: 'ah_kitchen', night: 'ah_rooftop' },
      weekend: { morning: 'ah_kitchen', afternoon: 'ah_campus', evening: 'ah_rooftop', night: 'ah_living' },
      voice: 'Calm, slightly sleepy, generous with snacks and music recommendations.',
    }),
    makeRoommate({
      id: 'aoi_sora',
      name: 'Sora Takahashi',
      age: 21,
      pronouns: 'they/them',
      accentColor: '#5D9B7E',
      occupation: 'Botany Lab Assistant',
      blurb: 'Tends every herb pot on the veranda roof and remembers every roommate’s exam week.',
      lovedTags: ['botanical', 'tea'],
      likedTags: ['book', 'cozy'],
      dislikedTags: ['coffee'],
      birthday: { season: 'summer', day: 4 },
      weekday: { morning: 'ah_rooftop', afternoon: 'ah_campus', evening: 'ah_mart', night: 'ah_living' },
      weekend: { morning: 'ah_rooftop', afternoon: 'ah_cafe', evening: 'ah_kitchen', night: 'ah_living' },
      voice: 'Gentle, observant, lightly teasing when someone forgets to water their desk plant.',
    }),
    makeRoommate({
      id: 'aoi_maya',
      name: 'Maya Ocampo',
      age: 23,
      pronouns: 'she/they',
      accentColor: '#B8894D',
      occupation: 'Track Coach & Part-Time Clerk',
      blurb: 'Up at dawn jogging Aoi Hill, organizes Sunday house dinners, and always borrows umbrellas.',
      lovedTags: ['fitness', 'snack'],
      likedTags: ['baked', 'music'],
      dislikedTags: ['book'],
      birthday: { season: 'winter', day: 9 },
      weekday: { morning: 'ah_campus', afternoon: 'ah_mart', evening: 'ah_kitchen', night: 'ah_living' },
      weekend: { morning: 'ah_campus', afternoon: 'ah_rooftop', evening: 'ah_living', night: 'ah_living' },
      voice: 'Upbeat, steady energy, checks in naturally after long days.',
    }),
  ];

  const entities: Record<string, Entity> = { [player.id]: player };
  for (const r of roommates) entities[r.id] = r;

  const nodes = createAoiHillNodes();
  const base: GameStateSnapshot = {
    version: 1,
    campaignId,
    campaignName: options.campaignName?.trim() || 'Aoi Hill Sharehouse',
    rulesetId: options.rulesetId ?? 'mmorpg_v1',
    gameMode: 'slice_of_life',
    worldPackId: SANDBOX_WORLD_PACK_ID,
    startNodeId: AOI_HILL_START_NODE_ID,
    worldConfig: {
      genre: 'Slice of Life',
      tone: 'Cozy sharehouse daily life',
      worldBible: 'Aoi Hill Sharehouse — four adult roommates sharing a sunlit hillside house near campus.',
      startingCurrency: 180,
      races: [],
      classes: [],
      rulesetOverrides: {
        presetId: 'custom',
        genreLabel: 'Slice of Life',
        currencyName: 'Coins',
        currencyShortLabel: '¢',
        poolLabels: { hp: 'Energy', mp: 'Mood' },
      },
    },
    playMode: 'narrative',
    autoRoll: false,
    rngSeed: seed,
    turnCount: 0,
    currentNodeId: AOI_HILL_START_NODE_ID,
    visitedNodeIds: [AOI_HILL_START_NODE_ID],
    dialogueFlags: [],
    clock: createInitialClock({ day: 1, hour: 8, minute: 0 }),
    currencies: { gold: 180 },
    partyIds: [player.id],
    benchedCompanionIds: [],
    entities,
    inventory: [
      { itemId: 'sol_coffee', qty: 1 },
      { itemId: 'sol_pastry', qty: 1 },
      { itemId: 'sol_bookmark', qty: 1 },
    ],
    shopStock: {
      ah_cafe: [
        { itemId: 'sol_coffee', baseQty: 6, currentQty: 6 },
        { itemId: 'sol_matcha', baseQty: 6, currentQty: 6 },
        { itemId: 'sol_pastry', baseQty: 5, currentQty: 5 },
      ],
      ah_mart: [
        { itemId: 'sol_bento', baseQty: 6, currentQty: 6 },
        { itemId: 'sol_candle', baseQty: 3, currentQty: 3 },
        { itemId: 'sol_paperback', baseQty: 3, currentQty: 3 },
      ],
    },
    bounties: [],
    dynamicItems: HARBORLIGHT_ITEMS.map((i) => ({ ...i })),
    nodeGatherReadyDay: {},
    nodeChestLooted: {},
    combat: null,
    pendingRoll: null,
    feed: [],
    codex: [],
    portraitOverrides: {},
    nodeBackgroundOverrides: {},
    uiPrefs: { ...DEFAULT_UI_PREFS },
    chapterSummaries: [],
    campaignUsage: { ...EMPTY_USAGE_TOTALS },
    dynamicNodes: nodes,
    resolvedExitTargets: nodes.map((n) => n.id),
    storyArcs: [],
    storyDirector: {
      pacing: 'balanced',
      proseLength: 'medium',
      dangerLevel: 'story',
      tensionPhase: 'calm',
      turnsSinceArcBeat: 0,
      turnsSinceEncounter: 0,
      authorNote: '',
      pendingNudge: null,
    },
    storyClocks: [],
    nextIdCounter: 200,
    lifeSim,
  };

  const withIntro = appendFeed(
    base,
    'narration',
    `Morning sunlight cuts across Aoi Hill Sharehouse as ${player.name} sets the last moving box down beside the kotatsu. (${SEASON_LABELS[lifeSim.season]} ${lifeSim.dayOfSeason} · ${WEATHER_LABELS[lifeSim.weather]})`,
    { pills: ['Aoi Hill Sharehouse', 'Roommates Met'] },
  );

  return { ...withIntro, previousState: null };
}
