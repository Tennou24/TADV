import { normalizeContractFields } from './quests';

const OP_NAME_ALIASES: Record<string, string> = {
  start_combat: 'start_encounter',
  begin_combat: 'start_encounter',
  begin_encounter: 'start_encounter',
  trigger_combat: 'start_encounter',
  spawn_enemies: 'add_enemies',
  create_arc: 'start_story_arc',
  create_story_arc: 'start_story_arc',
  add_story_arc: 'start_story_arc',
  update_story_arc: 'advance_story_arc',
  progress_story_arc: 'advance_story_arc',
  add_contract: 'create_contract',
  new_contract: 'create_contract',
  create_bounty: 'create_contract',
  update_contract: 'progress_contract',
  finish_contract: 'complete_contract',
  turn_in_contract: 'complete_contract',
  create_clock: 'start_clock',
  add_clock: 'start_clock',
  advance_clock: 'tick_clock',
  update_clock: 'tick_clock',
  give_item: 'grant_item',
  add_item: 'grant_item',
  take_item: 'remove_item',
  consume_item: 'remove_item',
  add_currency: 'adjust_currency',
  give_gold: 'adjust_currency',
  adjust_gold: 'adjust_currency',
  create_npc: 'spawn_npc',
  add_npc: 'spawn_npc',
  add_memory: 'add_npc_memory',
  record_memory: 'add_npc_memory',
  give_xp: 'grant_xp',
  add_xp: 'grant_xp',
  award_xp: 'grant_xp',
  wait: 'advance_time',
  pass_time: 'advance_time',
};

const SEGMENT_TYPE_ALIASES: Record<string, 'narration' | 'speech'> = {
  narration: 'narration',
  narrative: 'narration',
  narrator: 'narration',
  prose: 'narration',
  speech: 'speech',
  dialogue: 'speech',
  dialog: 'speech',
};

const CODEX_CATEGORY_ALIASES: Record<
  string,
  'lore' | 'location' | 'npc' | 'faction' | 'item' | 'rumor' | 'event'
> = {
  lore: 'lore',
  world: 'lore',
  magic: 'lore',
  system: 'lore',
  rule: 'lore',
  location: 'location',
  place: 'location',
  area: 'location',
  city: 'location',
  town: 'location',
  region: 'location',
  building: 'location',
  landmark: 'location',
  npc: 'npc',
  character: 'npc',
  person: 'npc',
  companion: 'npc',
  enemy: 'npc',
  boss: 'npc',
  faction: 'faction',
  guild: 'faction',
  organization: 'faction',
  group: 'faction',
  clan: 'faction',
  syndicate: 'faction',
  item: 'item',
  weapon: 'item',
  armor: 'item',
  equipment: 'item',
  artifact: 'item',
  relic: 'item',
  rumor: 'rumor',
  rumour: 'rumor',
  clue: 'rumor',
  lead: 'rumor',
  gossip: 'rumor',
  secret: 'rumor',
  event: 'event',
  history: 'event',
  incident: 'event',
  quest: 'event',
  battle: 'event',
  arc: 'event',
};

const ARCHETYPE_ALIASES: Record<
  string,
  'bruiser' | 'skirmisher' | 'caster' | 'tank' | 'support' | 'beast'
> = {
  bruiser: 'bruiser',
  warrior: 'bruiser',
  fighter: 'bruiser',
  brute: 'bruiser',
  brawler: 'bruiser',
  berserker: 'bruiser',
  soldier: 'bruiser',
  bandit: 'bruiser',
  raider: 'bruiser',
  thug: 'bruiser',
  melee: 'bruiser',
  striker: 'bruiser',
  skirmisher: 'skirmisher',
  rogue: 'skirmisher',
  assassin: 'skirmisher',
  archer: 'skirmisher',
  ranger: 'skirmisher',
  sniper: 'skirmisher',
  gunner: 'skirmisher',
  scout: 'skirmisher',
  ranged: 'skirmisher',
  duelist: 'skirmisher',
  ninja: 'skirmisher',
  caster: 'caster',
  mage: 'caster',
  wizard: 'caster',
  sorcerer: 'caster',
  warlock: 'caster',
  necromancer: 'caster',
  shaman: 'caster',
  psion: 'caster',
  hacker: 'caster',
  netrunner: 'caster',
  tank: 'tank',
  knight: 'tank',
  guard: 'tank',
  defender: 'tank',
  juggernaut: 'tank',
  paladin: 'tank',
  heavy: 'tank',
  mech: 'tank',
  golem: 'tank',
  support: 'support',
  healer: 'support',
  cleric: 'support',
  priest: 'support',
  medic: 'support',
  bard: 'support',
  buffer: 'support',
  controller: 'support',
  beast: 'beast',
  monster: 'beast',
  creature: 'beast',
  animal: 'beast',
  undead: 'beast',
  drone: 'beast',
  construct: 'beast',
  swarm: 'beast',
};

const THREAT_ALIASES: Record<
  string,
  'minion' | 'standard' | 'elite' | 'rare' | 'boss' | 'overwhelming'
> = {
  minion: 'minion',
  weak: 'minion',
  low: 'minion',
  fodder: 'minion',
  grunt: 'minion',
  minor: 'minion',
  trivial: 'minion',
  easy: 'minion',
  standard: 'standard',
  normal: 'standard',
  medium: 'standard',
  moderate: 'standard',
  regular: 'standard',
  common: 'standard',
  elite: 'elite',
  hard: 'elite',
  strong: 'elite',
  tough: 'elite',
  major: 'elite',
  champion: 'elite',
  lieutenant: 'elite',
  veteran: 'elite',
  rare: 'rare',
  miniboss: 'rare',
  'mini-boss': 'rare',
  'mini boss': 'rare',
  named: 'rare',
  unique: 'rare',
  boss: 'boss',
  leader: 'boss',
  captain: 'boss',
  master: 'boss',
  overwhelming: 'overwhelming',
  deadly: 'overwhelming',
  extreme: 'overwhelming',
  legendary: 'overwhelming',
  mythic: 'overwhelming',
  impossible: 'overwhelming',
};

const BAND_ALIASES: Record<string, 'Melee' | 'Close' | 'Far'> = {
  melee: 'Melee',
  front: 'Melee',
  pointblank: 'Melee',
  'point-blank': 'Melee',
  closequarters: 'Melee',
  close: 'Close',
  short: 'Close',
  mid: 'Close',
  medium: 'Close',
  near: 'Close',
  midrange: 'Close',
  far: 'Far',
  long: 'Far',
  ranged: 'Far',
  back: 'Far',
  distant: 'Far',
  sniper: 'Far',
};

