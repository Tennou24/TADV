# Maverick (`TADV`) — Narrative ↔ Engine Integration, Combat & Story Director Plan

> **Purpose:** Complete 3-pass codebase audit and phased, implementation-ready specification for **Helium** (or any implementing agent).
>
> **Core Principle — "Narrative Intent from the Model, Deterministic Math & State from the Engine":**
> - The LLM classifies *what happens in the fiction* via compact, structured `engine_ops` (enemy threat/archetype/stakes, quest/arc beats, progress clocks, item rarity/presets, thematic skill names, structured character traits).
> - The TypeScript engine deterministically owns **all numbers, formulas, clamping, cooldowns, HP/MP, dice, enemy AI, skill-tree math, pacing clocks, loot, rewards, and state mutations**.
> - Every system must work identically in both **Sandbox/Custom Worlds** (`worldPackId === 'sandbox_v1'`, where static `pack.mobs`, `pack.items`, `pack.bountyTemplates`, and `pack.shops` are `[]`) and the **Oakhaven Demo Pack** (`oakhaven_slice_v1`).
> - **Prompt Cache Invariant (CRITICAL):** Recent commits (`4afb4df`, `7681384`, `196a367`) achieved stable prompt caching. Static rules/op schemas belong ONLY in `blk_static_rules` (BP1). Party static character sheets belong ONLY in `blk_cast_xml` (BP2). All live/volatile data (room NPCs, Director cues, Author's Note, Story Clocks, HP/MP/mood/arcs/contracts) belongs strictly in `blk_volatile_tail`. Never inject volatile data into BP1/BP2/BP3.

---

## 1. Master Codebase Audit Matrix (All 3 Passes)

| # | System / Mechanic | Status | Exact Root Cause & File Evidence | Phase |
|---|---|---|---|---|
| 1 | **Combat Activation & Dynamic Enemies** | **Broken** | `start_encounter` (`src/types/llm.ts:313`, `src/engine/llmValidator.ts:76`) only accepts `mobIds?: string[]`. `startEncounter()` (`src/engine/combat.ts:347-382`) only checks static `pack.mobs` (`[]` in `src/data/sandboxWorld.ts:309`). `blk_static_rules` (`src/data/llmDefaults.ts:131-137`) omits `start_encounter` examples while showing an explicit `roll_request` example, so fights become dice prompts. If both are emitted, `src/store/useGameStore.ts:729-764` pops an `llm_check` RollCard over combat. | **Phase 1** |
| 2 | **Outlier Enemies, Duel Stakes & Post-Battle Bridge** | **Missing** | No threat-tier scaling (`minion` → `boss` → `overwhelming`/famed NPC), no known-NPC promotion, no `non_lethal` duel stakes, no enemy `signatureMove`, 0 gold in `resolveVictory()` (`combat.ts:493-516`) without `lootTableId`, and no narrator aftermath handoff when battle ends. | **Phase 1** |
| 3 | **Player Ally Targeting & Combat Consumables** | **Broken (Bug)** | `CombatActionBar.tsx:45` sets `skillTarget = skill.targetType === 'self' ? player.id : targetId` (always an enemy) → **player healers cast `Quick Mend` (`single_ally`) ON THE ENEMY!** Line 48 only shows 1 `healHp` potion targeting `player.id`. `BattleStage.tsx:274` disables clicking party cards. | **Phase 1** |
| 4 | **Enemy Heal/Buff Bug & Self-Heal Bug** | **Broken (Bug)** | `resolveSkillWithRoll()` (`combat.ts:885-891`) resolves `all_allies` to `next.partyIds` even when `actor.isEnemy === true` (**enemy supports heal the player's party!**). `targetType === 'self'` (`combat.ts:847-882`) ignores `healBase`/`healDice`/`cleanseStatuses`. | **Phase 1** |
| 5 | **Enemy AI Variety, MP Check & Boss Mechanics** | **Broken / Shallow** | Enemy AI (`combat.ts:1686-1725`) picks the first off-cooldown skill **without checking MP** (wasting turns on warnings!), passes player targets to ally-buff skills, never retreats as ranged casters, never focuses low-HP targets as skirmishers, and has no boss telegraphs or phase shifts. | **Phase 1** |
| 6 | **Combat Tactical Feel & Battle VFX** | **Needs Overhaul** | `Advance`/`Retreat` consumes a full turn. Zero passive MP regen; `Guard` gives no MP. Only 8 statuses (`mmorpg-ruleset.json:149-237`). `buildOptionalModifiers()` (`combat.ts:655-660`) grants an unlimited free `"Push Focus (+2)"` cheat toggle. `RollCard.tsx` lacks `key={request.id}`. `BattleStage.tsx` / `index.css` only have 4 basic effects (white slash, heal bar, shield ring, basic beam) and no hit-stop, crit flash, elemental SVG VFX, AoE sweep, delayed HP trail, or combatant inspector. | **Phase 1** |
| 7 | **Sandbox Companion Kits & Gambits** | **Hidden Bug** | `createCustomWorldState()` (`sandboxWorld.ts:519`) gives starting companions `gambits: []`. `getRoleStarterTemplate()` (`livingWorld.ts:388-469`) assigns Oakhaven-only skill IDs (`skill_shield_taunt`, `skill_renew`, `skill_radiant_bolt`) and item IDs (`item_iron_blade`, `item_tower_shield`) missing from `createSandboxWorldPack()`. | **Phase 1** |
| 8 | **Leveling Up & Stat Point Allocation** | **Shallow** | `grantXp()` (`stats.ts:113-159`) silently auto-assigns hardcoded stats with zero player choice, zero `unspentStatPoints`, and zero `unspentSkillPoints`. `PanelShared.tsx:42` hardcodes `HP`/`MP` instead of using `ruleset.resourcePools`. | **Phase 2** |
| 9 | **Dynamic 3×10 Skill Tree & Loadout UI (Player + Companions)** | **Missing** | `entity.skillIds` is a flat static array (2–4 generic skills in Sandbox). No 3-path × 10-tier tree, no SP unlocking, no passives, no Active Loadout slots (`equippedSkillIds`), no companion Auto-Build vs Manual tree, and `gambits.ts` relies on hardcoded skill IDs instead of dynamic equipped skills. | **Phase 3** |
| 10 | **Quest / Arc Generation & Story Pacing / Director** | **Disconnected** | Zero `LlmEngineOp`s to create/advance `storyArcs` (`promptBuilder.ts:225-228` omits `arc.id`). Sandbox has `bountyTemplates: []`. No `create_contract`/`progress_contract`/`complete_contract`. `TURN_IN_BOUNTY` (`gameEngine.ts:1341-1345`) hardcodes `hasBountyBoard`. Zero **Story Director / Pacing Controls** (no pacing mode, tension tracker, response length, Author's Note / scene steering, Blades-style Progress Clocks, or on-demand AI Arc/Contract generation). | **Phase 4** |
| 11 | **Character Sheets, Appearance & Prompt Injection** | **Flawed / Prosey** | `DraftPersonEntry` (`sandboxWorld.ts:117-127`) and `buildNpcSheetGenPrompt()` (`livingWorld.ts:368-386`) omit structured appearance & identity fields. `buildCharacterStaticXml()` (`promptBuilder.ts:101-129`) only injects `partyIds` (ambient NPCs in the room get zero appearance/blurb in prompts!) and duplicates protagonist `background` into `<blurb>`. Generator prompts (`worldBuilder.ts:452-493,753-765`) invite flowery purple prose instead of neutral, direct fact sheets. No structured appearance fields (`gender`, `age`, `height`, `weight`, `hairStyle`, `hairColor`, `eyeColor`, `bwh` for female characters, `notableFeatures`, `outfit`). | **Phase 5** |
| 12 | **Items, Inventory, Currency & Shops** | **Disconnected** | Zero LLM ops for `grant_item`, `remove_item`, `adjust_currency`, `equip_item`, `register_shop`. `getItemDef()` & `InventoryPanel.tsx:32` only resolve static `pack.items` (`[]` in Sandbox). Hardcoded `g`/`gold` labels across UI/engine. | **Phase 6** |
| 13 | **Living Cast, Time/Rest, `vit`/`con` Bug, Locations & `gameMode`** | **Partial / Bug** | No `spawn_npc`, `recruit_companion`, `leave_party`, `set_mood`, `apply_status`, `set_flag`, `advance_time`, `rest`, `grant_xp`. `grant_affinity`/`add_npc_memory` fail on ambient NPCs. `REST_INN` hardcodes `"Wayfarer Inn"`; `clock.ts:103` hardcodes `"Ironworks"`. **`vit` vs `con`/`cha` mismatch** (`mmorpg-ruleset.json` uses `vit`, while `sandboxWorld.ts` & `worldBuilder.ts` use `con`/`cha`, silently dropping protagonist stats & genre labels!). `discover_location` in `APPLY_LLM_TURN` skips clock & quest hooks. `codex.ts` doesn't deduplicate titles. `state.gameMode` is unused. | **Phase 6** |

---

## 2. Phased Implementation Plan

Execute in order (**Phase 1 → Phase 6**). Each phase is independently testable and leaves `npm test` + `npm run build` green.

---

### Phase 1 (P0): Combat Engine Fixes, Dynamic/Outlier Enemies, Varied AI & Enhanced Battle VFX

#### 1.1 Fix Critical Existing Combat Bugs
- **`resolveSkillWithRoll()` (`src/engine/combat.ts:846-983`):**
  - `all_allies`: if `actor.isEnemy`, target living enemies (`Object.values(next.combat.enemies).filter(e => !e.dead)`); else target living party members.
  - `single_ally`: validate target is on the same team as `actor` (never heal enemies!).
  - `self`: process `healBase`/`healDice`/`healMult` and `cleanseStatuses` in addition to `applyStatus` and `threatFlat`.
- **Player Ally Targeting & Full Consumables Tray (`src/components/BattleStage.tsx`, `src/components/composer/CombatActionBar.tsx`):**
  - Track `selectedAllyId` (defaults to lowest-HP living/downed ally; party cards in `BattleStage` become tappable to select an ally target with a soft emerald/sky highlight ring!).
  - `single_ally` skills target `selectedAllyId` (or open a compact 1-tap ally selector strip showing HP + Downed badges).
  - Show range indicators on offensive skills (`· far` / dimmed when out of range).
  - Replace the single hardcoded `Potion` button with an expandable **Items** tray listing all `usableInCombat` consumables (HP, MP, Cleanse, Revive, Smoke Bomb) with ally targeting for heals/revives.
- **Free 1-per-Turn Movement Step (`Advance` / `Retreat`):**
  - Add `movedThisTurn?: boolean` on `CombatantSlot` (`src/types/game.ts`), reset to `false` at start of turn.
  - First `COMBAT_MOVE` on a turn shifts band, sets `movedThisTurn: true`, emits move VFX, and **does NOT end the player's turn** (classic Move + Action!). Disable or label as `"Moved"` after 1 step.
- **Tactical Guard, Passive MP Regen & Expanded Statuses (`mmorpg-ruleset.json`, `clock.ts`, `combat.ts`):**
  - `applyGuardAction()` also restores `Math.max(3, Math.round((max_mp) * 0.12))` MP.
  - `tickCombatantStartOfTurn()` restores `Math.max(2, Math.floor((max_mp) * 0.05))` MP (+ passive `mpRegenBonus`) at start of turn during combat.
  - Add statuses to `src/data/mmorpg-ruleset.json`:
    - `burning` (`dot`, `5 + floor(level * 1.0)` dmg/tick, `-2 DEF`)
    - `bleeding` (`dot`, `max(3, floor(max_hp * 0.06))` dmg/tick)
    - `marked` (`debuff`, `damageTakenMult: 1.25`)
    - `shielded` (`buff`, `damageTakenMult: 0.75`, `+3 DEF`, `+3 MDEF`)
    - `empowered` (`buff`, `+4 ATK`, `+4 MAG`, `attackRollBonus: 2`, `defaultDuration: 2`)
    - `silenced` (`control`, `blocksSkills: true` — cannot cast MP skills for 1–2 turns)
    - `charging` (`buff`, used for boss telegraphs — broken if `stunned`!)
  - Pass `key={state.pendingRoll.id}` to `<RollCard>` everywhere.
  - Remove unlimited free `"Push Focus (+2)"` cheat toggle from `buildOptionalModifiers()` (`combat.ts:644-662`); derive optional modifiers strictly from active statuses/traits (`Blessed`, `Empowered`, etc.).

#### 1.2 Dynamic & Outlier Enemy System
Types (`src/types/game.ts`, `src/types/llm.ts`, `src/engine/llmValidator.ts`):
```ts
export type EnemyArchetype = 'bruiser' | 'skirmisher' | 'caster' | 'tank' | 'support' | 'beast';
export type EnemyThreatTier = 'minion' | 'standard' | 'elite' | 'rare' | 'boss' | 'overwhelming';
export type EncounterStakes = 'lethal' | 'non_lethal';

export interface DynamicEnemySpec {
  name: string;
  count?: number;             // clamped 1..4 (max 1 for boss/overwhelming)
  blurb?: string;
  archetype?: EnemyArchetype; // default 'bruiser'
  threat?: EnemyThreatTier;   // default 'standard'
  levelHint?: number;         // optional lore level hint (engine clamps safely by tier)
  band?: 'Melee' | 'Close' | 'Far';
  entityId?: string;          // promotes existing Entity or ambientNpc!
  signatureMove?: string;     // thematic move name; engine owns deterministic SkillDef
  element?: CombatVisualElement;
  accentColor?: string;
}
```
Extend `LlmEngineOp`:
- `start_encounter`: `{ encounterLabel?, stakes?, mobIds?, enemies?: DynamicEnemySpec[] }`
- `add_enemies`: `{ enemies: DynamicEnemySpec[], reason? }` (mid-battle reinforcements)
- `end_combat`: `{ outcome: 'fled' | 'yielded' | 'parley', summary: string }` (mid-battle truce/surrender)

**Deterministic Outlier Scaling Table (`P = partyAvgLevel`):**
- `minion`: `Lv max(1, P - 1)`, `0.70× HP`, `-2` stats, `0.6× XP`, `0.5× gold`, max 4.
- `standard`: `Lv P`, `1.00× HP`, `0` stats, `1.0× XP`, `1.0× gold`, max 4.
- `elite`: `Lv P + 2`, `1.35× HP`, `+2` stats, `1.6× XP`, `1.6× gold`, max 2, +1 tactical skill.
- `rare`: `Lv P + 2`, `1.35× HP`, `+2` stats (+3 primary), `2.4× XP`, `2.5× gold`, max 1, Rare badge.
- `boss`: `Lv P + 3`, `2.20× HP`, `+3` stats, `3.0× XP`, `3.0× gold`, max 1, Phase 2 at ≤50% HP + Telegraphed Ultimate.
- `overwhelming`: `Lv max(P + 6, 8)` (or `levelHint` clamped `[max(P+4, 7)..max(P+12, 20)]`), `2.80× HP`, `+5` stats, `5.0× XP`, `4.5× gold`, max 1 — true outlier for famed NPCs, guildmasters, ancient monsters.

**Additional Rules:**
- **Known NPC Promotion:** Match `entityId` (or normalized name) against `state.entities` or room `ambientNpcs`; inherit `name`, `blurb`, `portraitId`/`portraitOverrides`, `accentColor`, and existing `Entity` level/stats instead of scaling them down.
- **Unknown `mobIds` Safety Net:** Synthesize a `standard` dynamic enemy from any unrecognized `mobId` (`"alley_thug"` → `"Alley Thug"`). Never spawn 0 enemies.
- **Battle-Local Skills:** Store generated enemy skills in `combat.battleSkills: Record<string, SkillDef>` and resolve them in `getSkillDef(pack, skillId, combat?, entity?)`.
- **Fallback Gold & Non-Lethal Stakes:** Award `enemy.goldReward` in `resolveVictory()` when `lootTableId` is absent. In `non_lethal` fights, party wipe resolves as `outcome: 'yielded'` at `1 HP` (no hard defeat / town reset).
- **Fix Sandbox Companion Kits & Gambits:** Add `defaultGambitsForRole(role, pack)` in `sandboxWorld.ts` and wire in `createCustomWorldState()` + `livingWorld.ts` (`getRoleStarterTemplate`) so companions never receive nonexistent Oakhaven skill/item IDs.

#### 1.3 Varied & Tactical Enemy AI (`src/engine/enemyAi.ts`)
6 archetype brains + Boss mechanics:
- **MP & Silence Checks:** Always verify `cooldown <= 0 && pools.mp >= skill.mpCost && !isSilenced` before picking a skill!
- **Telegraph & Interrupt:** Bosses/Overwhelming foes periodically enter `charging` stance (`combat.enemyTelegraphs[enemyId]`), displaying a pulsing warning on `BattleStage`. If `stunned` before firing → **Interrupted!** (cancels ultimate, applies `marked` 2t, emits interrupt VFX).
- **Phase 2 Shift (≤50% HP, once per battle):** Boss cleanses 1 debuff, gains `empowered` (2t), emits `phase_shift` banner & VFX.
- **Archetype Behaviors:**
  - `bruiser` / `beast`: Advances to `Melee`, heavy strikes/bleeds, enrages below 40% HP.
  - `skirmisher`: Prefers `Close`, targets lowest-HP or `marked` party member (unless `taunted`), applies `marked`/`bleeding`/`poisoned`.
  - `caster`: Retreats to `Far` if in `Melee`, casts ranged `mag` skills/AoE/`silenced`, falls back to ranged `mag` basic attack.
  - `tank`: Holds `Melee`, Guards/`shielded` below 55% HP, disrupts with `weakened`/`stunned`.
  - `support`: Holds `Far`, heals wounded enemy allies (< 65% HP), cleanses allies, buffs strongest ally (`empowered`/`blessed`).

#### 1.4 Enhanced Battle VFX, Juice & Post-Battle Narrative Bridge (`BattleStage.tsx`, `index.css`, `useGameStore.ts`)
- **Expanded `CombatVisualElement` (`src/types/game.ts`):**
  `'physical' | 'fire' | 'ice' | 'lightning' | 'cyber' | 'void' | 'bleed' | 'acid' | 'radiant' | 'heal' | 'shield' | 'buff' | 'debuff'`
- **Expanded `CombatAnimEvent['type']`:** Add `'telegraph' | 'phase_shift' | 'interrupt' | 'yield'`.
- **Upgraded VFX in `BattleStage.tsx` & `index.css` (pure CSS + crisp inline SVG, 60fps mobile, honors `prefers-reduced-motion`):**
  - **Elemental Impact Overlays:**
    - `physical`: Cross-slash arc + white/gold impact sparks
    - `fire`: Rising ember burst + crimson-orange heat flash
    - `ice`: Shattering crystalline shard flash (cyan/white)
    - `lightning` / `cyber`: Jagged SVG electric arc flash across target
    - `bleed`: Crimson diagonal laceration + droplet burst
    - `void` / `debuff` / `marked`: Contracting dark-violet target lock ring
    - `heal` / `radiant`: Rising golden/emerald light motes + soft halo ring
    - `shield` / `guard`: Translucent hexagonal barrier pulse
  - **Crit Impact Juice:** Brief radial screen flash + heavier `anim-arena-shake-heavy` + oversized gold `"CRIT -N!"` bounce pop.
  - **Delayed HP Drain Trail:** White/amber ghost bar (`transition-all duration-700`) behind the instant HP bar so heavy hits visibly chunk health!
  - **AoE Multi-Target Sweep:** Sweeping elemental wave across the entire enemy or party row on `all_enemies` / `all_allies` skills.
  - **Boss Kinetic Banners:** Full-width animated banner for **`CHARGING: <Move>`**, **`PHASE 2`**, and **`INTERRUPTED!`**.
  - **Haptics (`src/platform/haptics.ts`):** Trigger light impact on hit/heal, medium on crit/boss telegraph, heavy on victory/phase shift.
  - **Combatant Inspector & Mid-Battle Parley/Yield:** Info icon on any battler card opens a compact stat/status/telegraph popover; add **Yield** button for `non_lethal` / `overwhelming` fights and an optional **Improvise / Parley** text input toggle on `BattleStage`.
- **Anti-Roll-Hijack & Post-Battle Narrative Bridge:**
  - In `src/store/useGameStore.ts:728-773`, suppress `roll_request` whenever `engine_ops` includes `start_encounter` or combat is active.
  - Store `state.lastBattleReport: BattleOutcomeReport | null` when combat ends (`victory`, `defeat`, `yielded`, `fled`, `parley`). Upon closing the battle end banner, trigger (auto when API ready + setting on, or 1-tap **"Narrate Aftermath"**) a narrator beat seeded with the immutable battle report, then clear `lastBattleReport`.

---

### Phase 2 (P0): Level-Up System & Interactive Stat Allocation

- **Model (`src/types/game.ts`, `src/engine/stats.ts`):**
  - Add `unspentStatPoints?: number`, `unspentSkillPoints?: number`, and `buildMode?: 'manual' | 'auto'` (companions default `'auto'` or switchable to `'manual'`!) on `Entity`.
  - In `grantXp()`: per level gained, award **`+3 unspentStatPoints`** and **`+1 unspentSkillPoints`** (`+2` at Lv 5, 10, 15…), refill HP/MP, clear `downed`/`dead`, and do **NOT** silently spend the player's points. (For companions with `buildMode === 'auto'`, automatically allocate stat points by role and auto-invest SP along their primary tree path!)
  - Start new Lv 1 protagonists & companions with `unspentSkillPoints: 1`.
- **Actions (`src/engine/gameEngine.ts`):**
  - `ALLOCATE_STAT_POINTS` (`entityId`, `deltas`) — validates bounds & recalculates derived stats.
  - `AUTO_ALLOCATE_STATS` (`entityId`) — role-weighted 1-tap allocation.
  - `SET_ENTITY_BUILD_MODE` (`entityId`, `mode: 'manual' | 'auto'`).
- **UI (`CharacterPanel.tsx`, `PartyPanel.tsx`, `PanelShared.tsx`, `BottomNav.tsx`):**
  - Interactive `-`/`+` stat allocator with live derived-stat delta preview (`+12 Max HP`, `+2 ATK`), **Confirm**, and **Auto-Assign** buttons.
  - Fix hardcoded `HP`/`MP` labels in `PanelShared.tsx:42` to read `ruleset.resourcePools`.
  - Pulsing gold badge on Character / Party nav tabs whenever unspent stat or skill points exist.

---

### Phase 3 (P0): Dynamic 3-Path × 10-Tier Skill Tree & Loadout UI (Player + Companions)

#### 3.1 Data Model (`src/types/game.ts`)
```ts
export type SkillNodeKind = 'active' | 'passive';

export interface PassiveEffectDef {
  derivedBonuses?: Record<string, number>; // e.g., { atk: 3, max_hp: 15, crit_threshold: -1 }
  hpPctBonus?: number;
  mpPctBonus?: number;
  lifestealPct?: number;
  dotDamageBonusPct?: number;
  healBonusPct?: number;
  markedDamageBonusPct?: number;
  mpRegenBonus?: number;
  startCombatStatus?: { key: string; duration: number };
  cooldownReduction?: number;
}

export interface SkillTreeNode {
  id: string;
  pathIndex: 0 | 1 | 2;
  tier: number;               // 1..10
  kind: SkillNodeKind;        // Tiers 1,3,5,7,10 = 'active'; Tiers 2,4,6,8,9 = 'passive'
  name: string;
  description: string;
  spCost: number;             // 1 (Tiers 1..9), 2 (Tier 10 Capstone)
  unlocked: boolean;
  skillDef?: SkillDef;
  passiveEffect?: PassiveEffectDef;
}

export interface SkillTreePath {
  id: string;
  name: string;
  archetypeTag: string;
  themeColor: string;
  tagline: string;
  nodes: SkillTreeNode[];     // strictly length 10 (tier 1..10)
}

export interface CharacterSkillTree {
  entityId: string;
  generatedBy: 'deterministic' | 'llm';
  characterSummary: string;
  paths: [SkillTreePath, SkillTreePath, SkillTreePath]; // 3 paths × 10 tiers = 30 nodes
}
```
Add to `Entity`:
- `skillTree?: CharacterSkillTree;`
- `equippedSkillIds?: string[];` (Active Loadout bar, default `maxActiveSkillSlots = 5`, expands to `6` at Lv 8!)
- `maxActiveSkillSlots?: number;`

#### 3.2 Deterministic 3×10 Engine Skeleton + Optional 1-Shot LLM Flavor (`src/engine/skillTree.ts`)
- **Works for BOTH Protagonist AND every Tier 2 Companion!**
  - Generated automatically on world creation (`createCustomWorldState`), Oakhaven init, and companion recruitment (`buildRecruitedCompanionEntity`), plus lazily backfilled on legacy saves via `migrateGameState()`.
- **Deterministic Tier Power Curve (Tiers 1 → 10):**
  - **T1 (Active):** Core opener (`5 MP`, `1t CD`, `1.25×`, `1d6`) — Path 0 Tier 1 starts unlocked & equipped in Slot 1.
  - **T2 (Passive):** Core stat boost (`+3 primary`, `+15 Max HP`).
  - **T3 (Active):** Tactical status applicator (`marked`/`bleeding`/`burning`/`shielded`/`regen`, `7 MP`, `2t CD`, `1.35×`, `1d8`).
  - **T4 (Passive):** Resource boost (`+2 MP regen/turn` or `+10% HP/MP`).
  - **T5 (Active):** Mid-tier signature / AoE / party heal (`10 MP`, `2t CD`, `1.65×`, `2d6`).
  - **T6 (Passive):** Combat synergy (`+20% dmg vs marked/debuffed`, `lifestealPct: 0.12`, or `healBonusPct: 0.20`).
  - **T7 (Active):** Control / high-impact move (`stunned`/`silenced`/`all_enemies`/`revivesDowned`, `13 MP`, `3t CD`, `1.85×`, `2d8`).
  - **T8 (Passive):** Mastery (`crit_threshold: -1`, or `startCombatStatus: shielded(2)`).
  - **T9 (Passive):** Grandmaster (`cooldownReduction: 1` or `+6 primary + 15% HP`).
  - **T10 (Active Capstone — 2 SP):** Path Ultimate (`18 MP`, `4t CD`, `2.4×`, `3d8` + major effect + signature `CombatVisualElement`).
- **Optional 1-Shot LLM Thematic Skinning (`skill_tree_gen` in `LlmTaskKind` & `RARE_ONE_SHOT_TASKS`):**
  - Sends character identity (`name`, `race`, `className`, `role`, `background`, `worldBible`) and gets JSON naming the 3 paths + 30 nodes (with neutral/direct descriptions and chosen element/status tag).
  - Engine strictly binds the names/descriptions onto the deterministic tier math curve — zero risk of broken/OP numbers.
  - Available on-demand via **"Personalize Tree (AI)"** on both Protagonist and Companion sheets!
- **Companion Skill Tree + Gambit Integration (`src/engine/gambits.ts`):**
  - Upgrade `evaluateCompanionGambit()` so companions dynamically evaluate their **equipped skills** (`equippedSkillIds ?? skillIds`) by tag/target (`revivesDowned`, `heal`, `taunt`, `buff`, `debuff`, `all_enemies`, highest-power `attack`) instead of relying only on hardcoded Oakhaven skill IDs!
  - Companions with `buildMode === 'auto'` auto-spend SP on level-up and auto-equip stronger unlocked actives into their 5 slots; switching a companion to `Manual` lets the player fully customize their tree, passives, and loadout!
- **Actions (`src/engine/gameEngine.ts`):** `SET_SKILL_TREE`, `UNLOCK_SKILL_NODE`, `EQUIP_SKILL`, `UNEQUIP_SKILL`, `REORDER_EQUIPPED_SKILL`, `RESPEC_SKILL_TREE`.

#### 3.3 Skill Tree & Active Loadout UI (`src/components/panels/SkillTreePanel.tsx`)
Embedded in `CharacterPanel` (`Skills & Tree` tab) and per-companion in `PartyPanel` (`Skills & Tree` section/sheet):
1. **Pinned Active Loadout Bar (Top):** 5 (or 6) active slots showing equipped skill name, element color dot, MP, CD, range, reorder `←`/`→`, and `×` unequip. Directly controls `CombatActionBar` (and companion AI kit).
2. **Full 3-Path × 10-Tier Tree View:**
   - Mobile: 3 Path tabs (`Path 1 (3/10) | Path 2 (1/10) | Path 3 (0/10)`) + vertical 10-tier connected rail.
   - Expandable **"Full 3-Path View"** modal (or wide screen): all 3 columns × 10 tiers side-by-side!
   - Distinct shapes: Rounded square for Active nodes (gold capstone frame on Tier 10), circular medallion for Passive nodes; clear `Locked` / `Unlockable` / `Unlocked` / `Equipped` visual states.
   - Sticky bottom **Node Inspector Card**: neutral, direct stat readout (`MP`, `CD`, `Range`, `Scaling`, `Status`/`Passive`) + 1-tap **Unlock**, **Equip/Unequip**, **Personalize Tree (AI)**, and **Respec**.

---

### Phase 4 (P0–P1): Quest / Arc Generation & Story Pacing / Director System

#### 4.1 Story Director & Pacing Controls (`src/types/game.ts`, `src/engine/promptBuilder.ts`, `src/components/panels/JournalPanel.tsx`)

Add `storyDirector?: StoryDirectorState` and `storyClocks?: StoryClock[]` to `GameStateSnapshot`:
```ts
export type StoryPacingMode = 'slow_burn' | 'balanced' | 'fast_paced';
export type ProseLengthPref = 'short' | 'medium' | 'detailed';
export type DangerLevel = 'story' | 'standard' | 'hardcore';
export type TensionPhase = 'calm' | 'rising' | 'climax' | 'aftermath';

export interface StoryClock {
  id: string;
  label: string;              // e.g., "City Watch Suspicion", "Ritual Completion", "Merchant Trust"
  kind: 'threat' | 'mystery' | 'opportunity';
  filled: number;             // 0..segments
  segments: 4 | 6 | 8;
  onCompleteHint: string;     // deterministic trigger cue injected when filled === segments
  completed?: boolean;
}

export interface StoryDirectorState {
  pacing: StoryPacingMode;          // default 'balanced'
  proseLength: ProseLengthPref;     // default 'medium'
  dangerLevel: DangerLevel;         // default 'standard'
  tensionPhase: TensionPhase;       // engine-tracked: calm | rising | climax | aftermath
  turnsSinceArcBeat: number;        // incremented each action turn, reset when arc advances
  turnsSinceEncounter: number;      // reset on start_encounter
  /** Player-editable Scene Direction / Author's Note (injected in blk_volatile_tail — never breaks cache!) */
  authorNote: string;
  /** One-shot pacing nudge cleared automatically after the next LLM turn */
  pendingNudge?: 'introduce_hook' | 'escalate' | 'breathing_room' | 'plot_twist' | 'advance_arc' | null;
}
```

- **Engine-Driven Pacing Cues (`buildDirectorCue()` in `src/engine/promptBuilder.ts` → injected in `blk_volatile_tail`):**
  - Always reflects `pacing`, `proseLength`, `dangerLevel`, `tensionPhase`, and active `authorNote`.
  - Automatically injects gentle, non-intrusive cadence nudges when thresholds cross:
    - If `turnsSinceArcBeat >= threshold` (`slow_burn`: 10, `balanced`: 6, `fast_paced`: 3) and an active arc exists → `"Pacing cue: weave a subtle clue, rumor, or complication for active arc [<arc.id>] if natural."`
    - If a `StoryClock` just hit `filled === segments` → `"CLOCK TRIGGERED [<label>]: Resolve this event in the scene now (<onCompleteHint>)!"`
    - If `pendingNudge` is set by the player → inject the exact steering instruction and clear `pendingNudge` once consumed!
- **Story Control UI (in `JournalPanel` top tab `Director` OR quick popover from Story Header):**
  - Segmented pills for **Pacing** (`Slow Burn` | `Balanced` | `Fast`), **Length** (`Short` | `Medium` | `Detailed`), **Danger** (`Story` | `Standard` | `Hardcore`).
  - Editable **Scene Direction / Author's Note** box (e.g., `"Keep the tavern tense; have the informant test the player's loyalty"`).
  - 1-tap **Pacing Nudge Chips** (`+ Introduce Hook`, `↑ Escalate Tension`, `☕ Quiet Moment`, `⚡ Plot Twist`, `→ Advance Arc`).
  - **Active Story Clocks** list (visual segmented ring/bar, e.g., `●●●○ 3/4 City Watch Suspicion`), with manual +/- or delete controls.

#### 4.2 Narrative-Driven & On-Demand Story Arcs + Contracts
Extend `StoryArc` (`src/types/game.ts:494-503`):
- `arcType?: 'main' | 'companion' | 'faction' | 'mystery';`
- `clues?: string[];` (bulleted leads discovered during the arc)
- `deadlineDay?: number;` (optional clock tie-in)

Extend `BountyQuest` (`src/types/game.ts:254-291`):
- Add `'onEnemyKeywordKilled'` and `'onMilestone'` to `BountyObjectiveType`.
- Add `difficulty?: 'minor' | 'standard' | 'major' | 'elite'`, `category?: 'hunt' | 'investigate' | 'deliver' | 'escort' | 'duel' | 'gather'`, `giverName?: string`, `giverNodeId?: string`, `turnInMode?: 'bounty_board' | 'giver_node' | 'anywhere'`, `matchKeywords?: string[]`, `expiresOnDay?: number`, `isDynamic?: boolean`.

Add `LlmEngineOp`s:
- `start_story_arc`: `{ title, premise, arcType?, stageTitle?, objective, resolutionHint?, deadlineDays? }` (deduplicates by normalized title).
- `advance_story_arc`: `{ arcId?, arcTitle?, completedSummary, addClue?, consequenceFlags?, arcCompleted?, nextStageTitle?, nextStageSummary?, nextStageObjective? }`.
- `create_contract`: `{ title, description, category?, objectiveType?, targetLabel, matchKeywords?, requiredCount?, difficulty?, giverName?, expiresInDays?, autoAccept? }` — **engine deterministically computes currency & XP rewards** from `partyAvgLevel` + `difficulty`!
- `progress_contract`: `{ questId?, title?, delta?, complete? }`.
- `complete_contract`: `{ questId?, title? }` (turns in via narrative and awards rewards!).
- `start_clock`: `{ label, kind: 'threat' | 'mystery' | 'opportunity', segments: 4 | 6 | 8, onCompleteHint }`.
- `tick_clock`: `{ clockId?, label?, delta?: number }` (clamped `-2..+3`).

**On-Demand Journal Generators (`src/engine/livingWorld.ts` + `JournalPanel.tsx`):**
- Add **`Generate Arc Hook (AI)`** button in `JournalPanel` (`Story arcs` tab) and **`Generate Local Contracts (AI / Offline)`** button (`Contracts` tab) — calls a lightweight one-shot prompt grounded in `worldBible`, current location, `codex`, and present NPCs (with deterministic offline fallback!) so the Journal is NEVER empty even before the LLM naturally emits quest ops!
- Auto-progress `'onEnemyKeywordKilled'` in `resolveVictory()` (`combat.ts`), expire overdue contracts cleanly on day rollover in `clock.ts`, expose `arc.id` + `consequenceFlags` + active `storyClocks` in `buildSceneSnapshot()`, and allow turning in dynamic contracts at `giverNodeId`, `'anywhere'`, or via `complete_contract` (not locked to Oakhaven's `hasBountyBoard`).

---

### Phase 5 (P1): Enhanced Character Sheets, Structured Appearance & Neutral/Direct Prompt Injection

#### 5.1 Structured Physical Profile & Neutral Fact-Sheet Schema (`src/types/game.ts`, `src/data/sandboxWorld.ts`)

Add a clean structured appearance object to `Entity`, `DraftPersonEntry`, `CustomWorldDraft['protagonist']`, and ambient NPCs:
```ts
export interface CharacterAppearance {
  gender?: string;           // e.g., "Female", "Male", "Non-binary"
  age?: string;              // e.g., "23"
  height?: string;           // e.g., "165 cm"
  weight?: string;           // e.g., "53 kg"
  hairStyle?: string;        // e.g., "Long straight, side bangs"
  hairColor?: string;        // e.g., "Black"
  eyeColor?: string;         // e.g., "Emerald green"
  /** Bust-Waist-Hip measurements — populated for female characters, omitted otherwise */
  bwh?: string;              // e.g., "88-58-86 cm"
  build?: string;            // optional neutral build tag: "Slender", "Athletic", "Stocky"
  notableFeatures?: string;  // neutral tags: "small mole under left eye, faint scar on right hand"
  outfit?: string;           // neutral clothing summary: "cropped dark jacket, pleated skirt, leather boots"
}
```
- Attach `profile?: CharacterAppearance` (optional so all existing saves remain 100% compatible) to:
  - `Entity` (`src/types/game.ts`)
  - `WorldNode['ambientNpcs'][number]` (`src/types/game.ts`)
  - `DraftPersonEntry` and `CustomWorldDraft['protagonist']` (`src/data/sandboxWorld.ts`)
- **Rule for `bwh`:**
  - Automatically shown in Character Creation / NPC forms and generated by AI **when `gender` indicates female** (e.g., `female`, `woman`, `girl`, `she/her`), and omitted cleanly when male/other/unspecified (still editable if user wants).

#### 5.2 Neutral, Direct Presentation (Less Prosey!) Across Generators, UI & XML Injection

1. **Fix Character Sheet Generators (`src/engine/worldBuilder.ts`, `src/engine/livingWorld.ts`):**
   - Update `buildProtagonistAssistPrompt()`, `buildNpcSheetGenPrompt()`, and `WORLD_JSON_CONTRACT` (`people` entries) with explicit **Anti-Prose Style Rules**:
     - *"Write all character fields in neutral, objective, direct fact-sheet style — no purple prose, metaphors, poetic clichés, or dramatic narration. Use plain, concrete descriptors."*
     - Output structured `profile` fields (`gender`, `age`, `height`, `weight`, `hairStyle`, `hairColor`, `eyeColor`, `bwh` for female characters, `notableFeatures`, `outfit`) alongside concise neutral `summary` (`blurb`), `background` (2–3 plain factual bullets/sentences), `voice` (plain speech pattern), `never` (direct behavioral rule), and `samples` (2 short natural lines).
2. **Fix Character Sheet Prompt Injection (`src/engine/promptBuilder.ts:101-171`):**
   - **Fix 1 — Eliminate Duplicate `<blurb>` / `<background>` Injection:** If `blurb` is just a prefix/substring of `background`, omit duplicate text.
   - **Fix 2 — Inject Clean, Structured, Neutral `<character>` XML (BP2 — Static):**
     ```xml
     <character id="npc_mira" name="Mira" role="Healer">
       <identity gender="Female" age="22" race="Human" class="Acolyte" />
       <appearance height="163 cm" weight="51 kg" hair="Long braided, chestnut" eyes="Hazel" bwh="84-57-85 cm">
         <features>freckles across nose</features>
         <outfit>white linen tunic, brass sun pendant, travel cloak</outfit>
       </appearance>
       <summary>Sun-chapel medic; practical, calm under pressure.</summary>
       <background>Trained at the coastal abbey before joining frontier escorts.</background>
       <voice>Warm, concise, reassuring; avoids jargon.</voice>
       <never>Never mocks injured allies or abandons patients.</never>
       <samples>Hold still, this will sting. | Stay behind the shield line.</samples>
     </character>
     ```
     - Note how compact, scannable, neutral, and token-efficient this XML is! Every attribute is factual and unambiguous, so the LLM stops inventing/forgetting hair color, eye color, height, or build mid-story.
   - **Fix 3 — Inject Present Room Ambient NPCs into `blk_volatile_tail` (`scene_snapshot`)!**
     - Currently ambient NPCs are ONLY listed as `Name (id: amb_1)` with zero appearance or blurb!
     - Add a compact `<room_npcs>` block inside `scene_snapshot` (volatile tail — **preserves BP2 cache 100%!**) containing each present ambient NPC's `id`, `name`, `gender`/`age`, compact `appearance` (`height`, `weight`, `hair`, `eyes`, `bwh` if female, `outfit`), `blurb`, and tracked `mood`/`affinity`/`localMemories`.
   - **Fix 4 — Upgrade NovelAI Portrait Prompt Builder (`src/engine/novelaiClient.ts:140-160`):**
     - `buildPortraitPromptFromCharacter()` reads `profile` (`gender`, `hairColor`, `hairStyle`, `eyeColor`, `build`, `notableFeatures`, `outfit`, `age`, `race`, `className`) directly into clean comma-separated visual tags so generated portraits match the character sheet accurately!
3. **Neutral, Direct Character Sheet UI (`WorldCreationStudio.tsx`, `CharacterPanel.tsx`, `PartyPanel.tsx`):**
   - Add a clean **Physical Profile** grid in Stage 3 of `WorldCreationStudio`, `CharacterPanel` (`Overview` / `Identity`), and `PartyPanel` (compact key-value tiles: `Gender`, `Age`, `Height`, `Weight`, `Hair`, `Eyes`, `BWH` [shown for female characters], `Features`, `Outfit`) — direct, clean reference layout without walls of italic prose.
   - Allow editing any physical field live via `SET_ENTITY_FIELD` / `SET_ENTITY_PROFILE` without resetting the campaign.

---

### Phase 6 (P1–P2): Dynamic Economy, Living Cast, Time/Rest, `vit`/`con` Fix, Locations, `gameMode` & Prompt Contract

#### 6.1 Dynamic Items, Inventory, Currency & Shops
- Add `dynamicItems?: ItemDef[]` to `GameStateSnapshot`, merged into `resolveWorldPackForState()` (`sandboxWorld.ts:323-331`) so `getItemDef()`, `InventoryPanel`, `CharacterPanel`, `equipItemOnEntity()`, and `recalculateEntityDerived()` all work seamlessly.
- Add engine-clamped `LlmEngineOp`s: `grant_item`, `remove_item`, `adjust_currency`, `equip_item`, `register_shop` (populates `shopStock[nodeId]` and enables `hasShop: true` on the node).
- Replace hardcoded `'g'` / `'gold'` strings across `InventoryPanel`, `JournalPanel`, `ContextActions`, and `gameEngine.ts` with `ruleset.currencies[0]`.

#### 6.2 Living Cast, Scene NPCs, Mood, Statuses & Flags
- Add `LlmEngineOp`s:
  - `spawn_npc`: `{ name, blurb, profile?: CharacterAppearance, dialogueLine?, role? }` — upserts into current node's `ambientNpcs` (cloning into `dynamicNodes` if needed).
  - `recruit_companion`: `{ name, entityId?, role?, blurb?, profile?: CharacterAppearance, voice?, never?, samples?, addToParty? }` — promotes ambient NPC (preserving portrait, profile, memories) or creates Tier 2 companion at party average level with valid pack-aware skills, gambits, and generated 3×10 skill tree!
  - `leave_party`, `set_mood`, `apply_status`, `clear_status`, `set_flag` (fires `onDialogueFlag` quest hooks).
- Add `ambientNpcState?: Record<string, { affinity?: number; mood?: string; memoryNotes?: ... }>` on `GameStateSnapshot` so `grant_affinity`, `add_npc_memory`, and `set_mood` work on **both** `state.entities` AND ambient NPCs.

#### 6.3 Time, Resting, Locations, `vit`/`con` Bug & Codex Dedup
- Add `advance_time` (`5..1440` min), `rest` (`short` = 60m + 40% HP/MP; `long` = 480m + full restore + clear statuses), and `grant_xp` (`tier: 'minor' | 'moderate' | 'major'`).
- Remove hardcoded `"Wayfarer Inn"` (`gameEngine.ts:1008`) and `"Ironworks"` (`clock.ts:103`). Allow resting on any safe-zone town node.
- Route `discover_location` in `APPLY_LLM_TURN` through clock advancement + `onNodeEntered` hooks, and support optional `hasShop`, `hasBountyBoard`, `innCost`. Allow `travel` op to match by exit label / node name fallback; include node IDs + `dialogueFlags` in `buildSceneSnapshot()`.
- **Fix `vit` vs `con`/`cha` Attribute Mismatch Bug:** Align `WORLD_MECHANIC_PRESETS` & `createEmptyWorldDraft()` (`sandboxWorld.ts`) with `mmorpg-ruleset.json` (`str, dex, int, vit, wis`), and in `worldBuilder.ts:108` accept `vit` while aliasing LLM `"con"` → `"vit"` so genre presets (`Chassis`, `Grit`) and race/class bonuses actually persist!
- Deduplicate Codex entries by normalized `title` in `createCodexEntry()` (`src/engine/codex.ts:30-52`).

#### 6.4 Wire `state.gameMode` & Overhaul Prompt Contract
- Wire `state.gameMode` (`'rpg' | 'slice_of_life' | 'chat'`) into `promptBuilder.ts` and `App.tsx`.
- Overhaul `DEFAULT_MAIN_RP_BLOCKS` (`blk_static_rules`) and `DEFAULT_INTENT_PARSER_BLOCKS` (`src/data/llmDefaults.ts`):
  - **Bold Combat Trigger Rule:** Any hostile clash, ambush, brawl, monster attack, or duel → emit `start_encounter` with `enemies` and set `"roll_request": null`. NEVER use `roll_request` to initiate combat, roll initiative, or resolve combat attacks. Reserve `roll_request` strictly for out-of-combat skill checks.
  - Compact categorized Engine Ops reference (Combat, Journal/Clocks, Items/Shops, Cast/NPCs, Time/World).
  - Explicit style guidance to respect character `<appearance>` facts accurately and obey `<director_cue>`.
- Bump `promptContractVersion: 2` in `LlmGlobalSettings` (`src/types/llm.ts`, `src/store/llmSettings.ts`) so `migrateLlmSettings()` auto-refreshes default `main_rp` and `intent_parser` blocks cleanly.

---

## 3. Verification & Test Checklist

Every phase must pass:
```bash
npm test
npm run build
```

1. **Phase 1 (`src/__tests__/dynamicCombat.test.ts`):**
   - Dynamic `start_encounter` in Sandbox (`pack.mobs === []`), `encounter_start` event, fallback gold/XP, unknown `mobIds` synthesis, `non_lethal` yield at 1 HP, `add_enemies`, `end_combat`.
   - Outlier tiers (`minion`..`overwhelming`), `levelHint` clamping, known NPC promotion.
   - Regression tests: player `single_ally` heal targets ally; enemy `all_allies` heal targets enemies; `self` heal/cleanse works; enemy AI checks MP & `silenced`; `caster` retreats to `Far`; `skirmisher` focuses lowest HP; boss Phase 2 at ≤50% HP + telegraph + `stunned` interrupt; free 1/turn movement step; simultaneous `start_encounter` + `roll_request` suppresses `roll_request`; sandbox companions have valid skills & gambits.
2. **Phase 2 (`src/__tests__/progression.test.ts`):**
   - `grantXp()` awards `+3 unspentStatPoints` and `+1/+2 unspentSkillPoints`; `ALLOCATE_STAT_POINTS` validates bounds & updates derived stats; companion `auto` vs `manual` build mode.
3. **Phase 3 (`src/__tests__/skillTree.test.ts`):**
   - `generateDeterministicSkillTree()` builds 3×10 tree for protagonist AND companions; LLM flavor binding locks engine math; `UNLOCK_SKILL_NODE` enforces prerequisites/SP and applies passive bonuses (`recalculateEntityDerived` + combat hooks); `EQUIP_SKILL`/`UNEQUIP_SKILL`/`REORDER_EQUIPPED_SKILL`/`RESPEC_SKILL_TREE`; `evaluateCompanionGambit()` dynamically uses equipped skill tree skills.
4. **Phase 4 (`src/__tests__/storyDirectorAndJournal.test.ts`):**
   - `start_story_arc` (with dedup), `advance_story_arc`, `create_contract` (engine-computed rewards), `onEnemyKeywordKilled` auto-progress, `complete_contract`, sandbox turn-in, `start_clock`/`tick_clock` completion trigger, `buildDirectorCue()` cadence & `authorNote` injection into `blk_volatile_tail` without touching BP1–BP3 hashes.
5. **Phase 5 (`src/__tests__/characterSheets.test.ts`):**
   - Structured `CharacterAppearance` (`gender`, `age`, `height`, `weight`, `hairStyle`, `hairColor`, `eyeColor`, `bwh` conditional on female, `notableFeatures`, `outfit`) persists through `WorldBuilder` → `createCustomWorldState` → `buildCharacterStaticXml()` (no `<blurb>`/`<background>` duplication) and `<room_npcs>` in `scene_snapshot` (BP2 cache unchanged when changing rooms!).
   - `buildPortraitPromptFromCharacter()` formats structured appearance traits cleanly.
6. **Phase 6 (`src/__tests__/narrativeIntegration.test.ts`):**
   - `grant_item`/`equip_item`/`remove_item`/`adjust_currency`/`register_shop` in Sandbox; `spawn_npc`/`recruit_companion`/`set_mood`/`apply_status`/`set_flag`/ambient NPC affinity & memory; `advance_time`/`rest`; `discover_location` clock/quest hooks; `vit`/`con` attribute mapping fix; Codex title dedup; existing prompt-cache prefix tests in `src/__tests__/milestone3.test.ts` remain 100% green.
