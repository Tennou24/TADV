# Slice of Life (`slice_of_life`) Mode — Staged Implementation Plan

> **Core philosophy:** **Life sim first, LLM RP second.** Deterministic TypeScript engines own time blocks, energy, mood/condition, money, life stats, schedules, bond tiers, confession gates, phone pings, jobs, rent, dates, events, errands, and minigames. The LLM narrates scenes, stays in-voice, respects pronouns and boundaries, and emits bounded SoL ops — never inventing fake progress, forcing romance, or rewriting math.
>
> **Strict mode isolation:** Just like combat and `BattleStage` are locked exclusively to `'rpg'` mode, every mechanic, state block, UI panel, and engine op in this plan activates **only** when `(state.gameMode ?? 'rpg') === 'slice_of_life'`. Existing `'rpg'` saves, UI, prompts, and tests remain untouched.

---

## Global Rules for Implementing Agents (Read First!)

1. **ONE STAGE AT A TIME — HARD STOP GATE.** Implement only the stage requested by the user. When its checklist and Verification Gate pass, **stop**, report what was built and verified, and wait for explicit approval before starting the next stage.
2. **NO SCOPE CREEP / NO PRE-BUILDING.** Do not stub, pre-wire, or implement features listed under later stages' "Out of Scope" sections.
3. **Strict RPG & Test Isolation.** Do not modify RPG combat behavior (`BattleStage`, `combat.ts`, `enemyAi.ts`, `gambits.ts`, `dynamicEnemies.ts`, `skillTree.ts`). Preserve all existing `src/__tests__/narrativeIntegration.test.ts` and `src/__tests__/auditFixes.test.ts` expectations (`grant_item`, `adjust_currency`, `spawn_npc`, `recruit_companion`, `grant_affinity`, `add_npc_memory`, `set_mood`, `advance_time`, `rest`, `Mode: slice_of_life`, and combat lock-out).
4. **Optional Fields Only.** All new SoL fields on `GameStateSnapshot`, `Entity`, and `ItemDef` must be optional (`lifeSim?`, `lifeProfile?`, `relationship?`, `lifeTags?`, `giftable?`, `energyRestore?`, `moodRestore?`, `outfitStyle?`) with safe defaults in `migrateGameState`.
5. **Prompt-Cache Safety.** Never inject mutable turn-by-turn state into `blk_static_rules` (BP1) or `blk_cast_xml` (BP2). Volatile SoL state belongs strictly in `blk_volatile_tail`.
6. **Windows PowerShell 5.1.** Use `npm.cmd` (never `npm`) and chain commands with `;` + `$LASTEXITCODE` checks (never `&&`/`||`).

---

## Locked Design Summary

| Area | Decision |
| :--- | :--- |
| **Romance & All Gender Pairings** | **Unified Bond track (`0–1000`, Tiers `0–5`) → Confession Gate at Tier 3+.** Platonic run = simply don't confess (zero penalty, full Tier 5 perks). Supports **all gender pairings** (`Everyone Open` default, optional `Custom Orientations` including `platonic_only` / Ace-Aro, plus `Monogamous` vs `Polyamorous` toggle). Structured pronouns (`sub/obj/pos/ref/pluralVerb`) prevent deterministic misgendering. |
| **Time System** | **Im@s / Persona 4-slot discrete blocks:** `Morning (08:00) → Afternoon (13:00) → Evening (18:00) → Night (21:30) → Sleep (Next Day 08:00)`. Walking around town, browsing, gifting, Phone messages, `Advise`, and free LLM RP cost **0 slots**. Only **1 major activity** (or `Relax / Nap` / `Sleep`) advances the slot. |
| **Calendar & Weather** | **14-day seasons** (configurable `14` or `28` in World Studio), weekday/weekend split, deterministic weather (`sunny/cloudy/rainy/windy/snow`) from `rngSeed + day`, rainy-day indoor bonuses. |
| **Balanced Economy** | Starting funds `180`, weekly rent `140` (Sunday night, toggleable off for cozy sandbox), Lv 1 base shift `65` + tips `10–35` (**~2 shifts/week covers rent**, 3rd funds gifts/dates). Missed rent = `Overdue` notice + mild `Stressed` Mood dip (**no game-over**). Choice of walk-in freelance shifts vs scheduled shifts (`+20%` reliability bonus). |
| **Templates + Custom** | Flagship template **Harborlight Town** (coastal, 4 diverse adult characters) in Stage 1; **Aoi Hill Sharehouse** (campus/roommates) in Stage 6; Custom SoL flow in `WorldCreationStudio`. |
| **Familiar Mechanics Included** | *Persona* (`Ready!` rank-up, stat gates, Tier perks, rainy bonuses), *Stardew* (5-tier Gift Matrix + `Birthday ×3` + Bulletin Board), *Im@s/Volcano Princess* (Condition `Slump→Peak` + titles), *FE Three Houses* (`Conversation Deck` tea-time style vibe picks), *Tokimeki* (optional Outfit style bonus), VN affection pulse + Route Flags + Event Flowchart + Memory Album (optional NovelAI CGs), *Blue Archive/HSR* **Phone (`Messages`)**, *Uma Musume* **`✨ Synergy` pins**, *NIKKE* daily **`Advise`** prompt, *ZZZ* random street encounters, *Genshin* Tier 5 keepsakes/endings, in-game **Weekly Stamp Card**. |
| **Activity Minigames** | `Order Builder` (cafe/cooking), `Shelf Match` (bookstore/study), `Conversation Deck` (hangouts/dates/interviews/apologies), plus `Rhythm Ring Tap` (optional Stage 5B). All 15–30s, mobile 480px portrait, zero audio dependency, `reduceMotion`-safe, with `Quick Resolve`. |

