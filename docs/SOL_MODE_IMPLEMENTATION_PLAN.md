# Slice of Life (`slice_of_life`) Mode — Staged Implementation Plan

> **Core philosophy:** **Life sim first, LLM RP second.** Deterministic TypeScript engines own time blocks, energy, mood/condition, money, life stats, schedules, bond tiers, confession gates, phone pings, jobs, rent, dates, events, errands, and minigames. The LLM narrates scenes, stays in-voice, respects pronouns and boundaries, and emits bounded SoL ops — never inventing fake progress, forcing romance, or rewriting math.
>
> **Strict mode isolation:** Just like combat and `BattleStage` are locked exclusively to `'rpg'` mode, every mechanic, state block, UI panel, and engine op in this plan activates **only** when `(state.gameMode ?? 'rpg') === 'slice_of_life'`. Existing `'rpg'` saves, UI, prompts, and tests remain untouched.
>
> **Community poll finding (planning input):** Among prospective frontend users, **adult / erotic roleplay (ERP)** was the poll winner — the single most requested and sought-after use case. It is planned as **Stage 7** — an **opt-in, text-first** layer built on the same Cozy Planner shell and deterministic engines (no separate app or tab; explicit prose is generated strictly at runtime by the LLM and never committed to the repo, templates, tests, or docs).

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
| **Romance & All Gender Pairings** | **Unified Bond track (`0–1000`, Tiers `0–5`: `0 / 100 / 250 / 450 / 700 / 950`) → Confession / QPP Gate at Tier 3+.** `READY!` Heart Event gate, max 1 tier-up/NPC/day, **≥1 hangout/date required before Tier 3**, **zero idle decay**, same-gift fatigue (`100% → 50% → 25%`), and locked **Pace preset** (`Story ×1.5` / `Balanced ×1.0` / `Slow Burn ×0.6`). Platonic run = simply don't confess (zero penalty, full Tier 5 perks). Supports **all gender pairings** (`Everyone Open` default, optional `Custom Orientations` including `platonic_only` / Ace-Aro, plus `Monogamous` vs `Polyamorous` toggle). Structured pronouns (`sub/obj/pos/ref/pluralVerb`) prevent deterministic misgendering. |
| **Time System** | **Im@s / Persona 4-slot discrete blocks:** `Morning (08:00) → Afternoon (13:00) → Evening (18:00) → Night (21:30) → Sleep (Next Day 08:00)`. Walking around town, browsing, gifting, Phone messages, `Advise`, and free LLM RP cost **0 slots**. Only **1 major activity** (or `Relax / Nap` / `Sleep`) advances the slot. |
| **Calendar & Weather** | **14-day seasons** (configurable `14` or `28` in World Studio), weekday/weekend split, deterministic weather (`sunny/cloudy/rainy/windy/snow`) from `rngSeed + day`, rainy-day indoor bonuses. |
| **Balanced Economy** | Starting funds `180`, weekly rent `140` (Sunday night, toggleable off for cozy sandbox), Lv 1 base shift `65` + tips `10–35` (**~2 shifts/week covers rent**, 3rd funds gifts/dates). Missed rent = `Overdue` notice + mild `Stressed` Mood dip (**no game-over**). Choice of walk-in freelance shifts vs scheduled shifts (`+20%` reliability bonus). |
| **Templates + Custom** | Flagship template **Harborlight Town** (coastal, 4 diverse adult characters) in Stage 1; **Aoi Hill Sharehouse** (campus/roommates) in Stage 6; Custom SoL flow in `WorldCreationStudio`. |
| **Familiar Mechanics Included** | *Persona* (`Ready!` rank-up, stat gates, Tier perks, rainy bonuses), *Stardew* (5-tier Gift Matrix + `Birthday ×3` + Bulletin Board), *Im@s/Volcano Princess* (Condition `Slump→Peak` + titles), *FE Three Houses* (`Conversation Deck` tea-time style vibe picks), *Tokimeki* (optional Outfit style bonus), VN affection pulse + Route Flags + Event Flowchart + Memory Album (optional NovelAI CGs), *Blue Archive/HSR* **Phone (`Messages`)**, *Uma Musume* **`✨ Synergy` pins**, *NIKKE* daily **`Advise`** prompt, *ZZZ* random street encounters, *Genshin* Tier 5 keepsakes/endings, in-game **Weekly Stamp Card**. |
| **Visual Direction (UI)** | **Cozy Planner** (distinct from DnD dark-charcoal-and-gold): cream paper (`#FFFDF7`), lined diary feed, taped polaroid scene card, sticky-note speech blocks, corkboard polaroid `Bonds`, everyday tote `Bag`, illustrated `Town Map`, plus optional **Lamp-lit Desk** dark paper palette (Auto at `Night`, or Light/Dark toggle). |
| **RP Speech Format** | **Per-world choice:** `speechLanguage: 'english' \| 'romaji_en'` chosen in World Creation Studio (fixed in `blk_static_rules` BP1 for prompt-cache safety). In `romaji_en` mode: **Stacked** sticky-note layout (modified Hepburn romaji prominent on top, italic English `text` below), **1 sentence per speech segment** padded by English narration prose. **No word gloss, no Japanese script (`jp`).** |
| **Activity Minigames** | `Order Builder` (cafe/cooking), `Shelf Match` (bookstore/study), `Conversation Deck` (hangouts/dates/interviews/apologies), plus `Rhythm Ring Tap` (optional Stage 5B). All 15–30s, mobile 480px portrait, zero audio dependency, `reduceMotion`-safe, with `Quick Resolve`. |

### 480px Mobile Shell Target — Cozy Planner (Reached Progressively Across Stages)
- **Theme Scoping:** Scoped CSS variables (`theme-cream` / `theme-lamp`) on the SoL shell root — never alters RPG dark-charcoal-and-gold theme tokens.
- **Header:** Tilted desk-calendar date block (`Weekday · Day · Season`), 4-slot stamp row (`Morning → Night`), weather/funds/mood pills, `Energy` bar, **`Phone` icon (unread dot)**, Undo, Settings.
- **Feed (`Play`):** Taped polaroid scene card (location + live `who's here` avatars with `✨ Synergy` / `! Event` indicators) over lined diary paper; narration in serif prose, player lines with blue-ink side rule, NPC speech on tinted sticky notes (Stacked Hepburn romaji + italic English in `romaji_en` mode).
- **BottomNav (SoL):** **`Me · Bonds · Bag · Life · Town`** (RPG keeps `Hero · Party · Bag · Journal · World`).
- **Remaining Screens:** `Me` (profile, pronouns, Condition, 5 Life Stats, Weekly Stamp Card), `Bonds` (corkboard of pinned polaroids → expandable character sheet w/ Gift Notebook & schedule strip), `Bag` (everyday tote filtered by `Gift / Snack / Outfit`, zero weapon/armor slots), `Life` (`Jobs / Calendar / Errands`), `Town Map` (illustrated Harborlight coastal node map w/ live NPC pins, 0-slot travel), `Phone` (`Messages / Contacts / Calendar` BottomSheet).