const ELEMENT_ALIASES: Record<
  string,
  | 'physical'
  | 'fire'
  | 'ice'
  | 'lightning'
  | 'cyber'
  | 'void'
  | 'bleed'
  | 'acid'
  | 'radiant'
  | 'heal'
  | 'shield'
  | 'buff'
  | 'debuff'
> = {
  physical: 'physical',
  kinetic: 'physical',
  blunt: 'physical',
  slash: 'physical',
  slashing: 'physical',
  pierce: 'physical',
  piercing: 'physical',
  steel: 'physical',
  neutral: 'physical',
  none: 'physical',
  earth: 'physical',
  wind: 'physical',
  air: 'physical',
  fire: 'fire',
  flame: 'fire',
  heat: 'fire',
  thermal: 'fire',
  burn: 'fire',
  solar: 'fire',
  pyro: 'fire',
  ice: 'ice',
  frost: 'ice',
  cold: 'ice',
  cryo: 'ice',
  water: 'ice',
  lightning: 'lightning',
  electric: 'lightning',
  electricity: 'lightning',
  shock: 'lightning',
  thunder: 'lightning',
  volt: 'lightning',
  arc: 'lightning',
  cyber: 'cyber',
  tech: 'cyber',
  plasma: 'cyber',
  laser: 'cyber',
  energy: 'cyber',
  emp: 'cyber',
  void: 'void',
  dark: 'void',
  darkness: 'void',
  shadow: 'void',
  necrotic: 'void',
  death: 'void',
  arcane: 'void',
  magic: 'void',
  psychic: 'void',
  psionic: 'void',
  chaos: 'void',
  bleed: 'bleed',
  blood: 'bleed',
  hemorrhage: 'bleed',
  acid: 'acid',
  poison: 'acid',
  toxic: 'acid',
  venom: 'acid',
  corrosive: 'acid',
  bio: 'acid',
  radiant: 'radiant',
  light: 'radiant',
  holy: 'radiant',
  divine: 'radiant',
  sacred: 'radiant',
  heal: 'heal',
  healing: 'heal',
  shield: 'shield',
  barrier: 'shield',
  ward: 'shield',
  buff: 'buff',
  debuff: 'debuff',
  curse: 'debuff',
};

const NODE_TYPE_ALIASES: Record<string, 'town' | 'guild' | 'shop' | 'field' | 'dungeon'> = {
  town: 'town',
  city: 'town',
  village: 'town',
  settlement: 'town',
  hub: 'town',
  district: 'town',
  street: 'town',
  alley: 'town',
  tavern: 'town',
  inn: 'town',
  bar: 'town',
  cafe: 'town',
  plaza: 'town',
  port: 'town',
  harbor: 'town',
  docks: 'town',
  outpost: 'town',
  camp: 'town',
  sanctuary: 'town',
  home: 'town',
  house: 'town',
  apartment: 'town',
  building: 'town',
  guild: 'guild',
  hall: 'guild',
  headquarters: 'guild',
  hq: 'guild',
  faction: 'guild',
  temple: 'guild',
  academy: 'guild',
  school: 'guild',
  office: 'guild',
  shop: 'shop',
  store: 'shop',
  market: 'shop',
  bazaar: 'shop',
  merchant: 'shop',
  vendor: 'shop',
  smithy: 'shop',
  forge: 'shop',
  apothecary: 'shop',
  clinic: 'shop',
  field: 'field',
  wilderness: 'field',
  wilds: 'field',
  forest: 'field',
  woods: 'field',
  plains: 'field',
  road: 'field',
  trail: 'field',
  mountain: 'field',
  hills: 'field',
  swamp: 'field',
  desert: 'field',
  coast: 'field',
  river: 'field',
  park: 'field',
  exterior: 'field',
  dungeon: 'dungeon',
  cave: 'dungeon',
  cavern: 'dungeon',
  ruins: 'dungeon',
  crypt: 'dungeon',
  tomb: 'dungeon',
  sewer: 'dungeon',
  sewers: 'dungeon',
  lair: 'dungeon',
  fortress: 'dungeon',
  castle: 'dungeon',
  tower: 'dungeon',
  vault: 'dungeon',
  bunker: 'dungeon',
  warehouse: 'dungeon',
  lab: 'dungeon',
  laboratory: 'dungeon',
  facility: 'dungeon',
  hideout: 'dungeon',
  stronghold: 'dungeon',
};

const DISCOVER_MODE_ALIASES: Record<string, 'rumor' | 'enter'> = {
  rumor: 'rumor',
  rumour: 'rumor',
  discover: 'rumor',
  discovered: 'rumor',
  unlock: 'rumor',
  reveal: 'rumor',
  hint: 'rumor',
  enter: 'enter',
  visit: 'enter',
  arrive: 'enter',
  travel: 'enter',
  move: 'enter',
  explored: 'enter',
};

const ITEM_TYPE_ALIASES: Record<
  string,
  'weapon' | 'armor' | 'offhand' | 'trinket' | 'consumable' | 'material'
> = {
  weapon: 'weapon',
  sword: 'weapon',
  blade: 'weapon',
  dagger: 'weapon',
  knife: 'weapon',
  axe: 'weapon',
  hammer: 'weapon',
  mace: 'weapon',
  spear: 'weapon',
  bow: 'weapon',
  crossbow: 'weapon',
  staff: 'weapon',
  wand: 'weapon',
  gun: 'weapon',
  pistol: 'weapon',
  rifle: 'weapon',
  firearm: 'weapon',
  armor: 'armor',
  armour: 'armor',
  helmet: 'armor',
  helm: 'armor',
  chest: 'armor',
  chestplate: 'armor',
  vest: 'armor',
  coat: 'armor',
  jacket: 'armor',
  cloak: 'armor',
  robe: 'armor',
  boots: 'armor',
  gloves: 'armor',
  clothing: 'armor',
  outfit: 'armor',
  suit: 'armor',
  offhand: 'offhand',
  'off-hand': 'offhand',
  shield: 'offhand',
  buckler: 'offhand',
  focus: 'offhand',
  tome: 'offhand',
  orb: 'offhand',
  trinket: 'trinket',
  accessory: 'trinket',
  ring: 'trinket',
  amulet: 'trinket',
  necklace: 'trinket',
  pendant: 'trinket',
  charm: 'trinket',
  talisman: 'trinket',
  badge: 'trinket',
  relic: 'trinket',
  implant: 'trinket',
  cyberware: 'trinket',
  gear: 'trinket',
  equipment: 'trinket',
  tool: 'trinket',
  consumable: 'consumable',
  potion: 'consumable',
  elixir: 'consumable',
  tonic: 'consumable',
  food: 'consumable',
  drink: 'consumable',
  ration: 'consumable',
  rations: 'consumable',
  medicine: 'consumable',
  medkit: 'consumable',
  stim: 'consumable',
  bandage: 'consumable',
  scroll: 'consumable',
  grenade: 'consumable',
  bomb: 'consumable',
  drug: 'consumable',
  material: 'material',
  ingredient: 'material',
  component: 'material',
  crafting: 'material',
  reagent: 'material',
  herb: 'material',
  ore: 'material',
  gem: 'material',
  key: 'material',
  quest: 'material',
  quest_item: 'material',
  document: 'material',
  note: 'material',
  letter: 'material',
  misc: 'material',
  miscellaneous: 'material',
  junk: 'material',
  loot: 'material',
  trophy: 'material',
  part: 'material',
  scrap: 'material',
  data: 'material',
};