### 480px Mobile Shell Target (Reached Progressively Across Stages)
- **Header:** `Weekday · Season Day · Slot · Weather`, Funds, `Energy` / `Mood (Condition)` bars, **`Phone` icon (unread dot)**, Undo, Settings.
- **Town Strip:** Characters currently at this node (`✨ Synergy` / `! Event` indicators).
- **BottomNav (SoL):** **`Me · Bonds · Bag · Life · Town`** (RPG keeps `Hero · Party · Bag · Journal · World`).

---

## In-Game Phone Architecture (Reference for Stage 3)

The Phone (`MomoTalk` / `HSR Messages` style) is a **lightweight React `BottomSheet` modal** opened from the `📱` icon in `GameHeader` — **no background daemon, no external routing, 0 slots to read/reply, 0 mandatory LLM tokens.**

### Data Model (`state.lifeSim.phone`)
```ts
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
  | { type: 'reveal_hint'; field: 'lovedTag' | 'likedTag' | 'dislikedTag' | 'birthday' | 'favoriteDateSpot'; value?: string }
  | { type: 'start_errand'; errandId: string };

export interface PhoneChoice {
  id: string;
  label: string;        // Short quick-reply chip
  npcFollowUp: string;  // Instant deterministic reply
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
  entityId: string;      // Matches Entity ID (reuses portraitOverrides) or 'system_town'
  unread: boolean;
  muted?: boolean;
  lastActivityDay: number;
  lastActivitySlot: TimeSlot;
  messages: PhoneMessage[]; // Capped at last 35 messages per thread
}
```

### Trigger Rules (Deterministic & Anti-Spam)
- Runs strictly on `advanceTimeSlot()` / `sleepRollover()` (never idle timers).
- **Daily cap:** max **1–2 new NPC pings per in-game day**; casual ping cooldown prevents the same NPC texting back-to-back days.
- **Sources:** Bond tier-ups, hangout/date invites (`schedule_invite` books straight into `scheduledDates`), birthday morning reminders, rainy-day/weekend check-ins, Sunday rent / festival notices (`system_town`), errand pings.
- **UI tabs inside Phone:**
  1. **Messages** — Thread list (avatar, preview, unread dot) + bubble chat with quick-reply chips. *(Optional AI free-text reply box comes later in Stage 6!)*
  2. **Contacts** — Quick jump to `Bonds` sheet + live location hint (`"At Saltwind Bookstore"` if Tier 1+).
  3. **Calendar** — Upcoming 7 days (birthdays, festivals, scheduled dates, rent due).
- **Cache safety:** Do **not** dump full phone transcripts into `blk_static_rules`, `blk_cast_xml`, or `StoryFeed`. Only compact pending/today summaries (e.g., `"Pending invite: Mika (Sat Evening)"`) appear in `blk_volatile_tail`. Optional free-text AI replies in Stage 6 use a separate focused call.

---

## Stage-by-Stage Implementation Roadmap