---

## Cozy Planner UI & Speech Format Specification (Locked)

### Visual Tokens (`src/components/life/solTheme.css`, strictly scoped to SoL root)
| Token | `theme-cream` (Default) | `theme-lamp` (Night / Dark) | Purpose |
| :--- | :--- | :--- | :--- |
| `--p-paper` | `#FFFDF7` | `#231F1B` | Lined/dotted diary background |
| `--p-chrome` | `#FBF5EA` | `#1B1815` | Header, composer tray, BottomNav |
| `--p-card` | `#FFFFFF` | `#2C2722` | Polaroids, cards, sticky sheets |
| `--p-soft` | `#F3E9D8` | `#352F28` | Chips, secondary panels, inactive pills |
| `--p-line` | `#E6D8C0` | `#463D34` | Hairline borders & dividers |
| `--p-ink` | `#3C3328` | `#F2E8D8` | Primary text |
| `--p-sub` | `#7E6F59` | `#BFB09A` | Secondary / English translation text |
| `--p-mute` | `#A4947A` | `#8F806C` | Labels, timestamps, hints |
| `--p-acc` | `#D0705A` | `#E9967A` | Active tab, weekday label, primary CTA |
| `--p-acc-soft` | `#FFE4DC` | `#4A2E27` | Notice cards, bond/stamp pills |
| `--p-player` / `--p-player-line` | `#2F5D8A` / `#9CC3E6` | `#A7CBEB` / `#5D89B3` | Player line ink & side rule |
| `--p-cork` | `#C9A77C` | `#4A3828` | `Bonds` corkboard backing |
| `--p-map-sea` / `-land` / `-path` | `#CFE5EE` / `#EFE5CE` / `#C4AE88` | `#1E2E3A` / `#332C24` / `#685947` | Illustrated `Town Map` colors |

- **Typography:** Body/narration uses existing bundled serif (`Source Serif 4`), UI labels/controls use bundled sans (`Manrope`). Keep handwritten-style fonts strictly to short display accents (headers, polaroid captions, date stamps) and bundle a consistent webfont (e.g., via `@fontsource`) before Android release rather than relying on OS cursive fallbacks.
- **Screen-by-Screen Surface Patterns:**
  - `Play`: Tilted desk-calendar date block + 4-slot stamp row + taped polaroid scene card over lined diary paper. Narration = serif prose; player line = side-ruled blue ink; NPC speech = lightly tinted sticky note accented by character color.
  - `Me`: Dotted paper with profile card (pronouns, Condition, Outfit tag), 5 Life Stat progress bars (`Charm`, `Wit`, `Craft`, `Fitness`, `Empathy`), in-game Weekly Stamp Card, and pairing-rule shortcut.
  - `Bonds`: Corkboard grid of slightly rotated pinned polaroids (`READY!` stamp, `✨ Synergy`, pronouns, hearts, live location). Tapping opens the expandable sheet with Gift Notebook (`LOVED / LIKED / DISLIKED`), 4-slot schedule strip, Tier 3+ `Confess` / `Stay friends` actions, and (Stage 4+) Event Flowchart.
  - `Bag`: Everyday tote filtered by `All / Gift / Snack / Outfit` with known preference hints directly on cards (zero weapon/armor slots).
  - `Life`: Segmented tabs for `Jobs` (Sunday rent card + walk-in/scheduled shifts), `Calendar` (14/28-day season grid with rent/birthday/festival icons), and `Errands` checklist.
  - `Town Map`: Illustrated Harborlight coastal SVG/node map with live NPC mini-dots per slot and 0-slot travel card (`Open scene ›`).
  - `Phone`: `BottomSheet` modal (`Messages`, `Contacts`, `Calendar`) using the same `--p-*` tokens.
- **Rejected Directions (for context):** *Pocket Phone* (chat-bubble main feed felt thin for longer narration prose) and *Time-Tinted Calendar* (4-palette skewed Persona-style shifts were louder and heavier to theme/contrast-check per screen).

### Speech Format & Hepburn Romaji Pipeline (Locked — Config in Stage 1, LLM/UI in Stage 6)
- **Per-world settings** (saved in `lifeSim` config at World Creation, fixed in `blk_static_rules` BP1 so prompt caching stays byte-identical across turns):
  - `speechLanguage`: `'english' | 'romaji_en'`
  - `longVowelStyle`: `'macron' | 'ou' | 'oh'` (default `'macron'`, e.g., `ō`, `ū`)
  - *Optional detail:* `keepHonorifics?: boolean` (whether `-san / -kun / -chan` remain in English `text`).
- **Locked display mode:** **Stacked** — Hepburn romaji prominent on top of the sticky note, dashed divider, italic English `text` underneath.
- **Explicitly excluded:** **No word-by-word gloss** and **no Japanese script (`jp` kana/kanji) field**. Rejected alternate display modes: *Tap to translate* and *Inline + footnotes* (both omitted to keep scope lean).
- **Schema (`src/types/llm.ts`):** Extend `LlmSegment` with one strictly optional field:
  ```ts
  romaji?: string; // Populated only in slice_of_life worlds with speechLanguage === 'romaji_en'
  ```
  `text` remains the English line in all modes so RPG mode and missing-`romaji` fallbacks require zero special casing.
- **Prompt & validation rules (Stage 6):**
  1. **Static prompt rule (BP1, `romaji_en` worlds only):** Each speech segment is **exactly ONE sentence** in modified Hepburn romaji (particles `wa / o / e`, consistent long-vowel style, names as written) paired with English translation in `text`, padded between speech segments by plain English narration. Player writes in English.
  2. **Deterministic 1-sentence validator (`llmValidator.ts`):** Count sentence endings in `text` and `romaji`; if both have `>1` sentence and counts match, split into alternating/separate speech notes; if counts mismatch, keep the line intact and attach a non-destructive `⚠ long line` warning (never drop prose).
  3. **Deterministic Hepburn normalizer:** Normalize long vowels (`ou/oo/ō` per `longVowelStyle`), trim whitespace, fix leading capitalization, convert Japanese punctuation (`、。！？「」`) to ASCII.
  4. **Graceful fallback:** If `romaji` is absent or empty, render `text` cleanly as English. (Note: converting kanji → romaji deterministically in code requires a reading dictionary and is out of scope; the LLM emits `romaji` directly. Expect ~40–60% more speech tokens per turn when `romaji_en` is active.)

### Locked Visual Defaults
- **`theme-lamp` (Lamp-lit Desk) default behavior:** **`Auto at Night` (linked to in-game time)** — switches `theme-cream` → `theme-lamp` automatically on the in-game `Night` slot, with a manual `Auto / Cream / Lamp` override toggle.
- **Handwritten accent webfont:** Bundle an Android-safe handwritten accent font via `@fontsource` (e.g., Patrick Hand or Caveat) strictly for short display accents (headers, polaroid captions, date stamps), keeping `Source Serif 4` + `Manrope` for body prose and controls.