const RARITY_ALIASES: Record<string, 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'> = {
  common: 'common',
  ordinary: 'common',
  standard: 'common',
  normal: 'common',
  basic: 'common',
  poor: 'common',
  trash: 'common',
  uncommon: 'uncommon',
  fine: 'uncommon',
  good: 'uncommon',
  quality: 'uncommon',
  rare: 'rare',
  superior: 'rare',
  masterwork: 'rare',
  special: 'rare',
  epic: 'epic',
  exotic: 'epic',
  heroic: 'epic',
  unique: 'epic',
  legendary: 'legendary',
  mythic: 'legendary',
  artifact: 'legendary',
  relic: 'legendary',
};

const ROLE_ALIASES: Record<string, 'Tank' | 'Healer' | 'DPS' | 'Support'> = {
  tank: 'Tank',
  defender: 'Tank',
  vanguard: 'Tank',
  knight: 'Tank',
  paladin: 'Tank',
  guard: 'Tank',
  guardian: 'Tank',
  protector: 'Tank',
  healer: 'Healer',
  cleric: 'Healer',
  priest: 'Healer',
  medic: 'Healer',
  doctor: 'Healer',
  nurse: 'Healer',
  druid: 'Healer',
  dps: 'DPS',
  damage: 'DPS',
  striker: 'DPS',
  attacker: 'DPS',
  warrior: 'DPS',
  fighter: 'DPS',
  bruiser: 'DPS',
  rogue: 'DPS',
  assassin: 'DPS',
  archer: 'DPS',
  ranger: 'DPS',
  mage: 'DPS',
  wizard: 'DPS',
  caster: 'DPS',
  gunner: 'DPS',
  sniper: 'DPS',
  mercenary: 'DPS',
  support: 'Support',
  bard: 'Support',
  buffer: 'Support',
  tactician: 'Support',
  scout: 'Support',
  hacker: 'Support',
  netrunner: 'Support',
  engineer: 'Support',
  mechanic: 'Support',
  specialist: 'Support',
  utility: 'Support',
  ally: 'Support',
};

const ARC_TYPE_ALIASES: Record<string, 'main' | 'companion' | 'faction' | 'mystery'> = {
  main: 'main',
  primary: 'main',
  plot: 'main',
  story: 'main',
  world: 'main',
  quest: 'main',
  side: 'main',
  conflict: 'main',
  companion: 'companion',
  personal: 'companion',
  character: 'companion',
  romance: 'companion',
  bond: 'companion',
  ally: 'companion',
  faction: 'faction',
  guild: 'faction',
  political: 'faction',
  politics: 'faction',
  syndicate: 'faction',
  mystery: 'mystery',
  investigation: 'mystery',
  detective: 'mystery',
  intrigue: 'mystery',
  conspiracy: 'mystery',
  secret: 'mystery',
};

const CLOCK_KIND_ALIASES: Record<string, 'threat' | 'mystery' | 'opportunity'> = {
  threat: 'threat',
  danger: 'threat',
  hazard: 'threat',
  countdown: 'threat',
  crisis: 'threat',
  doom: 'threat',
  alert: 'threat',
  suspicion: 'threat',
  escalation: 'threat',
  mystery: 'mystery',
  investigation: 'mystery',
  clue: 'mystery',
  secret: 'mystery',
  research: 'mystery',
  opportunity: 'opportunity',
  progress: 'opportunity',
  project: 'opportunity',
  goal: 'opportunity',
  reward: 'opportunity',
  quest: 'opportunity',
  faction: 'opportunity',
  alliance: 'opportunity',
};

const END_COMBAT_ALIASES: Record<string, 'fled' | 'yielded' | 'parley'> = {
  fled: 'fled',
  flee: 'fled',
  escape: 'fled',
  escaped: 'fled',
  retreat: 'fled',
  retreated: 'fled',
  ran: 'fled',
  yielded: 'yielded',
  yield: 'yielded',
  surrender: 'yielded',
  surrendered: 'yielded',
  mercy: 'yielded',
  spared: 'yielded',
  subdued: 'yielded',
  defeat: 'yielded',
  parley: 'parley',
  truce: 'parley',
  negotiate: 'parley',
  negotiated: 'parley',
  peace: 'parley',
  ceasefire: 'parley',
  deescalate: 'parley',
  resolved: 'parley',
  victory: 'parley',
};

const XP_TIER_ALIASES: Record<string, 'minor' | 'moderate' | 'major'> = {
  minor: 'minor',
  small: 'minor',
  low: 'minor',
  trivial: 'minor',
  light: 'minor',
  moderate: 'moderate',
  medium: 'moderate',
  med: 'moderate',
  standard: 'moderate',
  normal: 'moderate',
  average: 'moderate',
  major: 'major',
  large: 'major',
  high: 'major',
  big: 'major',
  huge: 'major',
  boss: 'major',
  elite: 'major',
  massive: 'major',
};

const REST_KIND_ALIASES: Record<string, 'short' | 'long'> = {
  short: 'short',
  brief: 'short',
  quick: 'short',
  nap: 'short',
  break: 'short',
  breather: 'short',
  long: 'long',
  full: 'long',
  sleep: 'long',
  overnight: 'long',
  inn: 'long',
  camp: 'long',
  extended: 'long',
};

function stripNulls(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v !== null && v !== undefined) out[k] = v;
  }
  return out;
}

function firstNonEmptyString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim().length > 0) return v.trim();
  }
  return undefined;
}

function coerceNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim().length > 0) {
    const n = Number(val.trim());
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function coerceClampedInt(val: unknown, min: number, max: number): number | undefined {
  const n = coerceNumber(val);
  if (n === undefined) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function coerceBool(val: unknown): boolean | undefined {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    if (low === 'true' || low === 'yes' || low === '1') return true;
    if (low === 'false' || low === 'no' || low === '0') return false;
  }
  if (val === 1) return true;
  if (val === 0) return false;
  return undefined;
}

function normalizeStringArray(val: unknown): string[] | undefined {
  if (typeof val === 'string') {
    const parts = val
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.length > 0 ? parts : undefined;
  }
  if (Array.isArray(val)) {
    const parts = val
      .map((item) => (typeof item === 'string' ? item.trim() : typeof item === 'number' ? String(item) : ''))
      .filter(Boolean);
    return parts.length > 0 ? parts : undefined;
  }
  return undefined;
}

function normalizeProfile(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' && v.trim().length > 0) out[k] = v.trim();
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = String(v);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeStatModifiers(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = coerceNumber(v);
    if (n !== undefined) out[k] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeDynamicEnemy(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = stripNulls(raw as Record<string, unknown>);
  const name = firstNonEmptyString(out.name, out.label, out.title, out.type);
  if (!name) return null;
  out.name = name;

  if ('count' in out) {
    const c = coerceClampedInt(out.count, 1, 8);
    if (c !== undefined) out.count = c;
    else delete out.count;
  }
  const lvlRaw = out.levelHint ?? out.level;
  if (lvlRaw !== undefined) {
    const lvl = coerceClampedInt(lvlRaw, 1, 99);
    if (lvl !== undefined) out.levelHint = lvl;
    else delete out.levelHint;
  }
  if (typeof out.archetype === 'string') {
    const mapped = ARCHETYPE_ALIASES[out.archetype.trim().toLowerCase()];
    if (mapped) out.archetype = mapped;
    else delete out.archetype;
  } else if ('archetype' in out) {
    delete out.archetype;
  }
  if (typeof out.threat === 'string') {
    const mapped = THREAT_ALIASES[out.threat.trim().toLowerCase()];
    if (mapped) out.threat = mapped;
    else delete out.threat;
  } else if ('threat' in out) {
    delete out.threat;
  }
  if (typeof out.band === 'string') {
    const mapped = BAND_ALIASES[out.band.trim().toLowerCase().replace(/\s+/g, '')];
    if (mapped) out.band = mapped;
    else delete out.band;
  } else if ('band' in out) {
    delete out.band;
  }
  if (typeof out.element === 'string') {
    const mapped = ELEMENT_ALIASES[out.element.trim().toLowerCase()];
    if (mapped) out.element = mapped;
    else delete out.element;
  } else if ('element' in out) {
    delete out.element;
  }
  return out;
}

function normalizeItemSpec(raw: Record<string, unknown>, minBaseValue: number): Record<string, unknown> {
  const out = stripNulls(raw);
  const name = firstNonEmptyString(out.name, out.title, out.label);
  if (name) out.name = name;

  if (typeof out.type === 'string') {
    const mapped = ITEM_TYPE_ALIASES[out.type.trim().toLowerCase().replace(/\s+/g, '_')];
    if (mapped) out.type = mapped;
    else delete out.type;
  } else if ('type' in out) {
    delete out.type;
  }

  if (typeof out.rarity === 'string') {
    const mapped = RARITY_ALIASES[out.rarity.trim().toLowerCase()];
    if (mapped) out.rarity = mapped;
    else delete out.rarity;
  } else if ('rarity' in out) {
    delete out.rarity;
  }

  const qtyRaw = out.qty ?? out.quantity ?? out.count;
  if (qtyRaw !== undefined) {
    const q = coerceClampedInt(qtyRaw, 1, 20);
    if (q !== undefined) out.qty = q;
    else delete out.qty;
  }

  const bvRaw = out.baseValue ?? out.value ?? out.cost;
  if (bvRaw !== undefined) {
    const bv = coerceClampedInt(bvRaw, minBaseValue, 5000);
    if (bv !== undefined) out.baseValue = bv;
    else delete out.baseValue;
  }

  const poRaw = out.priceOverride ?? out.price;
  if (poRaw !== undefined) {
    const po = coerceClampedInt(poRaw, 1, 5000);
    if (po !== undefined) out.priceOverride = po;
    else delete out.priceOverride;
  }

  if ('statModifiers' in out) {
    const mods = normalizeStatModifiers(out.statModifiers);
    if (mods) out.statModifiers = mods;
    else delete out.statModifiers;
  }

  if ('consumableEffect' in out) {
    if (out.consumableEffect && typeof out.consumableEffect === 'object' && !Array.isArray(out.consumableEffect)) {
      const ce = stripNulls(out.consumableEffect as Record<string, unknown>);
      const nextCe: Record<string, unknown> = {};
      const hp = coerceNumber(ce.hpRestore ?? ce.healHp ?? ce.hp);
      if (hp !== undefined) nextCe.hpRestore = hp;
      const mp = coerceNumber(ce.mpRestore ?? ce.healMp ?? ce.mp);
      if (mp !== undefined) nextCe.mpRestore = mp;
      const cleanse = coerceBool(ce.cleanse);
      if (cleanse !== undefined) nextCe.cleanse = cleanse;
      const inCombat = coerceBool(ce.usableInCombat);
      if (inCombat !== undefined) nextCe.usableInCombat = inCombat;
      const ooc = coerceBool(ce.usableOutOfCombat);
      if (ooc !== undefined) nextCe.usableOutOfCombat = ooc;
      if (Object.keys(nextCe).length > 0) out.consumableEffect = nextCe;
      else delete out.consumableEffect;
    } else {
      delete out.consumableEffect;
    }
  }

  return out;
}

export function normalizeSegment(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const out = stripNulls(raw as Record<string, unknown>);
  if (typeof out.type === 'string') {
    const mapped = SEGMENT_TYPE_ALIASES[out.type.trim().toLowerCase()];
    if (mapped) out.type = mapped;
  }
  const text = firstNonEmptyString(out.text, out.content, out.dialogue, out.message);
  if (text) out.text = text;
  return out;
}

export function normalizeCodexOp(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const out = stripNulls(raw as Record<string, unknown>);
  const rawOp = typeof out.op === 'string' ? out.op.trim().toLowerCase() : '';
  if (
    !rawOp ||
    rawOp === 'record_fact' ||
    rawOp === 'add_fact' ||
    rawOp === 'create_fact' ||
    rawOp === 'record_lore' ||
    rawOp === 'add_codex'
  ) {
    out.op = 'record_fact';
  }
  const title = firstNonEmptyString(out.title, out.name);
  if (title) out.title = title;
  const summary = firstNonEmptyString(out.summary, out.description, out.content, out.text);
  if (summary) out.summary = summary;

  if (typeof out.category === 'string') {
    const mapped = CODEX_CATEGORY_ALIASES[out.category.trim().toLowerCase()];
    out.category = mapped ?? 'lore';
  } else if ('category' in out) {
    delete out.category;
  }

  if ('keywords' in out) {
    const kws = normalizeStringArray(out.keywords);
    out.keywords = kws ?? [];
  }
  if ('linkedEntityIds' in out) {
    const ids = normalizeStringArray(out.linkedEntityIds);
    if (ids) out.linkedEntityIds = ids;
    else delete out.linkedEntityIds;
  }
  if (typeof out.visibility === 'string') {
    const low = out.visibility.trim().toLowerCase();
    if (low === 'hidden_gm' || low === 'hidden' || low === 'gm' || low === 'secret' || low === 'gm_only') {
      out.visibility = 'hidden_gm';
    } else if (low === 'player' || low === 'public' || low === 'visible') {
      out.visibility = 'player';
    } else {
      delete out.visibility;
    }
  } else if ('visibility' in out) {
    delete out.visibility;
  }
  if ('pinned' in out) {
    const p = coerceBool(out.pinned);
    if (p !== undefined) out.pinned = p;
    else delete out.pinned;
  }
  return out;
}

export function normalizeRollRequest(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const out = stripNulls(raw as Record<string, unknown>);
  const label = firstNonEmptyString(out.label, out.name, out.skill, out.check, out.reason);
  if (label) out.label = label;
  const formula = firstNonEmptyString(out.formula, out.dice);
  if (formula) out.formula = formula;
  else delete out.formula;

  if ('dc' in out) {
    const n = coerceNumber(out.dc);
    if (n !== undefined && n >= 1) out.dc = Math.max(1, Math.min(40, Math.round(n)));
    else delete out.dc;
  }
  if (typeof out.advantageMode === 'string') {
    const low = out.advantageMode.trim().toLowerCase();
    if (low === 'advantage' || low === 'adv') out.advantageMode = 'advantage';
    else if (low === 'disadvantage' || low === 'dis' || low === 'disadv') out.advantageMode = 'disadvantage';
    else if (low === 'normal' || low === 'flat' || low === 'standard') out.advantageMode = 'normal';
    else delete out.advantageMode;
  } else if ('advantageMode' in out) {
    delete out.advantageMode;
  }
  return out;
}

export function normalizeRawEngineOp(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return raw;
  const cleaned = stripNulls(raw as Record<string, unknown>);
  if (typeof cleaned.op === 'string') {
    const key = cleaned.op.trim().toLowerCase();
    cleaned.op = OP_NAME_ALIASES[key] ?? key;
  }

  switch (cleaned.op) {
    case 'create_contract':
      return normalizeContractFields(cleaned, 20, 60);

    case 'travel': {
      const dest = firstNonEmptyString(
        cleaned.toNodeId,
        cleaned.nodeId,
        cleaned.targetNodeId,
        cleaned.destination,
        cleaned.locationId,
        cleaned.to,
      );
      if (dest) cleaned.toNodeId = dest;
      return cleaned;
    }

    case 'discover_location': {
      const name = firstNonEmptyString(cleaned.name, cleaned.title, cleaned.location);
      if (name) cleaned.name = name;
      if (typeof cleaned.mode === 'string') {
        const mapped = DISCOVER_MODE_ALIASES[cleaned.mode.trim().toLowerCase()];
        if (mapped) cleaned.mode = mapped;
        else delete cleaned.mode;
      } else if ('mode' in cleaned) {
        delete cleaned.mode;
      }
      if (typeof cleaned.nodeType === 'string') {
        const mapped = NODE_TYPE_ALIASES[cleaned.nodeType.trim().toLowerCase()];
        if (mapped) cleaned.nodeType = mapped;
        else delete cleaned.nodeType;
      } else if ('nodeType' in cleaned) {
        delete cleaned.nodeType;
      }
      if ('travelMinutes' in cleaned) {
        const m = coerceNumber(cleaned.travelMinutes);
        if (m !== undefined) cleaned.travelMinutes = m;
        else delete cleaned.travelMinutes;
      }
      if ('innCost' in cleaned) {
        const cost = coerceClampedInt(cleaned.innCost, 0, 500);
        if (cost !== undefined) cleaned.innCost = cost;
        else delete cleaned.innCost;
      }
      for (const boolKey of ['safeZone', 'hasShop', 'hasBountyBoard'] as const) {
        if (boolKey in cleaned) {
          const b = coerceBool(cleaned[boolKey]);
          if (b !== undefined) cleaned[boolKey] = b;
          else delete cleaned[boolKey];
        }
      }
      if (Array.isArray(cleaned.ambientNpcs)) {
        const normNpcs = cleaned.ambientNpcs
          .map((item) => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
            const n = stripNulls(item as Record<string, unknown>);
            const npcName = firstNonEmptyString(n.name, n.title);
            if (!npcName) return null;
            n.name = npcName;
            n.blurb = firstNonEmptyString(n.blurb, n.description, n.role) ?? 'Local figure';
            if ('profile' in n) {
              const p = normalizeProfile(n.profile);
              if (p) n.profile = p;
              else delete n.profile;
            }
            return n;
          })
          .filter(Boolean);
        if (normNpcs.length > 0) cleaned.ambientNpcs = normNpcs;
        else delete cleaned.ambientNpcs;
      } else if ('ambientNpcs' in cleaned) {
        delete cleaned.ambientNpcs;
      }
      return cleaned;
    }

    case 'start_encounter': {
      const label = firstNonEmptyString(cleaned.encounterLabel, cleaned.label, cleaned.title, cleaned.name);
      if (label) cleaned.encounterLabel = label;
      if (typeof cleaned.stakes === 'string') {
        const low = cleaned.stakes.trim().toLowerCase().replace(/[\s-]+/g, '_');
        if (low === 'non_lethal' || low === 'nonlethal' || low === 'spar' || low === 'brawl' || low === 'friendly') {
          cleaned.stakes = 'non_lethal';
        } else if (low === 'lethal' || low === 'deadly' || low === 'fatal') {
          cleaned.stakes = 'lethal';
        } else {
          delete cleaned.stakes;
        }
      } else if ('stakes' in cleaned) {
        delete cleaned.stakes;
      }
      if ('mobIds' in cleaned) {
        const ids = normalizeStringArray(cleaned.mobIds);
        if (ids) cleaned.mobIds = ids;
        else delete cleaned.mobIds;
      }
      const rawEnemies = Array.isArray(cleaned.enemies)
        ? cleaned.enemies
        : cleaned.enemy && typeof cleaned.enemy === 'object'
          ? [cleaned.enemy]
          : undefined;
      if (rawEnemies) {
        const norm = rawEnemies.map(normalizeDynamicEnemy).filter(Boolean);
        if (norm.length > 0) cleaned.enemies = norm;
        else delete cleaned.enemies;
      } else if ('enemies' in cleaned) {
        delete cleaned.enemies;
      }
      return cleaned;
    }

    case 'add_enemies': {
      const rawEnemies = Array.isArray(cleaned.enemies)
        ? cleaned.enemies
        : cleaned.enemy && typeof cleaned.enemy === 'object'
          ? [cleaned.enemy]
          : undefined;
      if (rawEnemies) {
        cleaned.enemies = rawEnemies.map(normalizeDynamicEnemy).filter(Boolean);
      }
      return cleaned;
    }

    case 'end_combat': {
      if (typeof cleaned.outcome === 'string') {
        const mapped = END_COMBAT_ALIASES[cleaned.outcome.trim().toLowerCase()];
        cleaned.outcome = mapped ?? 'parley';
      } else {
        cleaned.outcome = 'parley';
      }
      cleaned.summary =
        firstNonEmptyString(cleaned.summary, cleaned.reason, cleaned.description) ?? 'Combat ended.';
      return cleaned;
    }

    case 'attack': {
      const target = firstNonEmptyString(cleaned.targetId, cleaned.target);
      if (target) cleaned.targetId = target;
      return cleaned;
    }

    case 'skill': {
      const skillId = firstNonEmptyString(cleaned.skillId, cleaned.skill, cleaned.id);
      if (skillId) cleaned.skillId = skillId;
      const targetId = firstNonEmptyString(cleaned.targetId, cleaned.target);
      cleaned.targetId = targetId ?? 'self';
      return cleaned;
    }

    case 'move': {
      if (typeof cleaned.direction === 'string') {
        const low = cleaned.direction.trim().toLowerCase();
        if (['advance', 'forward', 'closer', 'approach', 'charge', 'in'].includes(low)) {
          cleaned.direction = 'advance';
        } else if (['retreat', 'back', 'backward', 'away', 'withdraw', 'out'].includes(low)) {
          cleaned.direction = 'retreat';
        }
      }
      return cleaned;
    }

    case 'use_item': {
      const itemId = firstNonEmptyString(cleaned.itemId, cleaned.item, cleaned.name);
      if (itemId) cleaned.itemId = itemId;
      const targetId = firstNonEmptyString(cleaned.targetId, cleaned.target);
      if (targetId) cleaned.targetId = targetId;
      return cleaned;
    }

    case 'talk_ambient': {
      const npcId = firstNonEmptyString(cleaned.npcId, cleaned.entityId, cleaned.targetId, cleaned.name);
      if (npcId) cleaned.npcId = npcId;
      return cleaned;
    }

    case 'accept_bounty': {
      const qid = firstNonEmptyString(
        cleaned.questId,
        cleaned.contractId,
        cleaned.bountyId,
        cleaned.id,
        cleaned.title,
      );
      if (qid) cleaned.questId = qid;
      return cleaned;
    }

    case 'ad_hoc_action': {
      const targetId = firstNonEmptyString(cleaned.targetId, cleaned.target);
      if (targetId) cleaned.targetId = targetId;
      const desc = firstNonEmptyString(cleaned.description, cleaned.action, cleaned.label, cleaned.text);
      if (desc) cleaned.description = desc;
      const dmg = coerceNumber(cleaned.damage);
      cleaned.damage = dmg ?? 0;
      if ('statusDuration' in cleaned) {
        const dur = coerceNumber(cleaned.statusDuration);
        if (dur !== undefined) cleaned.statusDuration = dur;
        else delete cleaned.statusDuration;
      }
      return cleaned;
    }

    case 'grant_affinity': {
      const entityId = firstNonEmptyString(
        cleaned.entityId,
        cleaned.npcId,
        cleaned.targetId,
        cleaned.name,
        cleaned.character,
      );
      if (entityId) cleaned.entityId = entityId;
      const delta = coerceNumber(cleaned.delta ?? cleaned.amount ?? cleaned.value ?? cleaned.change);
      if (delta !== undefined) cleaned.delta = delta;
      return cleaned;
    }

    case 'add_npc_memory': {
      const entityId = firstNonEmptyString(
        cleaned.entityId,
        cleaned.npcId,
        cleaned.targetId,
        cleaned.name,
        cleaned.character,
      );
      if (entityId) cleaned.entityId = entityId;
      const note = firstNonEmptyString(cleaned.note, cleaned.memory, cleaned.text, cleaned.summary, cleaned.content);
      if (note) cleaned.note = note;
      return cleaned;
    }

    case 'adjust_hp':
    case 'adjust_mp': {
      const entityId = firstNonEmptyString(
        cleaned.entityId,
        cleaned.targetId,
        cleaned.name,
        cleaned.character,
      );
      if (entityId) cleaned.entityId = entityId;
      const delta = coerceNumber(cleaned.delta ?? cleaned.amount ?? cleaned.value ?? cleaned.change);
      if (delta !== undefined) cleaned.delta = delta;
      return cleaned;
    }

    case 'start_story_arc': {
      const title = firstNonEmptyString(cleaned.title, cleaned.name);
      if (title) cleaned.title = title;
      const premise = firstNonEmptyString(cleaned.premise, cleaned.summary, cleaned.description, title);
      if (premise) cleaned.premise = premise;
      const objective = firstNonEmptyString(
        cleaned.objective,
        cleaned.goal,
        cleaned.firstObjective,
        cleaned.stageObjective,
        premise,
        title,
      );
      if (objective) cleaned.objective = objective;
      if (typeof cleaned.arcType === 'string') {
        const mapped = ARC_TYPE_ALIASES[cleaned.arcType.trim().toLowerCase()];
        if (mapped) cleaned.arcType = mapped;
        else delete cleaned.arcType;
      } else if ('arcType' in cleaned) {
        delete cleaned.arcType;
      }
      if ('deadlineDays' in cleaned) {
        const d = coerceClampedInt(cleaned.deadlineDays, 1, 365);
        if (d !== undefined) cleaned.deadlineDays = d;
        else delete cleaned.deadlineDays;
      }
      return cleaned;
    }

    case 'advance_story_arc': {
      const arcId = firstNonEmptyString(cleaned.arcId, cleaned.id);
      if (arcId) cleaned.arcId = arcId;
      const arcTitle = firstNonEmptyString(cleaned.arcTitle, cleaned.title, cleaned.arc, cleaned.name);
      if (arcTitle) cleaned.arcTitle = arcTitle;
      const completedSummary = firstNonEmptyString(
        cleaned.completedSummary,
        cleaned.summary,
        cleaned.beatSummary,
        cleaned.description,
        cleaned.outcome,
        cleaned.nextStageSummary,
        cleaned.nextStageObjective,
      );
      cleaned.completedSummary = completedSummary ?? 'Progressed the story arc.';
      if ('consequenceFlags' in cleaned) {
        const cf = cleaned.consequenceFlags;
        if (Array.isArray(cf)) {
          const rec: Record<string, string> = {};
          for (const item of cf) {
            if (typeof item === 'string' && item.trim()) rec[item.trim()] = 'true';
          }
          if (Object.keys(rec).length > 0) cleaned.consequenceFlags = rec;
          else delete cleaned.consequenceFlags;
        } else if (cf && typeof cf === 'object') {
          const rec: Record<string, string> = {};
          for (const [k, v] of Object.entries(cf as Record<string, unknown>)) {
            if (v === null || v === undefined) continue;
            if (typeof v === 'string') rec[k] = v;
            else if (typeof v === 'boolean' || typeof v === 'number') rec[k] = String(v);
          }
          if (Object.keys(rec).length > 0) cleaned.consequenceFlags = rec;
          else delete cleaned.consequenceFlags;
        } else {
          delete cleaned.consequenceFlags;
        }
      }
      const arcCompletedRaw = cleaned.arcCompleted ?? cleaned.completed ?? cleaned.complete;
      if (arcCompletedRaw !== undefined) {
        const b = coerceBool(arcCompletedRaw);
        if (b !== undefined) cleaned.arcCompleted = b;
        else delete cleaned.arcCompleted;
      }
      return cleaned;
    }

    case 'progress_contract': {
      const questId = firstNonEmptyString(cleaned.questId, cleaned.contractId, cleaned.bountyId, cleaned.id);
      if (questId) cleaned.questId = questId;
      const title = firstNonEmptyString(cleaned.title, cleaned.name);
      if (title) cleaned.title = title;
      const deltaRaw = cleaned.delta ?? cleaned.amount;
      if (deltaRaw !== undefined) {
        const d = coerceClampedInt(deltaRaw, 1, 20);
        if (d !== undefined) cleaned.delta = d;
        else delete cleaned.delta;
      }
      const compRaw = cleaned.complete ?? cleaned.completed;
      if (compRaw !== undefined) {
        const b = coerceBool(compRaw);
        if (b !== undefined) cleaned.complete = b;
        else delete cleaned.complete;
      }
      return cleaned;
    }

    case 'complete_contract': {
      const questId = firstNonEmptyString(cleaned.questId, cleaned.contractId, cleaned.bountyId, cleaned.id);
      if (questId) cleaned.questId = questId;
      const title = firstNonEmptyString(cleaned.title, cleaned.name);
      if (title) cleaned.title = title;
      return cleaned;
    }

    case 'start_clock': {
      const label = firstNonEmptyString(cleaned.label, cleaned.title, cleaned.name);
      if (label) cleaned.label = label;
      if (typeof cleaned.kind === 'string') {
        const mapped = CLOCK_KIND_ALIASES[cleaned.kind.trim().toLowerCase()];
        if (mapped) cleaned.kind = mapped;
        else delete cleaned.kind;
      } else if ('kind' in cleaned) {
        delete cleaned.kind;
      }
      if ('segments' in cleaned) {
        const n = coerceNumber(cleaned.segments);
        if (n !== undefined) {
          cleaned.segments = n <= 4 ? 4 : n <= 6 ? 6 : 8;
        } else {
          delete cleaned.segments;
        }
      }
      const hint = firstNonEmptyString(
        cleaned.onCompleteHint,
        cleaned.onComplete,
        cleaned.consequence,
        cleaned.hint,
        cleaned.description,
        cleaned.trigger,
      );
      if (hint) cleaned.onCompleteHint = hint;
      else if (label) cleaned.onCompleteHint = `${label} triggers`;
      return cleaned;
    }

    case 'tick_clock': {
      const clockId = firstNonEmptyString(cleaned.clockId, cleaned.id);
      if (clockId) cleaned.clockId = clockId;
      const label = firstNonEmptyString(cleaned.label, cleaned.title, cleaned.name);
      if (label) cleaned.label = label;
      const deltaRaw = cleaned.delta ?? cleaned.amount ?? cleaned.ticks ?? cleaned.steps;
      if (deltaRaw !== undefined) {
        const d = coerceClampedInt(deltaRaw, -2, 3);
        if (d !== undefined) cleaned.delta = d;
        else delete cleaned.delta;
      }
      return cleaned;
    }

    case 'grant_item':
      return normalizeItemSpec(cleaned, 0);

    case 'remove_item': {
      const itemId = firstNonEmptyString(cleaned.itemId, cleaned.id);
      if (itemId) cleaned.itemId = itemId;
      const name = firstNonEmptyString(cleaned.name, cleaned.title);
      if (name) cleaned.name = name;
      const qtyRaw = cleaned.qty ?? cleaned.quantity ?? cleaned.count;
      if (qtyRaw !== undefined) {
        const q = coerceClampedInt(qtyRaw, 1, 20);
        if (q !== undefined) cleaned.qty = q;
        else delete cleaned.qty;
      }
      return cleaned;
    }

    case 'adjust_currency': {
      const delta = coerceNumber(cleaned.delta ?? cleaned.amount ?? cleaned.value ?? cleaned.gold);
      if (delta !== undefined) cleaned.delta = delta;
      return cleaned;
    }

    case 'equip_item': {
      const entityId = firstNonEmptyString(cleaned.entityId, cleaned.targetId, cleaned.character);
      if (entityId) cleaned.entityId = entityId;
      const itemId = firstNonEmptyString(cleaned.itemId, cleaned.id);
      if (itemId) cleaned.itemId = itemId;
      const name = firstNonEmptyString(cleaned.name, cleaned.title);
      if (name) cleaned.name = name;
      return cleaned;
    }

    case 'register_shop': {
      if (Array.isArray(cleaned.items)) {
        cleaned.items = cleaned.items
          .map((item) => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
            const norm = normalizeItemSpec(item as Record<string, unknown>, 1);
            return typeof norm.name === 'string' && norm.name.length > 0 ? norm : null;
          })
          .filter(Boolean);
      }
      return cleaned;
    }

    case 'spawn_npc': {
      const name = firstNonEmptyString(cleaned.name, cleaned.title);
      if (name) cleaned.name = name;
      cleaned.blurb =
        firstNonEmptyString(cleaned.blurb, cleaned.description, cleaned.summary, cleaned.bio, cleaned.role) ??
        'Local figure';
      if ('profile' in cleaned) {
        const p = normalizeProfile(cleaned.profile);
        if (p) cleaned.profile = p;
        else delete cleaned.profile;
      }
      return cleaned;
    }

    case 'recruit_companion': {
      const name = firstNonEmptyString(cleaned.name, cleaned.title);
      if (name) cleaned.name = name;
      if (typeof cleaned.role === 'string') {
        const mapped = ROLE_ALIASES[cleaned.role.trim().toLowerCase()];
        if (mapped) cleaned.role = mapped;
        else delete cleaned.role;
      } else if ('role' in cleaned) {
        delete cleaned.role;
      }
      const blurb = firstNonEmptyString(cleaned.blurb, cleaned.description, cleaned.concept, cleaned.summary);
      if (blurb) cleaned.blurb = blurb;
      if ('profile' in cleaned) {
        const p = normalizeProfile(cleaned.profile);
        if (p) cleaned.profile = p;
        else delete cleaned.profile;
      }
      if ('samples' in cleaned) {
        const s = normalizeStringArray(cleaned.samples);
        if (s) cleaned.samples = s;
        else delete cleaned.samples;
      }
      if ('addToParty' in cleaned) {
        const b = coerceBool(cleaned.addToParty);
        if (b !== undefined) cleaned.addToParty = b;
        else delete cleaned.addToParty;
      }
      return cleaned;
    }

    case 'leave_party': {
      const entityId = firstNonEmptyString(cleaned.entityId, cleaned.npcId, cleaned.companionId, cleaned.targetId);
      if (entityId) cleaned.entityId = entityId;
      const name = firstNonEmptyString(cleaned.name, cleaned.title);
      if (name) cleaned.name = name;
      return cleaned;
    }

    case 'set_mood': {
      const entityId = firstNonEmptyString(
        cleaned.entityId,
        cleaned.npcId,
        cleaned.targetId,
        cleaned.name,
        cleaned.character,
      );
      if (entityId) cleaned.entityId = entityId;
      const mood = firstNonEmptyString(cleaned.mood, cleaned.emotion, cleaned.state);
      if (mood) cleaned.mood = mood;
      return cleaned;
    }

    case 'apply_status': {
      const entityId = firstNonEmptyString(cleaned.entityId, cleaned.targetId, cleaned.name, cleaned.character);
      if (entityId) cleaned.entityId = entityId;
      const statusKey = firstNonEmptyString(cleaned.statusKey, cleaned.status, cleaned.effect, cleaned.key);
      if (statusKey) cleaned.statusKey = statusKey.toLowerCase();
      if ('duration' in cleaned) {
        const d = coerceClampedInt(cleaned.duration, 1, 10);
        if (d !== undefined) cleaned.duration = d;
        else delete cleaned.duration;
      }
      return cleaned;
    }

    case 'clear_status': {
      const entityId = firstNonEmptyString(cleaned.entityId, cleaned.targetId, cleaned.name, cleaned.character);
      if (entityId) cleaned.entityId = entityId;
      const statusKey = firstNonEmptyString(cleaned.statusKey, cleaned.status, cleaned.effect, cleaned.key);
      if (statusKey) cleaned.statusKey = statusKey.toLowerCase();
      return cleaned;
    }

    case 'set_flag': {
      const flag = firstNonEmptyString(cleaned.flag, cleaned.key, cleaned.name, cleaned.id);
      if (flag) cleaned.flag = flag;
      return cleaned;
    }

    case 'advance_time': {
      const mins = coerceNumber(cleaned.minutes ?? cleaned.amount ?? cleaned.delta);
      const hrs = coerceNumber(cleaned.hours);
      const days = coerceNumber(cleaned.days);
      if (mins !== undefined) cleaned.minutes = mins;
      else if (hrs !== undefined) cleaned.minutes = Math.round(hrs * 60);
      else if (days !== undefined) cleaned.minutes = Math.round(days * 1440);
      return cleaned;
    }

    case 'rest': {
      const rawKind = firstNonEmptyString(cleaned.kind, cleaned.type);
      if (rawKind) {
        const mapped = REST_KIND_ALIASES[rawKind.toLowerCase()];
        if (mapped) cleaned.kind = mapped;
        else delete cleaned.kind;
      } else {
        delete cleaned.kind;
      }
      return cleaned;
    }

    case 'grant_xp': {
      const rawAmt = coerceNumber(cleaned.amount ?? cleaned.xp);
      if (rawAmt !== undefined && Number.isFinite(rawAmt) && rawAmt > 0) {
        const clamped = Math.max(1, Math.min(2000, Math.round(rawAmt)));
        cleaned.amount = clamped;
        if (typeof cleaned.tier !== 'string' || !XP_TIER_ALIASES[cleaned.tier.trim().toLowerCase()]) {
          cleaned.tier = clamped < 50 ? 'minor' : clamped <= 120 ? 'moderate' : 'major';
        } else {
          cleaned.tier = XP_TIER_ALIASES[cleaned.tier.trim().toLowerCase()];
        }
      } else if (typeof cleaned.tier === 'string') {
        const mapped = XP_TIER_ALIASES[cleaned.tier.trim().toLowerCase()];
        if (mapped) cleaned.tier = mapped;
        else delete cleaned.tier;
      } else if (typeof cleaned.tier === 'number' && Number.isFinite(cleaned.tier)) {
        const tierNum = Math.round(cleaned.tier);
        if (tierNum >= 20) {
          const clamped = Math.max(1, Math.min(2000, tierNum));
          cleaned.amount = clamped;
          cleaned.tier = clamped < 50 ? 'minor' : clamped <= 120 ? 'moderate' : 'major';
        } else if (tierNum >= 3) {
          cleaned.tier = 'major';
        } else if (tierNum === 2) {
          cleaned.tier = 'moderate';
        } else if (tierNum === 1) {
          cleaned.tier = 'minor';
        } else {
          delete cleaned.tier;
        }
      } else {
        delete cleaned.tier;
      }
      return cleaned;
    }

    default:
      return cleaned;
  }
}