### Stage 1 — Core Types, 4-Slot Clock, Inclusive Profile & SoL Shell
**Goal:** Deliver a working, launchable **Slice of Life** campaign using **Harborlight Town** (or Custom SoL basics) where you can walk around freely, check your inclusive character sheet, trigger `Relax / Nap` and `Sleep`, and watch days/slots/seasons/weather/Condition advance — with zero RPG UI showing.

- **Allowed files (create/edit):**
  - Create: `src/types/lifeSim.ts`
  - Create: `src/engine/lifeClock.ts`
  - Create: `src/engine/lifeProfile.ts`
  - Create: `src/data/solTemplates.ts` (*Harborlight Town* only — 6–7 venues, 4 diverse adult characters, starter shops/items tagged with `lifeTags`, static schedules stubbed)
  - Create: `src/components/life/MePanel.tsx`, `src/components/life/SoLHeaderExtras.tsx` (or mode branch inside `GameHeader.tsx`)
  - Edit minimally: `src/types/game.ts` (add strictly optional `lifeSim?`, `lifeProfile?`, `relationship?`, `lifeTags?`, `giftable?`, `energyRestore?`, `moodRestore?`, `outfitStyle?`)
  - Edit minimally: `src/engine/gameEngine.ts` (safe migration defaults + SoL actions: `SOL_PASS_SLOT`, `SOL_SLEEP`, `SOL_UPDATE_PROFILE`)
  - Edit minimally: `src/engine/index.ts` (exports)
  - Edit minimally: `src/data/sandboxWorld.ts` (SoL draft options & creator helper)
  - Edit minimally: `src/components/panels/PanelShared.tsx` (`bwh` strictly opt-in / decoupled from female-only regex when in SoL mode)
  - Edit minimally: `src/components/campaign/WorldCreationStudio.tsx` (unlock `Slice-of-Life` card in Stage 1; template selector + minimal pairing/season/rent/identity controls for SoL)
  - Edit minimally: `src/components/layout/GameHeader.tsx`, `src/components/layout/BottomNav.tsx`, `src/components/composer/ContextActions.tsx`, `src/components/panels/DrawerSheet.tsx`, `src/App.tsx` (mode-switched `Me · Bonds · Bag · Life · Town` shell; `Bonds`/`Life` can show clean placeholder cards for Stages 2–4; Phone icon stub optional/disabled until Stage 3)
  - Create test: `src/__tests__/solStage1.test.ts`
- **Checklist:**
  - [ ] `src/types/lifeSim.ts` defines `TimeSlot`, `Season`, `Weather`, `ConditionTier`, `StructuredPronouns`, `LifeProfile`, `RelationshipState`, `LifeSimState`, and `PhoneState` types (only `lifeSim` clock/stats/resources initialized in Stage 1).
  - [ ] `lifeClock.ts`: 4-slot progression (`Morning 08:00 → Afternoon 13:00 → Evening 18:00 → Night 21:30 → Sleep`), weekday (`Mon–Sun`), configurable 14/28-day season, deterministic weather (`rngSeed + day`), Condition tiers (`Slump → Normal → Good → Peak`), late-night fatigue (`80/100` Energy next morning if strenuous at Night), `06:00` rollover sync with `clock.ts`.
  - [ ] `lifeProfile.ts`: structured pronoun presets (`she/her`, `he/him`, `they/them`, `she/they`, `he/they`, custom) + `{sub}/{obj}/{pos}/{ref}/{is_are}` formatter; pairing compatibility helper (`everyone_open` vs `custom_orientations` + `platonic_only` + `monogamous`/`polyamorous`).
  - [ ] *Harborlight Town* starter template with 4 diverse adult NPCs (varied genders/pronouns/personalities) and 5 Life Stats (`Charm`, `Wit`, `Craft`, `Fitness`, `Empathy`).
  - [ ] SoL UI shell hides `HP`/`MP`, `BattleStage`, `Hunt`/`Forage`/`Chest`, `Skill Tree`, weapon/armor slots, and RPG attributes.
  - [ ] Free movement between town locations consumes 0 slots & 0 Energy.
- **Explicitly OUT OF SCOPE for Stage 1:** Bond progression/Confession Gate UI, Gift Matrix, `Advise`, Phone modal/pings, Jobs/Rent execution, Stamp Card, Dates, Minigames, Memory Album, Event Flowchart, SoL LLM prompt/ops changes, *Aoi Hill Sharehouse* template.
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (including new `solStage1.test.ts` checking 4-slot rollover, 14/28-day season wrap, weather determinism, pronoun formatter, pairing compatibility matrix, free travel, and unchanged RPG/narrative tests); `npm.cmd run build`. **STOP after Stage 1.**