### Cast Reuse & Hybrid NPC Strategy (Locked)
- **Reuse existing foundation:** SoL cast members live in `state.entities` (never trapped in `ambientNpcs`), reusing `CharacterAppearance` (`bwh` decoupled from female-only regex → opt-in only), `portraitId` / `portraitOverrides` (`db.assets` + NovelAI), `llmSettings.npcSheetSchema` + `DynamicEntityFields`, `worldBuilder.ts` (`ANTI_PROSE_RULE`), and the BP2 / volatile prompt-cache split — while skipping RPG combat starter templates (`weapon`/`armor`/`skillIds`/`gambits`/`skillTree`/`HP`/`MP`) and RPG panels (`CharacterPanel`/`PartyPanel`).
- **Preset core cast (Stages 1–2):** 4–6 authored NPCs on Day 1 with full schedules, Birthdays, Phone pings, Gift Matrices, and hand-authored Heart Events. They start **`Unmet`** (or `Already Known` for roommate/sharehouse starts) and pin to the `Bonds` corkboard on first meet.
- **Dynamic expansion (Stage 6 — `+ Add to Bonds` & `+ New Contact`):**
  - **`+ Add to Bonds` (promote `spawn_npc` ambient extras):** `Add with AI` (wires `npc_sheet_gen` to its editable Prompt Block + `npcSheetSchema`, fixing the hardcoded prompt and `schema: []` gap in `llmValidator.ts`) or `Quick Add (Offline)`. Shows editable `age` (required **`>= 18`** hard floor), `pronouns`, and `homeNodeId` before confirming.
  - **Atomic move, keep the exact same `id`:** Promotes `amb_dyn_X` straight into `state.entities['amb_dyn_X']` so `portraitOverrides[id]`, chat speaker tags, and `memoryNotes` stay linked automatically; converts existing `affinity` softly into starting `bond` (capped below Tier 3); removes them from `node.ambientNpcs` and clears `ambientNpcState[id]` so they never duplicate.
  - **Deterministic SoL fill:** Anchors a 4-slot schedule around `homeNodeId` (+ 1–2 nearby venues on evenings/weekends), assigns a seeded Birthday, picks 1 loved / 1–2 liked / 1 disliked gift tag from the world's **existing** item tags, and fills neutral fallback `voice`/`never`/`samples` if offline.
  - **Full parity minus hand-authored Heart Events:** Promoted NPCs use shared Bond/Gift/`Advise`/Dates/`ScenePulse`/`✨ Synergy`/generic Phone pings/Stage 7 Command Deck + kink discovery. At Tier 2/3/4/5 `READY!` gates they run a **generic milestone card** (optional AI narration when online) so they reach Tier 5 cleanly.
  - **`+ New Contact` in `Bonds`:** 1-line trope → AI or offline draft placed onto a venue schedule.
  - **`Archive / Hide from Bonds`:** Reversible toggle pausing a promoted NPC's schedule and Phone pings without wiping history.

---

## Bond, Pacing & RP Influence Specification (Locked)

### Thresholds & Milestone Unlocks (`0–1000`, Tiers `0–5`)
| Tier | Points | Label (Platonic / QPP / Romantic) | Balanced Pace | Unlocks With Target |
| :---: | :---: | :--- | :--- | :--- |
| **0** | `0–99` | *Stranger* | Day 1 | Free RP, 1 gift/day (no hints yet), daily `Advise`, basic schedule once met. |
| **1** | `100–249` | *Acquaintance* | ~Day 1–2 | **Phone pings** start; **live location** in `Contacts`; **1st Gift hint** revealed; casual **walk/coffee** hangouts. |
| **2** | `250–449` | *Friend* | ~Day 4–5 | **`✨ Synergy`** pin (`+35%` stat XP + bonus Bond on co-located work/study); **Heart Event #1**; Phone invites; **favorite date spot & birthday** reminder. |
| **3** | `450–699` | *Close Friend / Ready!* | ~Day 7–10 | **Relationship Gate** (`Confess` / `Ask for QPP` / `Stay Friends`, zero penalty); **Heart Event #2**; **scheduled dates**; **home / private-spot visits**; personal worry/secret. |
| **4** | `700–949` | *Trusted / Dating / QPP* | ~Day 14–18 | **Heart Event #3**; **late-night (`Night` slot) hangout/call**; **outfit bonus** boosted; optional **nickname**; proactive NPC invites; **one-time favor/backup** event (e.g., small rent shortfall). |
| **5** | `950–1000` | *Soulbound / Partner / Anchor* | ~Day 24–28 | **Finale Event**; **unique Keepsake** item + **Profile Title**; **Anniversary** & festival variant; permanent **high-Synergy perk**; optional Memory Album **Epilogue CG** slot. |

### Anti-Speedrun & Anti-Grind Rules
- **`READY!` Milestone Gate:** Crossing a threshold sets `ready = true` and requires triggering that tier's Heart Event / milestone scene to advance (overflow banks cleanly up to the **next threshold − 1**, never lost).
- **Max 1 Tier-up / NPC / In-Game Day:** Prevents stacked multipliers (e.g., `Birthday ×3`) from skipping two tiers in one click.
- **≥1 Real Hangout/Date Before Tier 3:** Blocks reaching Tier 3 purely by gifting snacks at a doorway.
- **Same-Gift Fatigue:** Identical gift on consecutive days scales `100% → 50% → 25%` (resets after giving a different item or skipping 2 days).
- **Locked Pace Preset (`lifeSim.bondPace`, set at World Creation, never op-writable):**
  - `story` (`×1.5`): fast-feeling (~5–6 days to Tier 3)
  - `balanced` (`×1.0`, default): Tier 3 ~Day 7–10, Tier 5 ~late Season 2
  - `slow_burn` (`×0.6`): Tier 3 ~Day 18–22
- **Zero Idle Decay:** Bond never drops just for skipping days or focusing on work/other NPCs.

### Bond Deltas & Daily Caps
| Source | Bond Delta | Cap / Notes |
| :--- | :---: | :--- |
| Free LLM RP (`adjust_bond` op) | `-5` to `+3` per op | Hard cap **`+8` max / NPC / day** (~56 days alone to Tier 3; note: tighten further if Stage 7 explicit mode opts for deterministic-only positive bond). |
| `Advise` (0 slots) | `+20` aligned / `+10` alt | 1 / NPC / day (never harsh loss). |
| Gift (0 slots) | Loved `+80` · Liked `+45` · Neutral `+20` · Disliked `-20` · Hated `-40` | 1 / NPC / day; **`×3` on Birthday**; subject to same-gift fatigue. |
| Phone quick-reply | `+10` to `+20` | Deterministic triggers (`≤2` NPC pings/day total). |
| Synergy shift / study (1 slot) | `+20` | Co-located Tier 2+ NPC. |
| Hangout / Date (1 slot) | Awkward `+10` · Nice `+40` · Great `+65` · Unforgettable `+90` | Stood-up scheduled date = **`-35` + `Tension`**. |
| Errand for NPC | `+25` | Per completed Bulletin Board errand. |
| Heart Event completion | `+25` to `+40` | Momentum burst toward the next tier. |
| `Apologize / Talk It Out` (1 slot) | Clears `Tension`, `+15` | Restores normal RP tone & date/confession access. |

