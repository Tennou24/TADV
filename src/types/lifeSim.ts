export type TimeSlot = 'morning' | 'afternoon' | 'evening' | 'night';

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

export type Weather = 'sunny' | 'cloudy' | 'rainy' | 'windy' | 'snow';

export type Weekday = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export type ConditionTier = 'slump' | 'normal' | 'good' | 'peak';

export type BondPace = 'story' | 'balanced' | 'slow_burn';

export type SpeechLanguage = 'english' | 'romaji_en';

export type LongVowelStyle = 'macron' | 'ou' | 'oh';

export type ContentMode = 'standard' | 'explicit';

export type SolThemePref = 'auto' | 'cream' | 'lamp';

export type SolTemplateId = 'harborlight' | 'aoi_hill' | 'custom';

export type LifeStatKey = 'charm' | 'wit' | 'craft' | 'fitness' | 'empathy';

export type PairingMode = 'everyone_open' | 'custom_orientations' | 'platonic_only';

export type RelationshipModel = 'monogamous' | 'polyamorous';

export type PronounPreset =
  | 'she/her'
  | 'he/him'
  | 'they/them'
  | 'she/they'
  | 'he/they'
  | 'custom';

export interface StructuredPronouns {
  preset: PronounPreset;
  /** Subject pronoun, e.g. "she", "he", "they" */
  sub: string;
  /** Object pronoun, e.g. "her", "him", "them" */
  obj: string;
  /** Possessive pronoun, e.g. "hers", "his", "theirs" */
  pos: string;
  /** Possessive determiner, e.g. "her", "his", "their" */
  posAdj: string;
  /** Reflexive pronoun, e.g. "herself", "himself", "themself" */
  ref: string;
  /** True when verbs take plural agreement ("they are"), false for singular ("she is") */
  pluralVerb: boolean;
}

export type OrientationTag =
  | 'open'
  | 'straight'
  | 'gay'
  | 'lesbian'
  | 'bi_pan'
  | 'ace_aro'
  | 'custom';

export interface LifeBirthday {
  season: Season;
  day: number;
}

export interface StaticScheduleSlot {
  weekday: Partial<Record<TimeSlot, string>>;
  weekend: Partial<Record<TimeSlot, string>>;
}

export type PreferredTempo = 'gentle' | 'steady' | 'rough' | 'any';

export type ExplicitTempo = 'gentle' | 'steady' | 'rough';

export type SexRoleTag =
  | 'switch'
  | 'dominant'
  | 'submissive'
  | 'service'
  | 'bratty'
  | 'shy'
  | 'playful'
  | 'intense';

export type FinishPref = 'any' | 'inside' | 'pull_out' | 'oral' | 'chest';

export type ClothingState = 'dressed' | 'undone' | 'undressed';

export type ExplicitPositionPreset =
  | 'standing'
  | 'sitting'
  | 'missionary'
  | 'on_top'
  | 'from_behind'
  | 'oral'
  | 'side'
  | 'custom';

export type ExplicitPacing = 'slow_burn' | 'natural' | 'direct';

export type BeatLength = 'short' | 'standard' | 'long';

export type HeatLevel = 0 | 1 | 2 | 3;

export interface LifeProfile {
  /** Strictly required adult numeric age (>= 18). */
  age: number;
  pronouns: StructuredPronouns;
  genderIdentity?: string;
  orientation?: OrientationTag;
  /** Used when pairingMode === 'custom_orientations' and orientation === 'custom' */
  openToGenders?: string[];
  birthday?: LifeBirthday;
  homeNodeId?: string;
  favoriteDateSpot?: string;
  occupation?: string;
  bio?: string;
  outfitStyle?: string;
  lovedTags?: string[];
  likedTags?: string[];
  dislikedTags?: string[];
  hatedTags?: string[];
  /** Static 4-slot venue map stubbed in Stage 1, resolved dynamically in Stage 2. */
  staticSchedule?: StaticScheduleSlot;
  /** Optional Stage 7 explicit preference & sex-personality fields (volatile tail only during activeScene, never BP2). */
  preferredTempo?: PreferredTempo;
  turnOns?: string[];
  kinkTags?: string[];
  dislikes?: string[];
  sensitiveSpots?: string[];
  anatomy?: string;
  sexRole?: SexRoleTag;
  bedsideVoice?: string;
  sexHabits?: string[];
  finishPref?: FinishPref;
}

export type RelationshipStatus =
  | 'unmet'
  | 'acquaintance'
  | 'friend'
  | 'close_friend'
  | 'dating'
  | 'qpp'
  | 'platonic'
  | 'partner'
  | 'tense';

export type GiftReaction = 'loved' | 'liked' | 'neutral' | 'disliked' | 'hated';