---

### Stage 2 — Unified Bond Track, Confession Gate, Schedules, `✨ Synergy` & 5-Tier Gifts
**Goal:** Bring the town's cast to life with moving 4-slot schedules, unified Bond progression (`0–1000`, Tiers `0–5`), inclusive Confession / QPP Gate, `✨ Synergy` detection, 5-tier Gift Matrix (`Birthday ×3`), and NIKKE-style daily `Advise`.

- **Allowed files (create/edit):**
  - Create: `src/engine/relationships.ts` (Bond math, Tier `0–5`, `Ready!` threshold flag, Confession/QPP/Stay-Friends branching, Mono/Poly tension, `Apologize / Talk It Out`, daily caps, milestones, Tier perks, gift scoring by `lifeTags`, `Birthday ×3`, auto-discovered preference log, `Advise` daily prompts)
  - Create: `src/engine/lifeSchedules.ts` (weekday/weekend × 4-slot NPC placement resolver + `✨ Synergy` helper returning Tier 2+ NPCs co-located at a venue)
  - Create: `src/components/life/BondsPanel.tsx` (roster cards with `Ready!` & `✨ Synergy` badges, full expandable Character Sheet, Gift picker with known Loved/Liked badges, Confession/QPP controls, Schedule table, Milestones log)
  - Create: `src/components/life/AdviseModal.tsx` (daily 0-slot 2-choice prompt) + tiny `+Bond` affection toast using `haptics.ts`
  - Edit minimally: `src/engine/gameEngine.ts` (actions: `SOL_GIVE_GIFT`, `SOL_ANSWER_ADVISE`, `SOL_CONFESS`, `SOL_SET_QPP`, `SOL_STAY_PLATONIC`, `SOL_APOLOGIZE`, `SOL_CHECK_SYNC_AMBIENT`)
  - Edit minimally: `src/components/layout/PartyStrip.tsx` (or SoL Town Strip), `src/components/composer/ContextActions.tsx` (`Give Gift`, `Advise`), `src/components/panels/InventoryPanel.tsx` (SoL giftable/snack tags & restore use), `src/components/panels/WorldPanel.tsx` (live NPC presence + `✨ Synergy` pins per venue), `src/components/panels/DrawerSheet.tsx`, `src/App.tsx`
  - Create test: `src/__tests__/solStage2.test.ts`
- **Checklist:**
  - [ ] Single unified Bond track (`0–1000`, Tiers `0–5`); Confession & QPP unlock strictly at `Tier 3+` (respecting `everyone_open` / `custom_orientations` / `platonic_only`).
  - [ ] Platonic path never penalizes ignoring Confession; Mono mode triggers Tension on 2nd romantic confession, Poly mode allows multiple partners cleanly.
  - [ ] Weekday/weekend 4-slot schedules move NPCs across *Harborlight Town*; `Town` map and strip reflect current slot live + show `✨ Synergy` badge for Tier 2+ friends.
  - [ ] 5-tier Gift Matrix (`Loved +80`, `Liked +45`, `Neutral +20`, `Disliked -20`, `Hated -40`, `Birthday ×3`, daily 1-gift cap) auto-logs discovered tags on the sheet.
  - [ ] `Advise` daily 0-slot prompt (`+20` aligned / `+10` alternate, never harsh loss) with affection popup toast + haptic tap (`reduceMotion`-safe).
  - [ ] Toggleable `Show Vibe Hints` setting for SoL.
- **Explicitly OUT OF SCOPE for Stage 2:** In-game Phone UI/pings, Jobs/Rent/Stamp Card, Festivals/Heart Event cutscenes/Flowchart, Dates/Minigames, Memory Album/CGs, SoL LLM ops.
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (`solStage2.test.ts` covering Bond tiers, Confession/QPP/platonic invariance, mono vs poly, Gift Matrix + `Birthday ×3` + discovery log, daily caps, schedules, `✨ Synergy`, `Advise`, and zero RPG regression); `npm.cmd run build`. **STOP after Stage 2.**

---

### Stage 3 — In-Game Phone (`MomoTalk` / `HSR` Style)
**Goal:** Ship the self-contained, zero-token, 0-slot **Phone** modal with deterministic ping triggers, quick-reply chips, unread dot badge, Contacts shortcut, and 7-day Calendar preview.