### How Bond Tiers Influence RP (Cache-Safe)
Static character sheets (`blk_cast_xml`, BP2) stay byte-identical. Each **present** NPC gets one compact line inside `blk_volatile_tail` (`<life_state>`):
```text
mika | T3 (Close Friend) | status=dating | register=casual_warm | address=first_name | boundary=affection_ok | tension=none
```
| Tier | English RP Behavior | Hepburn Romaji Register (`romaji_en` worlds) | Boundary / Romance Guardrail |
| :---: | :--- | :--- | :--- |
| **0** | Polite, brief small talk, guarded on personal topics. | Polite `desu/masu`, surname + `-san` (respecting voice). | No flirting, pet names, or trauma-dumping. |
| **1** | Remembers habits/details, initiates greetings & light jokes. | Mostly polite, occasional `yo / ne`; still `-san`. | Friendly only; light compliments. |
| **2** | Teasing, invites you into routine, mild vulnerability. | Mixed/softening; shifts toward first name or `-kun/-chan`. | Warm camaraderie; no assumed romance. |
| **3** | Real trust, seeks advice, shares worries, notices mood/Condition. | Casual `tameguchi` default (shy/formal types soften subtly); first name. | Platonic = deeply loyal, no pushy flirting; open/confessing = reciprocal tension allowed. |
| **4** | Attuned, inside jokes, supportive, initiates plans & check-ins. | Warm casual; optional nickname if player chose one. | Follows exact `status` (`dating`, `qpp`, or `platonic`). |
| **5** | Unshakable bond, recalls shared history/keepsake, quiet comfort. | Most intimate natural register for that character. | Full route expression within chosen status & world boundaries. |

- **`Tension` overlay (`status=tense`):** Short, guarded responses, declines dates/confessions, steps back a half-step in romaji warmth until repaired via `Apologize / Talk It Out` or a thoughtful gift.
- **Status invariance:** `<life_state>` explicitly tags `platonic`, `qpp`, `dating`, or `partner` so the LLM never forces romance on a platonic Tier 5 friend or treats QPP as lesser. Breakup / `Transition to Friends` at Tier 3+ resets status to `platonic` with a brief awkward cooldown instead of wiping Bond to 0.
- **Stage 7 `canBeIntimate` defaults:** `status === 'tense'` blocks until repaired; `status === 'platonic'` (`Stay Friends`) blocks until transitioned; `monogamous` mode hard-blocks a 2nd partner (switch to `polyamorous` for multi-partner/harem runs). `adjust_bond` remains clamped `[-5, +3]` / `+8` max per NPC per day (optional deterministic-only positive toggle deferred).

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
  - Create: `src/components/life/MePanel.tsx`, `src/components/life/SoLHeaderExtras.tsx` (or mode branch inside `GameHeader.tsx`), `src/components/life/solTheme.css` (scoped `theme-cream` / `theme-lamp` tokens for Cozy Planner)
  - Edit minimally: `src/types/game.ts` (add strictly optional `lifeSim?`, `lifeProfile?`, `relationship?`, `lifeTags?`, `giftable?`, `energyRestore?`, `moodRestore?`, `outfitStyle?`)
  - Edit minimally: `src/engine/gameEngine.ts` (safe migration defaults + SoL actions: `SOL_PASS_SLOT`, `SOL_SLEEP`, `SOL_UPDATE_PROFILE`)
  - Edit minimally: `src/engine/index.ts` (exports)
  - Edit minimally: `src/data/sandboxWorld.ts` (SoL draft options & creator helper)
  - Edit minimally: `src/components/panels/PanelShared.tsx` (`bwh` strictly opt-in / decoupled from female-only regex when in SoL mode)
  - Edit minimally: `src/components/campaign/WorldCreationStudio.tsx` (unlock `Slice-of-Life` card in Stage 1; template selector + minimal pairing/season/rent/identity/`speechLanguage` controls for SoL)
  - Edit minimally: `src/components/layout/GameHeader.tsx`, `src/components/layout/BottomNav.tsx`, `src/components/composer/ContextActions.tsx`, `src/components/panels/DrawerSheet.tsx`, `src/App.tsx` (Cozy Planner mode-switched `Me · Bonds · Bag · Life · Town` shell, taped polaroid scene card, desk-calendar header w/ optional Night `Lamp-lit Desk` toggle; `Bonds`/`Life` can show clean placeholder cards for Stages 2–4; Phone icon stub optional/disabled until Stage 3)
  - Create test: `src/__tests__/solStage1.test.ts`
- **Checklist:**
  - [ ] `src/types/lifeSim.ts` defines `TimeSlot`, `Season`, `Weather`, `ConditionTier`, `StructuredPronouns`, `LifeProfile`, `RelationshipState`, `LifeSimState`, and `PhoneState` types (only `lifeSim` clock/stats/resources initialized in Stage 1).
  - [ ] `lifeClock.ts`: 4-slot progression (`Morning 08:00 → Afternoon 13:00 → Evening 18:00 → Night 21:30 → Sleep`), weekday (`Mon–Sun`), configurable 14/28-day season, deterministic weather (`rngSeed + day`), Condition tiers (`Slump → Normal → Good → Peak`), late-night fatigue (`80/100` Energy next morning if strenuous at Night), `06:00` rollover sync with `clock.ts`.
  - [ ] `lifeProfile.ts`: structured pronoun presets (`she/her`, `he/him`, `they/them`, `she/they`, `he/they`, custom) + `{sub}/{obj}/{pos}/{ref}/{is_are}` formatter; required numeric `age` field on `LifeProfile` with hard **`age >= 18` floor** enforced for every player and NPC across all SoL worlds (rejects `< 18`, missing, or non-numeric/ambiguous ages); pairing compatibility helper (`everyone_open` vs `custom_orientations` + `platonic_only` + `monogamous`/`polyamorous`).
  - [ ] *Harborlight Town* starter template with 4 diverse adult NPCs (varied genders/pronouns/personalities) and 5 Life Stats (`Charm`, `Wit`, `Craft`, `Fitness`, `Empathy`).
  - [ ] SoL UI shell uses Cozy Planner styling (scoped cream paper / optional Night lamp-lit desk tokens, desk-calendar header, 4-slot stamps, taped polaroid scene card) and hides `HP`/`MP`, `BattleStage`, `Hunt`/`Forage`/`Chest`, `Skill Tree`, weapon/armor slots, and RPG attributes.
  - [ ] `lifeSim` config saves `speechLanguage` (`'english' | 'romaji_en'`), `longVowelStyle` (`'macron' | 'ou' | 'oh'`), `bondPace` (`'story' | 'balanced' | 'slow_burn'`, default `'balanced'`), and `contentMode` (`'standard' | 'explicit'`, default `'standard'`; Stage 7 explicit features land in Stage 7).
  - [ ] Free movement between town locations consumes 0 slots & 0 Energy.