export interface RelationshipMilestone {
  id: string;
  tier: number;
  day: number;
  label: string;
}

export interface RelationshipState {
  bond: number;
  tier: 0 | 1 | 2 | 3 | 4 | 5;
  ready: boolean;
  status: RelationshipStatus;
  met: boolean;
  archived?: boolean;
  hangoutsCompleted: number;
  dailyBondGain: number;
  dailyGiftGiven: boolean;
  dailyAdviseDone: boolean;
  lastTierUpDay?: number;
  lastGiftDay?: number;
  lastMetDay?: number;
  tensionReason?: string;
  previousRomanticStatus?: 'dating' | 'qpp' | 'partner';
  discoveredTags?: string[];
  discoveredMatrix?: Record<string, Exclude<GiftReaction, 'neutral'>>;
  milestones?: RelationshipMilestone[];
  adviseSeenIds?: string[];
  lastGiftItemId?: string;
  sameGiftStreak?: number;
  nickname?: string;
  routeFlags?: string[];
  /** Stage 7 Contrast Reveal & kink/turn-on discovery state (hidden unless explicit & Tier 3+). */
  hasExplicitScene?: boolean;
  discoveredTurnOns?: string[];
  discoveredKinks?: string[];
  discoveredDislikes?: string[];
  discoveredSensitiveSpots?: string[];
  discoveredTempo?: boolean;
}

export interface LifeStatProgress {
  level: number;
  xp: number;
}

export type LifeStatsState = Record<LifeStatKey, LifeStatProgress>;

export type PhoneMessageEffect =
  | { type: 'bond'; delta: number }
  | { type: 'mood'; delta: number }
  | { type: 'set_flag'; flag: string }
  | {
      type: 'schedule_invite';
      venueNodeId: string;
      dayOffset: number;
      slot: TimeSlot;
      kind: 'hangout' | 'date';
    }
  | {
      type: 'reveal_hint';
      field: 'lovedTag' | 'likedTag' | 'dislikedTag' | 'birthday' | 'favoriteDateSpot';
      value?: string;
    }
  | { type: 'start_errand'; errandId: string };

export interface PhoneChoice {
  id: string;
  label: string;
  npcFollowUp: string;
  effects?: PhoneMessageEffect[];
}

export interface PhoneMessage {
  id: string;
  sender: 'npc' | 'player' | 'system';
  text: string;
  day: number;
  slot: TimeSlot;
  timestampLabel: string;
  choices?: PhoneChoice[];
  answered?: boolean;
}

export interface PhoneThread {
  entityId: string;
  unread: boolean;
  muted?: boolean;
  lastActivityDay: number;
  lastActivitySlot: TimeSlot;
  messages: PhoneMessage[];
}

export interface PhoneState {
  threads: Record<string, PhoneThread>;
  dailyNpcPingCount: number;
  lastPingDay: number;
  lastPingByEntity: Record<string, number>;
  sentPingIds?: string[];
}

export interface ScheduledDateEntry {
  id: string;
  entityId: string;
  venueNodeId: string;
  day: number;
  slot: TimeSlot;
  kind: 'hangout' | 'date';
  status: 'scheduled' | 'completed' | 'cancelled' | 'missed';
  source?: 'phone' | 'manual';
}

export interface LifeSimConfig {
  templateId: SolTemplateId;
  seasonLength: 14 | 28;
  rentEnabled: boolean;
  weeklyRent: number;
  pairingMode: PairingMode;
  relationshipModel: RelationshipModel;
  bondPace: BondPace;
  speechLanguage: SpeechLanguage;
  longVowelStyle: LongVowelStyle;
  keepHonorifics?: boolean;
  contentMode: ContentMode;
  themePref?: SolThemePref;
  showVibeHints?: boolean;
}

export interface JobProgress {
  level: 1 | 2 | 3 | 4 | 5;
  shiftsCompleted: number;
  enrolled: boolean;
}

export interface RentState {
  lastPaidWeek: number;
  overdueWeeks: number;
  overdueAmount: number;
  totalPaid: number;
  loanBalance?: number;
}

export type StampKey = 'work_shift' | 'train_study' | 'gift_friend' | 'advise_talk' | 'visit_errand';

export interface WeeklyStampCardState {
  weekNumber: number;
  stamps: Record<StampKey, boolean>;
  rewardClaimed: boolean;
}

export interface LifeEventChoice {
  id: string;
  label: string;
  statCheck?: { stat: LifeStatKey; minLevel: number };
  requiresFlag?: string;
  setsFlag?: string;
  bondDelta?: number;
  moodDelta?: number;
  energyDelta?: number;
  goldDelta?: number;
  outcomeText: string;
  advancesTier?: boolean;
}