- **Allowed files (create/edit):**
  - Create: `src/engine/lifePhone.ts` (thread management, 35-msg cap, daily 1–2 ping cap + cooldowns, trigger engine wired to slot advance / sleep rollover, `applyPhoneChoice` effects including `schedule_invite` hook, `reveal_hint`, `bond`, `mood`, `set_flag`)
  - Create: `src/data/solPhonePings.ts` (starter deterministic pings for *Harborlight Town* cast + `system_town` birthday/weather/rent-reminder alerts)
  - Create: `src/components/life/PhoneModal.tsx` (`Messages`, `Contacts`, `Calendar` tabs; avatar bubbles; quick-reply chips; unread dot)
  - Edit minimally: `src/engine/gameEngine.ts` (actions: `SOL_OPEN_PHONE`, `SOL_MARK_THREAD_READ`, `SOL_REPLY_PHONE_CHOICE`, trigger hook in slot/sleep rollover)
  - Edit minimally: `src/components/layout/GameHeader.tsx`, `src/App.tsx` (unread dot badge & modal trigger)
  - Create test: `src/__tests__/solStage3.test.ts`
- **Checklist:**
  - [ ] Clicking Phone icon opens `BottomSheet` with `Messages`, `Contacts` (live tier-gated NPC locations), and `Calendar` (7-day upcoming summary).
  - [ ] Unread dot clears accurately when threads are read.
  - [ ] Daily ping cap (`≤2` NPC pings/day) & cooldown prevent spam.
  - [ ] Quick-reply choices execute deterministic effects (`bond`, `mood`, `set_flag`, `reveal_hint`, `schedule_invite` stubbed cleanly into `scheduledDates` list).
  - [ ] Reading/answering costs 0 slots and 0 Energy; zero LLM calls made in this stage.
- **Explicitly OUT OF SCOPE for Stage 3:** Free-text AI reply inside Phone (Stage 6), Town Social Feed, Jobs/Rent deduction logic, Minigames, Date session runner.
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (`solStage3.test.ts` covering caps, cooldowns, thread pruning, unread counts, quick-reply effects, `schedule_invite` creation, `0` slot cost, RPG isolation); `npm.cmd run build`. **STOP after Stage 3.**

---

### Stage 4 — Jobs, Balanced Rent, Weekly Stamp Card, Events & Route Flowchart
**Goal:** Complete the daily life economy and narrative event loop: walk-in vs scheduled shifts (with `✨ Synergy` pay/XP boost), Lv 1–5 promotions, weekly Sunday rent (`Overdue` state, zero game-over), Weekly Stamp Card, Bulletin Board errands, seasonal/birthday/Bond-tier events, ZZZ-style random street encounters, and character Event Flowchart.

- **Allowed files (create/edit):**
  - Create: `src/engine/jobs.ts` (shifts, Energy/Mood/Condition/Stat/Synergy pay & XP formula, Lv 1–5 promotions, walk-in vs scheduled `+20%` reliability bonus, `Quick Work` baseline, Sunday rent + `Overdue` + loan-event safety net)
  - Create: `src/engine/lifeEvents.ts` (conditional Bond Tier 2–5 Heart Events, birthdays, seasonal festivals, Confession/QPP/Repair choice scenes, ZZZ-style random venue encounter check, Weekly Stamp Card tracking)
  - Create: `src/components/life/LifePanel.tsx` (`Calendar`, `Jobs & Bills`, `Errands` reusing `bounties` semantics, `Director` tab shortcut)
  - Create: `src/components/life/EventChoiceModal.tsx` (branching event cards with `[Charm Lv 3]` tags & `Route Flag` recording)
  - Create: `src/components/life/EventFlowchart.tsx` (compact vertical non-spoilery route tree inside `Bonds` sheet)
  - Create: `src/components/life/WeeklyStampCard.tsx` (in-game weekly checklist inside `MePanel`)
  - Edit minimally: `src/data/solTemplates.ts` (add jobs, errands, seasonal festivals, Tier 2–5 event scripts & street encounters for *Harborlight Town*)
  - Edit minimally: `src/engine/gameEngine.ts` (actions: `SOL_WORK_SHIFT`, `SOL_ENROLL_SHIFT`, `SOL_TRAIN_ACTIVITY`, `SOL_PAY_RENT`, `SOL_CLAIM_STAMP_REWARD`, `SOL_RESOLVE_EVENT_CHOICE`, `SOL_TRIGGER_ENCOUNTER`)
  - Edit minimally: `src/components/life/BondsPanel.tsx` (embed `EventFlowchart`), `src/components/life/MePanel.tsx` (embed `WeeklyStampCard`), `src/components/composer/ContextActions.tsx` (`Work Shift`, `Train / Study`, `Event!`), `src/components/panels/DrawerSheet.tsx`, `src/App.tsx`
  - Create test: `src/__tests__/solStage4.test.ts`