- **Explicitly OUT OF SCOPE for Stage 1:** Bond progression/Confession Gate UI, Gift Matrix, `Advise`, Phone modal/pings, Jobs/Rent execution, Stamp Card, Dates, Minigames, Memory Album, Event Flowchart, SoL LLM prompt/ops changes, *Aoi Hill Sharehouse* template.
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (including new `solStage1.test.ts` checking 4-slot rollover, 14/28-day season wrap, weather determinism, pronoun formatter, `age >= 18` floor validation, pairing compatibility matrix, free travel, and unchanged RPG/narrative tests); `npm.cmd run build`. **STOP after Stage 1.**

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
  - [ ] Single unified Bond track (`0–1000`, Tiers `0–5`: `0 / 100 / 250 / 450 / 700 / 950`) with `READY!` milestone gate (overflow banked up to next threshold − 1), max 1 tier-up/NPC/in-game day, **≥1 hangout/date required before Tier 3** (stub hangout counter tracked for Stage 5A dates), **zero idle decay**, and `bondPace` multiplier (`×1.5 / ×1.0 / ×0.6`). Confession & QPP unlock strictly at `Tier 3+` (respecting `everyone_open` / `custom_orientations` / `platonic_only`). Preset cast starts `Unmet` (or `Already Known` for sharehouse starts) and pins to `Bonds` on first meet.
  - [ ] Platonic path never penalizes ignoring Confession; Mono mode triggers Tension on 2nd romantic confession, Poly mode allows multiple partners cleanly.
  - [ ] Weekday/weekend 4-slot schedules move NPCs across *Harborlight Town*; `Town` map and strip reflect current slot live + show `✨ Synergy` badge for Tier 2+ friends.
  - [ ] 5-tier Gift Matrix (`Loved +80`, `Liked +45`, `Neutral +20`, `Disliked -20`, `Hated -40`, `Birthday ×3`, daily 1-gift cap) with **same-gift fatigue (`100% → 50% → 25%`)** auto-logs discovered tags on the sheet.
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

### Stage 5A — Dates, `ScenePulse` Shared Reducer & Activity Minigames (MVP Trio)
**Goal:** Ship interactive Hangouts/Dates (in-person or Phone-scheduled, optional AI aftermath narration button), the reusable **`ScenePulse` deterministic 4-bar reducer** (with pluggable `SceneProfile` literal directives for small local models like Gemma/Qwen), and the 3 core tactile mobile minigames with `Quick Resolve` fallback.

- **Allowed files (create/edit):**
  - Create: `src/engine/scenePulse.ts` (mode-agnostic deterministic 4-bar reducer: `progress / comfort / intensity / energy`, derived `phase` `0–4`, cue matching, anti-repetition diminishing returns `1.0 → 0.6 → 0.3`, pure `SceneProfile` adapter emitting literal `MUST` / `DO NOT` lines in `blk_volatile_tail` — zero vague mood words for small 7B–27B local models)
  - Create: `src/data/sceneProfiles.ts` (initial profiles: `date`, `repair` / `Apology`, `confession_dtr`, `comfort_friend` — each with distinct literal UI bar labels, phase names, actions, and `MUST`/`DO NOT` directive builders)
  - Create: `src/components/life/ScenePulseStrip.tsx` (compact collapsible 4-bar watercolor strip tucked beneath Cozy Planner header; optional `Hints` toggle + `Quick Resolve` + toggleable off for pure prose)
  - Create: `src/engine/dates.ts` (invite acceptance logic with clear hints, standing-up Tension penalty, conflict check for multi-partner double-booking, Date runner backed by `scenePulse.ts`, `Awkward/Nice/Great/Unforgettable` rewards, Anniversary milestone logging)
  - Create: `src/components/life/DateModal.tsx` (Date runner overlay + optional `"Narrate Scene (AI)"` hook)
  - Create: `src/components/life/minigames/OrderBuilder.tsx` (cafe/cooking jobs & cooking dates)
  - Create: `src/components/life/minigames/ShelfMatch.tsx` (bookstore/study/tutoring memory flip)
  - Create: `src/components/life/minigames/ConversationDeck.tsx` (hangouts/dates/interviews/apologies — *FE Three Houses* Tea Time style, discovers sheet tags!)
  - Edit minimally: `src/engine/gameEngine.ts` (actions: `SOL_SCHEDULE_DATE`, `SOL_START_DATE`, `SOL_SCENE_BEAT`, `SOL_FINISH_DATE`, `SOL_CANCEL_DATE`, `SOL_APPLY_MINIGAME_RESULT`)
  - Edit minimally: `src/components/life/BondsPanel.tsx`, `src/components/life/LifePanel.tsx`, `src/components/composer/ContextActions.tsx` (`Hang Out / Date`), `src/App.tsx` (wire minigame launch into shifts/study/dates with `Quick Resolve` toggle)
  - Create test: `src/__tests__/solStage5a.test.ts`
- **Checklist:**
  - [ ] `scenePulse.ts` decouples math from wording: `date`, `repair`, `confession_dtr`, and `comfort_friend` run on the same reducer with distinct literal UI labels and short `MUST` / `DO NOT` small-LLM directives (explicitly forbidding premature scene endings).
  - [ ] Freeform text + Intent pill mode routes through the exact same deterministic reducer (text never hacks the gauges).
  - [ ] Standing up a scheduled date adds `Tension` + memory note; showing up grants Mood/Bond; double-booking flags a calendar conflict.
  - [ ] `Order Builder`, `Shelf Match`, and `Conversation Deck` all fit 480px portrait, require zero audio, respect `reduceMotion`, and offer `Quick Resolve`.
  - [ ] `Conversation Deck` reveals at least one undiscovered NPC preference/hint on strong performance.
  - [ ] Optional `"Narrate Scene (AI)"` uses existing narrator pattern without forcing an API call for offline play.
- **Explicitly OUT OF SCOPE for Stage 5A:** `Rhythm Ring Tap` minigame, Outfit style matching, Memory Album/CG Gallery, Tier 5 Keepsakes/Titles, SoL LLM ops, Stage 7 explicit `SceneProfile`.
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (`solStage5a.test.ts` covering `ScenePulse` cue matching, diminishing returns, small-LLM literal directive output, invite logic, stood-up penalty, Vibe tier rewards, minigame scoring + `Quick Resolve` fairness); `npm.cmd run build`. **STOP after Stage 5A.**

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

### Stage 6 — SoL Prompt Contract, Bounded LLM Ops, Transactional Turns, AI Phone Reply & *Aoi Hill Sharehouse*
**Goal:** Elevate LLM RP harmony cleanly *after* the life sim is rock-solid, add transactional turn rollback + `Regenerate / Swipe / Edit / Continue` (benefiting both RPG and SoL), ship the second starter template, and add SoL support to AI World Builder.