export interface LifeEventDef {
  id: string;
  title: string;
  kind: 'heart' | 'festival' | 'birthday' | 'encounter' | 'loan';
  entityId?: string;
  venueNodeId?: string;
  requiredTier?: 1 | 2 | 3 | 4 | 5;
  season?: Season;
  dayOfSeason?: number;
  summary: string;
  choices: LifeEventChoice[];
}

export interface JobDef {
  id: string;
  title: string;
  venueNodeId: string;
  statKey: LifeStatKey;
  basePay: number;
  tipMin: number;
  tipMax: number;
  energyCost: number;
  statXp: number;
  coworkerNpcId?: string;
  description: string;
}

export type SceneProfileId = 'date' | 'repair' | 'confession_dtr' | 'comfort_friend' | 'explicit';

export type DateVibe = 'awkward' | 'nice' | 'great' | 'unforgettable';

export type MinigameId = 'order_builder' | 'shelf_match' | 'conversation_deck' | 'rhythm_ring';

export interface SceneBeatAction {
  id: string;
  label: string;
  hint: string;
  progressDelta: number;
  comfortDelta: number;
  intensityDelta: number;
  energyDelta: number;
  cueKeywords: string[];
  isWrap?: boolean;
}

export interface SceneProfile {
  id: SceneProfileId;
  title: string;
  barLabels: {
    progress: string;
    comfort: string;
    intensity: string;
    energy: string;
  };
  phaseNames: [string, string, string, string, string];
  initialBars: {
    progress: number;
    comfort: number;
    intensity: number;
  };
  actions: SceneBeatAction[];
  buildDirectives: (pulse: ScenePulseState) => string[];
}

export interface ScenePulseState {
  profileId: SceneProfileId;
  entityIds: string[];
  venueNodeId: string;
  progress: number;
  comfort: number;
  intensity: number;
  energy: number;
  phase: 0 | 1 | 2 | 3 | 4;
  beatCount: number;
  lastActions: string[];
  completed: boolean;
  outcome?: DateVibe;
  summary?: string;
  minigameResult?: {
    game: MinigameId;
    score: number;
    revealedTag?: string;
  };
}

export interface AnniversaryLog {
  entityId: string;
  day: number;
  label: string;
}

export interface MemoryAlbumEntry {
  id: string;
  title: string;
  day: number;
  season: Season;
  venueNodeId: string;
  entityIds: string[];
  summary: string;
  kind: 'date' | 'heart' | 'festival' | 'anniversary' | 'tier5';
  cgAssetId?: string;
}

export interface KeepsakeRecord {
  id: string;
  entityId: string;
  name: string;
  description: string;
  titleUnlocked: string;
  day: number;
  routeStatus: RelationshipStatus;
}

export interface ActiveExplicitSceneState {
  partnerIds: string[];
  venue: string;
  phase: 0 | 1 | 2 | 3 | 4;
  beatCount: number;
  round: number;
  pacing: ExplicitPacing;
  beatLength: BeatLength;
  tempo: ExplicitTempo;
  position: ExplicitPositionPreset;
  customPosition?: string;
  clothing: Record<string, ClothingState>;
  playerArousal: number;
  partnerArousal: Record<string, number>;
  orgasmCount: {
    player: number;
    partners: Record<string, number>;
  };
  sync: number;
  heat: HeatLevel;
  stamina: number;
  lastActs: string[];
  scene_state: 'active' | 'aftercare' | 'wrapped';
  lastTags: string[];
  targetId: 'all' | string;
  lastDiscoveryNote?: string;
}

export interface LifeSimState {
  config: LifeSimConfig;
  day: number;
  season: Season;
  dayOfSeason: number;
  weekday: Weekday;
  slot: TimeSlot;
  weather: Weather;
  energy: number;
  maxEnergy: number;
  mood: number;
  condition: ConditionTier;
  lateNightFatigue: boolean;
  stats: LifeStatsState;
  activeTitle?: string;
  phone?: PhoneState;
  scheduledDates?: ScheduledDateEntry[];
  jobProgress?: Record<string, JobProgress>;
  rent?: RentState;
  stampCard?: WeeklyStampCardState;
  completedEventIds?: string[];
  eventChoiceHistory?: Record<string, string>;
  activeEventId?: string | null;
  lastEncounterDay?: number;
  activeDate?: ScenePulseState | null;
  activeScene?: ActiveExplicitSceneState | null;
  explicitBeatLength?: BeatLength;
  explicitPacing?: ExplicitPacing;
  showScenePulse?: boolean;
  anniversaryLogs?: AnniversaryLog[];
  memoryAlbum?: MemoryAlbumEntry[];
  keepsakes?: KeepsakeRecord[];
  earnedTitles?: string[];
  jobs?: JobDef[];
  events?: LifeEventDef[];
  indoorNodeIds?: string[];
}