- **Checklist:**
  - [ ] Balanced economy verified: 2 shifts/week cover starter rent (`140`), missed rent sets `Overdue` + mild `Stressed` mood (never game-over), Cozy toggle disables rent cleanly.
  - [ ] `✨ Synergy` co-worker/study-buddy presence grants `+35%` stat XP + bonus Bond.
  - [ ] Weekly Stamp Card rewards strictly on in-game weekly actions (zero real-world clock use!).
  - [ ] Heart Events, Festivals, Birthdays, and Confession/QPP/Repair choice cards write `dialogueFlags` and unlock Flowchart nodes.
  - [ ] Street encounters appear occasionally on venue entry as optional 1-tap cards.
- **Explicitly OUT OF SCOPE for Stage 4:** Interactive minigames (Stage 5A), Date 3-beat runner (Stage 5A), Outfits/Memory Album/CGs (Stage 5B), SoL LLM ops (Stage 6).
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (`solStage4.test.ts` verifying 2-shift rent math, Overdue behavior, promotions, Synergy multipliers, Stamp Card reset, event prerequisites & flags, Flowchart states); `npm.cmd run build`. **STOP after Stage 4.**

---

### Stage 5A — Dates & Activity Minigames (MVP Trio)
**Goal:** Ship interactive Hangouts/Dates (3-beat flow, in-person or Phone-scheduled, optional AI aftermath narration button) and the 3 core activity-matched mobile minigames with `Quick Resolve` fallback.

- **Allowed files (create/edit):**
  - Create: `src/engine/dates.ts` (invite acceptance logic with clear hints, standing-up Tension penalty, 3-beat session state, Vibe `0–100` → `Awkward/Nice/Great/Unforgettable` rewards, Anniversary milestone logging)
  - Create: `src/components/life/DateModal.tsx` (3-beat overlay + optional `"Narrate Scene (AI)"` hook)
  - Create: `src/components/life/minigames/OrderBuilder.tsx` (cafe/cooking jobs & cooking dates)
  - Create: `src/components/life/minigames/ShelfMatch.tsx` (bookstore/study/tutoring memory flip)
  - Create: `src/components/life/minigames/ConversationDeck.tsx` (hangouts/dates/interviews/apologies — *FE Three Houses* Tea Time style, discovers sheet tags!)
  - Edit minimally: `src/engine/gameEngine.ts` (actions: `SOL_SCHEDULE_DATE`, `SOL_START_DATE`, `SOL_FINISH_DATE`, `SOL_CANCEL_DATE`, `SOL_APPLY_MINIGAME_RESULT`)
  - Edit minimally: `src/components/life/BondsPanel.tsx`, `src/components/life/LifePanel.tsx`, `src/components/composer/ContextActions.tsx` (`Hang Out / Date`), `src/App.tsx` (wire minigame launch into shifts/study/dates with `Quick Resolve` toggle)
  - Create test: `src/__tests__/solStage5a.test.ts`
- **Checklist:**
  - [ ] Standing up a scheduled date adds `Tension` + memory note; showing up grants Mood/Bond.
  - [ ] `Order Builder`, `Shelf Match`, and `Conversation Deck` all fit 480px portrait, require zero audio, respect `reduceMotion`, and offer `Quick Resolve`.
  - [ ] `Conversation Deck` reveals at least one undiscovered NPC preference/hint on strong performance.
  - [ ] Optional `"Narrate Scene (AI)"` uses existing narrator pattern without forcing an API call for offline play.
- **Explicitly OUT OF SCOPE for Stage 5A:** `Rhythm Ring Tap` minigame, Outfit style matching, Memory Album/CG Gallery, Tier 5 Keepsakes/Titles, SoL LLM ops.
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (`solStage5a.test.ts` covering invite logic, stood-up penalty, Vibe tier rewards, minigame scoring + `Quick Resolve` fairness); `npm.cmd run build`. **STOP after Stage 5A.**