- **Allowed files (create/edit):**
  - Edit: `src/engine/promptBuilder.ts` (dedicated SoL `blk_static_rules` BP1 contract including `speechLanguage` rules for `romaji_en`: 1 sentence per speech line in modified Hepburn romaji padded by English narration, no gloss / no JP script; static `LifeProfile` XML in `blk_cast_xml` BP2; compact volatile `<life_state>` with per-NPC bond tier/status/romaji register/boundary/tension line + `player_partners=[...]` & `model=monogamous|polyamorous` + pending Phone/date summary in `blk_volatile_tail` — zero RPG combat text)
  - Edit: `src/types/llm.ts`, `src/engine/llmValidator.ts`, `src/engine/llmOpNormalizer.ts`, `src/components/FeedMessage.tsx` (add strictly optional `romaji?: string` on `LlmSegment` with English in `text`; 1-sentence split/warn validator & Hepburn long-vowel/punctuation normalizer with English-only fallback; Stacked sticky-note renderer in SoL feed; bounded SoL ops strictly gated to `slice_of_life`: `adjust_bond` clamped `[-5, +3]` / `+8` max per NPC per day, `adjust_life_stat`, `adjust_energy_mood`, `gift_item`, `log_relationship_milestone`, `propose_date`, `send_phone_ping`, `update_life_profile_discovery`)
  - Edit: `src/store/useGameStore.ts`, `src/engine/gameEngine.ts`, `src/components/FeedMessage.tsx`, `src/components/composer/RpComposer.tsx` (transactional turn wrapper `snapshot → apply → rollback`, plus `Regenerate / Swipe` alternatives, `Edit` message, and `Continue` controls available in both RPG and SoL)
  - Edit: `src/components/life/PhoneModal.tsx`, `src/store/useGameStore.ts` (optional isolated free-text AI reply inside Phone thread — never polluting `StoryFeed` prefix!)
  - Edit: `src/data/solTemplates.ts` (add Template #2: **Aoi Hill Sharehouse** — campus/roommates, 4 diverse adult characters, schedules, jobs, errands, events, phone pings)
  - Edit: `src/engine/worldBuilder.ts` (SoL mode JSON schema for generating neighborhoods, jobs, schedules, and inclusive casts with `age >= 18`)
  - Edit: `src/engine/livingWorld.ts`, `src/store/useGameStore.ts`, `src/engine/llmValidator.ts`, `src/components/life/BondsPanel.tsx` (Hybrid dynamic cast: `+ Add to Bonds` ambient promotion keeping exact `id` + removing from `ambientNpcs` + `age >= 18` gate + deterministic schedule/birthday/gift-tag fill + generic Phone pings & Tier 2–5 milestone cards; `+ New Contact` creator; reversible `Archive / Hide from Bonds`; wire `npc_sheet_gen` to editable Prompt Block and pass live `npcSheetSchema` instead of `schema: []` in runtime `recruit_companion`)
  - Create test: `src/__tests__/solStage6.test.ts`
- **Checklist:**
  - [ ] Static cache prefixes (`blk_static_rules`, `blk_cast_xml`) remain byte-identical across SoL turns; volatile life state stays exclusively in `blk_volatile_tail`.
  - [ ] In `romaji_en` worlds, `LlmSegment.romaji` renders in Stacked layout above italic English `text`; multi-sentence speech splits cleanly when counts match or emits a non-destructive warning; missing `romaji` falls back cleanly to English; no gloss/JP script emitted.
  - [ ] Transactional turn wrapper commits only on success and rolls back cleanly with zero state diff; `Regenerate / Swipe`, `Edit`, and `Continue` work in both RPG and SoL without corrupting cache prefixes.
  - [ ] Every new SoL op is clamped deterministically, blocked in `'rpg'` mode, and preserves existing `narrativeIntegration.test.ts` behavior.
  - [ ] Free-text Phone AI reply runs in isolation without breaking main-RP prompt cache.
  - [ ] Hybrid cast promotion (`+ Add to Bonds`) preserves exact `id`/`portraitOverrides`/`memoryNotes`, prevents duplicates in `ambientNpcs`, enforces `age >= 18`, caps converted bond below Tier 3, fills schedule/birthday/existing-tag gifts deterministically, supports generic Tier 2–5 milestones & `Archive`, and fixes `npc_sheet_gen` Prompt Block + `schema: []` gaps.
  - [ ] *Aoi Hill Sharehouse* passes all template integrity checks (unique IDs, valid schedules, valid gift tags, inclusive pronoun formatting, adult ages).
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test` (full suite green including prompt-cache prefix hash checks, transactional rollback tests, RPG isolation, and `narrativeIntegration.test.ts`); `npm.cmd run build`. **STOP after Stage 6 (ready for `v0.4.0` Cozy Life Sim APK review before Stage 7).**

---

### Stage 7 — Opt-In Explicit Mode Layer (Runtime-Only, Deterministic Gate & Command Deck)
**Goal:** Add the opt-in explicit sex / ERP layer strictly gated to `slice_of_life` worlds where `contentMode === 'explicit'` and hard floor `age >= 18` holds for every player and NPC (enforced across all SoL worlds since Stage 1). Explicit prose is generated strictly at runtime by the user's LLM and is **never** committed to the repo, templates, tests, or docs. Zero effect on `'rpg'` or `'standard'` SoL worlds. No runtime classifier / `outputAudit.ts` — keeps turns fast with zero extra LLM calls and zero false-positive rollbacks; Stage 6's `Undo / Retry / Edit / Swipe` handles bad outputs.

- **Allowed files (create/edit):**
  - Create: `src/engine/intimacyGate.ts` (pure derived `canBeIntimate(npc, state)` computed from **pre-turn snapshot** — never stored, never op-writable; blocks `sys_*` reserved flag namespace; checks `contentMode === 'explicit'`, `age >= 18`, pairing compat, `bondTier >= 3`, `status !== 'tense'`, `status !== 'platonic'`, and `monogamyClear`)
  - Create: `src/engine/explicitCommands.ts` (deterministic reactive command deck builder, phase/state/target/preference filter, split-arousal & stamina math, `Round 2` reset, `lastActs[]` diminishing returns `1.0 → 0.6 → 0.3`, and kink/turn-on discovery triggers)
  - Create: `src/components/life/ExplicitCommandTray.tsx` (compact 2–3 row inline command tray above the composer: **1-tap immediate send**, `Gentle / Steady / Rough` tempo toggle, optional `+ Add note` toggle, `Position` preset strip, multi-partner `All | <Name>` target pill, `★` liked / dimmed disliked markers)
  - Edit minimally: `src/data/sceneProfiles.ts` (add dedicated literal `SceneProfile` for Stage 7 wired into `scenePulse.ts` — unambiguous terminology for small local models like Gemma/Qwen, never reusing softened date euphemisms)
  - Edit minimally: `src/types/lifeSim.ts` (split arousal & scene state in `activeScene`: `{ partnerIds[], venue, phase, beatCount, pacing, tempo, position, clothing: Record<string, 'dressed' | 'undone' | 'undressed'>, playerArousal, partnerArousal: Record<string, number>, orgasmCount: { player: number; partners: Record<string, number> }, lastActs[], scene_state, lastTags[] }` + optional stored preference & sex-personality fields on `LifeProfile` (injected only in `blk_volatile_tail` while `activeScene` is open, never in BP2): `preferredTempo?: 'gentle' | 'steady' | 'rough' | 'any'`, `turnOns?: string[]`, `kinkTags?: string[]`, `dislikes?: string[]`, `sensitiveSpots?: string[]`, `anatomy?: string`, `sexRole?: 'switch' | 'dominant' | 'submissive' | 'service' | 'bratty' | 'shy' | 'playful' | 'intense'`, `bedsideVoice?: string`, `sexHabits?: string[]`, `finishPref?: 'any' | 'inside' | 'pull_out' | 'oral' | 'chest'`, and discovered preference / Contrast Reveal logs on `RelationshipState`)
  - Edit minimally: `src/engine/promptBuilder.ts`, `src/engine/llmValidator.ts`, `src/engine/worldBuilder.ts` (BP1 static agency/anti-meta rules for explicit mode; short volatile `SEX VOICE LOCK` / `<sex_persona>` block in `blk_volatile_tail` emitted **only while `activeScene` is open** — never in BP2, zero daytime tokens, maximum recency attention; volatile `<intimacy_lock>` tag + literal `MUST` / `DO NOT` command/state lines + XML-escaped isolated player block; deterministic op-gate dropping `begin_scene` / `escalate_intimacy` when locked and rejecting `sys_*` flags; `heat` `0–3` validation with non-blocking warning if a locked turn emits `heat >= 2`; optional `preferredTempo` / `turnOns` / `kinkTags` / `dislikes` / `sensitiveSpots` / `anatomy` / `sexRole` / `bedsideVoice` / `sexHabits` / `finishPref` pickers + custom tag input in World Builder & `+ Add to Bonds` AI fill when `contentMode === 'explicit'`, plus `age >= 18` hard floor across all SoL character generation)
  - Edit minimally: `src/components/life/BondsPanel.tsx` (new **Preferences / Kinks** discovery notebook & **Sex Personality** card on expanded character sheet mirroring Gift Notebook — strictly hidden unless `contentMode === 'explicit'` and `bondTier >= 3`; `sexRole` / `bedsideVoice` / `sexHabits` / `finishPref` stay hidden until first explicit scene ("Contrast Reveal") and stay editable afterward)
  - Edit minimally: `src/components/composer/RpComposer.tsx`, `src/components/life/ScenePulseStrip.tsx` (split `Your Arousal` + per-partner `Arousal` bars alongside `Sync` / `Heat` / `Stamina`, optional beat length `Short / Standard / Long`, pacing `Slow burn / Natural / Direct`, +1 rung/turn pacing guard, optional player-initiated skip, optional darker candle/ember ambience strip — no extra nav tab or separate app)
  - Create test: `src/__tests__/solStage7.test.ts` (uses abstract/non-explicit placeholder fixtures only)

#### Locked Stage 7 Mechanics — Command-Driven `ScenePulse` & Kink Discovery
- **Core loop (text-first, no arcade/timing minigame):** Inline **reactive command deck** above the composer backed by `ScenePulse` (same role as the RPG Battle Stage action chips, never a popup rhythm/ring game). Tapping an act **sends immediately (1-tap)** with a toggleable `Gentle / Steady / Rough` tempo pill and an optional `+ Add note` toggle; freeform RP + Intent pill routes through the exact same deterministic reducer.
- **Split arousal & shared bars (`activeScene`):**
  - **Split:** `playerArousal` (`0–100`), `partnerArousal[entityId]` (`0–100`), and `orgasmCount` (`player` + per partner) — unlocks edging, making a partner cum first, mutual orgasm, and proper multi-partner tracking.
  - **Shared:** `Sync` (comfort/chemistry), `Heat` (intensity mapping to `heat` `0–3`), `Stamina` (energy starting from current daily `Energy`).
  - **Near-orgasm (`>= 85`) & `100`:** Reaching `85+` surfaces `Edge / Hold Back` and `Push Over`. Hitting `100` never triggers an automatic fade-to-black — the player chooses whether to edge, finish, go for **`Round 2`**, or move to `Aftercare / Wrap Up`.
- **Anti-hallucination scene state (injected as literal `MUST` / `DO NOT` directives in `blk_volatile_tail`):**
  - `phase`: `0 Build-up → 1 Foreplay → 2 Main Act → 3 Peak / Edge → 4 Orgasm & Aftercare` (`Main Act` covers oral, hands, toys, penetration, and kink equally).
  - `clothing`: per-participant (`dressed` | `undone` | `undressed`).
  - `position`: 7 built-in presets (`standing`, `sitting`, `missionary`, `on_top`, `from_behind`, `oral`, `side`) + `custom` for freeform shifts.
  - `lastActs[]`: anti-repetition decay (`1.0 → 0.6 → 0.3`).
- **Reactive command filtering (2–3 thumb rows, no 40-button wall):**
  - Pools: `Kiss / Touch`, `Undress`, `Foreplay`, `Position`, `Main Act`, `Tease / Edge`, `Dirty Talk`, `Slow Down / Speed Up`, `Finish / Cum`, `Round 2`, `Aftercare`.
  - Phase-gated (`Undress` hides once `undressed`; `Finish / Cum` surfaces at `85+`; `Round 2` & `Aftercare` surface after an orgasm), state-reactive (low `Stamina` surfaces `Slow Down / Catch Breath`), target-reactive (`All | <Name>` pill when `partnerIds.length > 1`), and preference-reactive (`★` marker on discovered likes, dimmed disliked acts).
- **`preferredTempo` & `Round 2` stamina carry-over:**
  - `preferredTempo` (`gentle | steady | rough | any`): matching tempo boosts `Sync` and partner `Arousal`; clashing tempo slows/dips `Sync`.
  - `Round 2` resets `Arousal` down while imposing a heavier `Stamina` drain (more drain for `Rough` / `Main Act` / extra rounds, minimal for `Kiss` / `Talk` / `Aftercare`). Reaching `0` Stamina ends with heavy fatigue rather than a crash or game-over. Remaining `Stamina` writes back to daily `Energy` so marathon `Night` sessions cause realistic next-morning fatigue.
- **Kink / turn-on discovery (mirrors Gift Notebook):**
  - Optional stored fields & World Builder pickers (pill lists + custom tag input, strictly hidden unless `contentMode === 'explicit'`): `turnOns[]`, `kinkTags[]`, `dislikes[]`, `preferredTempo`. Empty tags default to neutral.
  - Discovered either by **trying a matching act during a scene** (deterministic unlock + discovery toast) or via **pillow talk / `Aftercare` / Tier 3+ hint**. Displayed in the `Bonds` sheet **Preferences / Kinks** section only when `contentMode === 'explicit'` and `bondTier >= 3`.
- **Sex personality (short volatile block in `blk_volatile_tail` only while `activeScene` is open — never in BP2):**
  - `sexRole`: `switch` (default) | `dominant` | `submissive` | `service` | `bratty` | `shy` | `playful` | `intense` — automatically surfaces reactive Command Deck chips (`dominant` → `Let Them Lead`, `submissive` → `Take Charge`, `bratty` → `Hold Down / Tease Back`).
  - `bedsideVoice`: 1 short neutral fact-sheet line describing how speech/energy shifts during sex (prevents flattening every character into the same generic voice).
  - `sexHabits`: optional preset pills (`eye_contact`, `quiet`, `vocal`, `clingy`, `handsy`, `biting`, `blushes_hard`, `dirty_talk`, `checks_in`, `praise_heavy`, `marks_skin`, `aftercare_cuddler`, `sleeps_right_after`) + custom tags.
  - `finishPref`: optional 1-pill preference (`any` | `inside` | `pull_out` | `oral` | `chest`).
  - `anatomy`: optional 1 short fact-sheet line (genitals, piercings, grooming, under-clothes body traits — stops guessing/contradicting across scenes, especially for trans/intersex/custom characters).
  - `sensitiveSpots`: optional pill list (e.g., `neck`, `ears`, `inner_thigh`, `lower_back`, `collarbone`, `hips`, `nipples`, `nape`) — plugs into discovery + small `Arousal` bonus on matching acts.
  - **Prompt placement:** Emitted strictly as a compact `SEX VOICE LOCK` block in `blk_volatile_tail` while `activeScene` is active (alongside `preferredTempo` / relevant `turnOns` / `kinkTags` / `dislikes` / `sensitiveSpots` / `anatomy`) — zero BP2 churn, zero daytime tokens, maximum recency attention for small 7B–27B local models.
  - **Contrast Reveal:** Hidden on the `Bonds` sheet until the player's first explicit scene with that character, then visible and editable afterward. World Builder and `+ Add to Bonds` (AI) generate them in plain fact-sheet style (zero explicit transcripts stored in the repo).
- **`heat` `0–3` envelope ladder (UI pacing & soft locked-turn warning; no classifier call):**
  - `0` Non-sexual / aftercare / cuddling / talking
  - `1` Tension / kissing / teasing / undressing
  - `2` Heavy foreplay / hands / oral / grinding / edging
  - `3` Explicit main act / penetration / orgasm

- **Checklist:**
  - [ ] `contentMode === 'standard'` and `'rpg'` worlds completely skip Stage 7 rules, tags, command tray, and kink UI.
  - [ ] Derived `canBeIntimate` enforces `age >= 18`, `bondTier >= 3`, pairing compat, `status !== 'tense'`, `status !== 'platonic'`, and `monogamyClear` from the pre-turn snapshot (same-turn threshold crossing cannot escalate).
  - [ ] `set_flag('sys_...')` rejected; `begin_scene` / `escalate_intimacy` ops dropped deterministically when locked; locked turn emitting `heat >= 2` attaches a non-blocking warning (no extra LLM call, no retry loop); player text XML-escaped in its own isolated block.
  - [ ] Reactive command tray sends 1-tap beats with `Gentle / Steady / Rough` tempo + optional `+ Add note`, tracks split `playerArousal` / `partnerArousal[]` / `orgasmCount`, clothing, 7 `position` presets + `custom`, `lastActs[]` decay, `Round 2` stamina drain → daily `Energy`, and kink/turn-on discovery in `Bonds` (no auto fade-to-black at `100`).
  - [ ] World Builder shows optional `preferredTempo`, `turnOns`, `kinkTags`, `dislikes`, `sensitiveSpots`, `anatomy`, `sexRole`, `bedsideVoice`, `sexHabits`, and `finishPref` pickers (with custom tag input) strictly when `contentMode === 'explicit'`; `Bonds` applies Contrast Reveal (hidden until first explicit scene) and reactive `sexRole` command chips.
  - [ ] `activeScene.partnerIds[]` supports `Polyamorous` / multi-partner scenes cleanly with target pill (`All | <Name>`), per-partner arousal/clothing/orgasm tracking, and no partner amnesia or accidental infidelity triggers.
  - [ ] Tests cover forged XML/OOC injection, `sys_*` rejection, `adjust_bond` clamping, `age >= 18` hard floor, locked op drop + non-blocking `heat` warning, `status === 'tense'` / `'platonic'` / `monogamy` blocks, clean Tier 3+ pass-through, command filtering, split-arousal edging/`Round 2` stamina math, and kink discovery visibility gating.
- **Verification Gate:** `npm.cmd run typecheck`; `npm.cmd test`; `npm.cmd run build`. **STOP after Stage 7 (ready for Android APK build & release review).**

---

## Multi-Partner / Harem Run Behavior (`Polyamorous` Mode)
- Enabled cleanly by setting **Relationship Model = `Polyamorous`** at World Creation (with `Everyone Open` or matching custom orientations). No jealousy or `Tension` penalty from dating multiple partners (optional light rivalry/teasing stays flavor-only).
- **Time is the real constraint:** 4 slots/day + weekly rent shifts means juggling 3–4 Tier 3+ partners naturally drives Phone & Calendar planning (double-booking triggers a conflict badge with `Reschedule` / `Invite Both` options; standing someone up still triggers `Tension`).
- **Group scenes & stacked Synergy:** Co-located partners on the 4-slot schedule stack `✨ Synergy` bonuses and feed straight into `activeScene.partnerIds[]` for group hangouts/dates.
- **Cache-safe awareness:** `<life_state>` injects one compact line per **present** partner plus `player_partners=[...] | model=polyamorous` so partners recognize each other without cheating false alarms or BP1/BP2 cache churn.
- **Non-exclusive endings & Phone cap:** Every partner's Tier 5 Keepsake, Title, Anniversary, and Memory Album CG can be earned in the same save (plus an optional multi-partner Epilogue slot); Phone's `≤2` NPC pings/day cap still rotates fairly to prevent spam.
- **Recommended pace:** `Balanced (×1.0)` spreads 4 partners across ~Weeks 2–4; pick `Story (×1.5)` for a brisker multi-partner run.

---

## Design Decisions History (Archived Notes)
- Earlier ERP planning inputs were promoted into **Stage 7** above, with `outputAudit.ts` / second classifier LLM intentionally dropped in favor of the hard `age >= 18` floor across all SoL players/NPCs, deterministic pre-turn `canBeIntimate`, deterministic op-gate, `heat` `0–3` UI/pacing tag, and Stage 6 `Undo / Retry / Edit / Swipe`. Remaining deferred detail: whether `adjust_bond` should offer an optional strict `"deterministic-only positive bond"` toggle on top of the locked `[-5, +3]` / `+8` daily cap.
- Local save editing remains out of scope (self-hosted single-player app).
- Stage 7 uses the **command-driven `ScenePulse` deck** (1-tap immediate send, split `playerArousal` / `partnerArousal[]`, `position` presets, `preferredTempo`, `kinkTags` / `turnOns` / `dislikes` discovery, `Round 2` stamina carry-over, `heat` `0–3` ladder) — no separate arcade/timing/rhythm minigame popup. Fade-to-black is never a forced default (player-initiated skip only).