---

### Stage 5B — Polish: Outfits, Memory Album (CG Gallery), Keepsakes & Optional `Rhythm Ring Tap`
**Goal:** Add high-delight collection & style polish on top of the complete Stage 1–5A game loop.

- **Allowed files (create/edit):**
  - Create: `src/components/life/MemoryAlbumPanel.tsx` (Polaroid gallery cards inside `Life`, optional **NovelAI / image upload Event CG** attachment reusing `db.assets`!)
  - Create: `src/components/life/minigames/RhythmRingTap.tsx` (single-thumb shrinking ring, forgiving window, static pulse fallback for `reduceMotion`)
  - Edit minimally: `src/engine/dates.ts`, `src/engine/lifeEvents.ts`, `src/engine/relationships.ts` (record Memory Album entries & award Tier 5 Keepsakes/Titles; optional `outfitStyle` bonus when matching NPC taste)
  - Edit minimally: `src/components/life/MePanel.tsx` (Outfit slot + earned Titles/Keepsakes), `src/components/life/LifePanel.tsx` (Memory Album tab), `src/components/panels/InventoryPanel.tsx` (outfit tags)
  - Create test: `src/__tests__/solStage5b.test.ts`
- **Checklist:**
  - [ ] Outfit Style tags (`Casual/Cozy/Sharp/Cute/Sporty/Formal`) give a small optional bonus on matching dates/hangouts.
  - [ ] Memory Album logs major milestones & alternate event endings (date, venue, portrait, quote/summary) and supports optional uploaded/NovelAI CG art.
  - [ ] Tier 5 (platonic, QPP, or romantic!) grants a unique Keepsake & Profile Title.
  - [ ] `Rhythm Ring Tap` ties into Gym/Festival/Arcade activities with `Quick Resolve` and `reduceMotion` fallback.
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test`; `npm.cmd run build`. **STOP after Stage 5B.**

---

### Stage 6 — SoL Prompt Contract, Bounded LLM Ops, AI Phone Reply & *Aoi Hill Sharehouse*
**Goal:** Elevate LLM RP harmony cleanly *after* the life sim is rock-solid, ship the second starter template, and add SoL support to AI World Builder.

- **Allowed files (create/edit):**
  - Edit: `src/engine/promptBuilder.ts` (dedicated SoL `blk_static_rules` BP1 contract, static `LifeProfile` XML in `blk_cast_xml` BP2, compact volatile `<life_state>` + pending Phone/date summary in `blk_volatile_tail` — zero RPG combat text)
  - Edit: `src/types/llm.ts`, `src/engine/llmValidator.ts`, `src/engine/llmOpNormalizer.ts` (bounded SoL ops strictly gated to `slice_of_life`: `adjust_bond`, `adjust_life_stat`, `adjust_energy_mood`, `gift_item`, `log_relationship_milestone`, `propose_date`, `send_phone_ping`, `update_life_profile_discovery`)
  - Edit: `src/components/life/PhoneModal.tsx`, `src/store/useGameStore.ts` (optional isolated free-text AI reply inside Phone thread — never polluting `StoryFeed` prefix!)
  - Edit: `src/data/solTemplates.ts` (add Template #2: **Aoi Hill Sharehouse** — campus/roommates, 4 diverse adult characters, schedules, jobs, errands, events, phone pings)
  - Edit: `src/engine/worldBuilder.ts` (SoL mode JSON schema for generating neighborhoods, jobs, schedules, and inclusive casts)
  - Create test: `src/__tests__/solStage6.test.ts`
- **Checklist:**
  - [ ] Static cache prefixes (`blk_static_rules`, `blk_cast_xml`) remain byte-identical across SoL turns; volatile life state stays exclusively in `blk_volatile_tail`.
  - [ ] Every new SoL op is clamped deterministically, blocked in `'rpg'` mode, and preserves existing `narrativeIntegration.test.ts` behavior.
  - [ ] Free-text Phone AI reply runs in isolation without breaking main-RP prompt cache.
  - [ ] *Aoi Hill Sharehouse* passes all template integrity checks (unique IDs, valid schedules, valid gift tags, inclusive pronoun formatting).
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (full suite green including prompt-cache prefix hash checks, RPG isolation, and `narrativeIntegration.test.ts`); `npm.cmd run build`. **STOP after Stage 6 (ready for Android APK build & `v0.4.0` release review).**
