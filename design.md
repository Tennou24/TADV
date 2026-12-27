# Project Design Blueprint — Maverick (Android Genre-Agnostic AI RP & World-Sim Frontend)

## 1. Vision & Core Principles
- **What it is:** **Maverick** — an Android-first, mobile-native, genre-agnostic AI roleplay & world-simulation frontend (the anti-SillyTavern: thumb-first, atmospheric, zero Termux clutter).
- **AI-Powered Hybrid Core:** A deterministic **simulation & rules engine** paired with an **AI Narrator & World Builder** layer.
  - **Code owns truth & math:** world graph, stats, dice, combat, inventory, quests, world clock, codex lookup, validation, and cache-first prompt assembly.
  - **AI owns prose, improvisation & creative assist:** narration, character RP, intent translation, lore-dump organization, world autocomplete, dynamic fog-of-war expansion, story-arc Director Beats, and companion sheet generation.
- **Empty-Sandbox, World-First Design:** No baked-in demo world forced on users. Opening Maverick always greets you with the **Your Worlds** Landing Page so you can continue any World, configure your AI/Image endpoints, import a `.zip` bundle, or launch the **3-Stage World Creation Studio**.
- **Multi-Mode Architecture (RPG First, Expandable):** Every World selects a Game Mode at creation (`Tabletop RPG (DnD)` live in V1; `Slice-of-Life` with bonds/emotion trackers and `1-on-1 Chat` reserved as modular expansion modes via `gameMode` & `enabledModules`).
- **Builder Constraint:** The project owner is **not a programmer**. Keep architecture modular, data models simple and human-readable, avoid unnecessary abstractions/dependencies, and never silently break or wipe user data (keep IndexedDB database name & Android package ID stable across upgrades).

## 2. Recommended Tech Stack
- **UI / App:** React + TypeScript + Vite + Tailwind CSS (mobile-first layout, previewable in browser before Android build).
- **Android Packaging:** Capacitor (Android APK target).
  - Use **Capacitor native HTTP** on Android so OpenRouter, Custom OpenAI-compatible endpoints, and NovelAI image generation bypass browser CORS.
  - Use Capacitor haptics for dice rolls / combat hits and Android filesystem/document picker for backups & gallery portrait/background imports.
- **Storage:** Local structured storage (IndexedDB via Dexie). Store compressed WebP image blobs (`portrait` and `background`) in a **separate global asset store**, never inline inside World JSON.
- **Validation & Safety:** `zod` + JSON repair utility (`jsonrepair`) + `fflate` for `.zip` exports and NovelAI image-zip extraction.
- **Non-Goals (DO NOT BUILD):** No RAG/vector databases, no full conversation branching trees, no real-time multiplayer, no VTT hex/tile grids, no streaming partial-JSON parsing in V1.

## 3. Landing Page & 3-Stage World Creation Studio
Opening Maverick **always lands on the Home / Landing Page**:
- **Landing Page ("Your Worlds"):**
  - Header with Maverick brand mark, live **AI Narrator status pill**, and **Settings** shortcut (configure API profiles, models, prompts, NovelAI, and sheet schema before entering any World).
  - Primary actions: **Create New World** and **Import World (`.zip`)**.
  - **Your Worlds** library showing saved Worlds (mode badge, genre/setting, protagonist, day/turn, last played) with Continue, Duplicate, and Delete. Tapping the World header inside play lets you return to the Landing Page anytime.
- **Stage 1 — Choose Game Mode:**
  - **Tabletop RPG (DnD):** Active — full deterministic stats, dice rolls, party combat, inventory, quests, world map, and Living Codex.
  - **Slice-of-Life *(Coming Soon)*:** Social/relationship mechanics (bonds, moods, emotion trackers) replacing combat math.
  - **1-on-1 Chat *(Coming Soon)*:** Intimate character RP with memory, voice lock, and zero RPG HUD clutter.
- **Stage 2 — World Builder (Manual + AI-Assisted):**
  - Persistent **AI World Assistant** (`Organize Lore Dump` parses messy user notes into structured sections; `Autocomplete / Spark` generates missing sections from a short idea while preserving user edits) plus auto-saved local drafts so jumping to Settings never loses work.
  - 5 clean, optional-depth tabs:
    1. **Overview:** World name, genre/tone, World Bible (`{{world_bible}}`), starting scene (location name, region, description, safe zone, optional scene background), and optional opening narration.
    2. **Lore & Codex:** Structured world lore, factions, history, locations, and rumors (saved directly into the World's Living Codex; pinned facts go into `[STATIC — BP1]`).
    3. **Races & Classes:** Custom playable Races/Origins (name, blurb, optional attribute bonuses) and Classes/Archetypes (name, role, blurb, stat focus) that dynamically populate Stage 3.
    4. **People (Cast):** Optional starting scene NPCs or starting companions (with anti-bleed `voice`, `never`, `samples`). Empty by default for a solo sandbox.
    5. **Mechanics:** Genre presets (*Classic Fantasy*, *Sci-Fi / Cyber*, *Modern / Supernatural*, *Custom*) with safe editable attribute labels, resource pool labels (HP/MP equivalents), currency name & starting amount, and optional exits/rumor hooks from the starting scene.
- **Stage 3 — Protagonist Creation:**
  - Identity fields: **Name**, **Age**, **Appearance**, **Background / Backstory**, **Personality / Voice**, and **Portrait** (Gallery upload, optional NovelAI generation, or styled monogram + accent color).
  - World-driven build: Pick **Race/Origin** and **Class/Archetype** from Stage 2 (or custom freeform), allocate starting attributes with live derived-stat preview (`HP`, `MP`, `ATK`, `DEF`), and launch directly into the newly created sandbox World.

## 4. UI / UX — Cinematic Story Feed & JRPG Battle Stage
Exploration, dialogue, loot, and quest pings live in one scrollable timeline — **and when combat begins, a dedicated JRPG-style Battle Stage window opens** (with a quick toggle to switch back to `Classic Feed` anytime).
- **Top Pinned HUD:** Slim bar (`World Title → Home | Save | Undo | Settings`, location, `HP | MP | Currency | In-World Clock | Context Fill %`). Tapping Context % opens the Usage & Cache Dashboard.
- **Active Scene Avatar Strip:** Horizontal portrait row of Party + NPCs currently in the active node. Tap an avatar to inspect sheet, affinity, or target them.
- **Illustrated Scene Card:** Displays the current location, optional custom/NovelAI **Scene Background** with atmospheric scrim, safety state, and active story objective.
- **JRPG Battle Stage Window (Opens During Combat):**
  - Parallel side-by-side arena: **Party portraits on the left, Enemy portraits facing them on the right**, aligned on a consistent portrait frame (`object-cover object-top`), over the current scene's ambient/background backdrop.
  - Range bands (`Far · Close · Melee`), turn-order mini-portrait ribbon, active-turn spotlight lighting, target reticle, aggro/taunt rings, and synchronized hit/crit/heal/status animations + floating numbers.
  - Compact mini-log caption + interactive `Tap-to-Roll` card + action chips live cleanly inside the stage bottom.
- **Inline Name Tag + Mini Portrait Badges (Primary Speech Style):**
  - AI returns typed segments (`narration` vs `speech`).
  - Speech renders with an inline mini-portrait pill: `[portrait | Name · Role]` + optional emotion tag + role color accent + text.
  - Narration renders cleanly as subtle prose/action text; system math renders as compact inline pills (`🎲 17 vs DC 14 ✓`, `[+18 HP → 42/60]`, `[Quest Updated]`).
  - Styled monogram/color fallback circle whenever no portrait image is assigned.
- **Streamlined AI Composer & Bottom Controls:**
  - Multiline RP composer with targeting pill (`All | Party | @NPC`), clear **Narrator status / Connect AI prompt** (no Terse mode switch), and collapsible contextual action chips (`Attack`, `Skill`, `Potion`, `Move`, `Loot` — automatically hidden when not relevant to the current sandbox scene).
- **Bottom Sheets / Drawers:** `Character`, `Party`, `Inventory/Gear`, `Journal (Quests & Arcs)`, `World (Map/Clock & Codex)`, `Settings (General / Narrator / Image Gen / Prompts / Schema / Usage / Data)`.

## 5. Deterministic Game Engine
- **Per-World Ruleset & World State:** Configurable attribute labels, derived stat formulas (safe expression evaluator, no `eval`), bounded resource pools (`current/max`), customizable currency label, equipment slots, rarity tiers, and status effects with durations & modifiers.
- **Dice Engine:** Supports `NdM+K`, `kh`/`kl` (advantage/disadvantage), crit ranges. Interactive **Tap-to-Roll Card** pauses resolution when a check is requested (pre-roll modifier toggles, Android haptic roll, optional Auto-Roll toggle) and injects the immutable result back into the AI Narrator.
- **Party Combat:** Multi-entity turn order, abstract range bands (`Melee`, `Close`, `Far`), **Threat/Aggro** table, deterministic **AI Combat Gambits** per companion, hard fail states (`0 HP → Downed / Death Saves`).
- **Inventory, Loot & Economy:** Typed items (stat modifiers, consumables, rarity, stacks), equipment slots (auto-recalculate derived stats), weighted loot/encounter tables, shops with stock, crafting recipes.
- **World Clock & Tick System:** Advances in combat rounds or minutes/hours/days; deterministically ticks cooldowns, buffs, DOTs, and board resets.

## 6. Two Quest Types
1. **Repeatable Contracts / Bounties:** Deterministic templates + zone mob/item tables refreshed on the in-world clock. Event hooks (`onMobKilled`, `onItemLooted`, `onNodeEntered`, `onDialogueFlag`) auto-increment progress.
2. **Dynamic Multi-Part Story Quests ("Arcs"):** Just-in-time chapters.
   - Store a compact **Arc Sheet** pinned in context: `title`, `premise`, `involved_ids`, `completed_stage_summaries[]`, `consequence_flags{}`, and `current_stage`.
   - Finishing `current_stage` triggers a **Director Beat** call using the Arc Sheet + how the stage was resolved to generate the next stage JSON dynamically, validated and persisted.

## 7. Tiered NPCs, Editable Sheet Schema, Portraits & Optional NovelAI Generation
- **NPC Tiers:**
  - `Tier 0 (Ambient)`: Name + 1-line blurb.
  - `Tier 1 (Named)`: Persistent ID, location, persona, affinity, shop/quest hooks, optional portrait.
  - `Tier 2 (Recruited Companion)`: Full character sheet, level/XP, role, equipment, skills/cooldowns, AI Combat Gambits, bond meter, location-scoped memories.
- **Single-Source-of-Truth Editable NPC Sheet Schema:** Users can edit/add/remove sheet fields (`key`, `label`, `type`, `default`, `required`, `ui_placement`, `cache_tier: "static" | "volatile"`, `gen_instruction`). Editing schema mid-World never wipes existing NPCs.
- **Default Anti-Bleed Fields (Built-in, Editable):** `voice`, `never` (anti-patterns), and `samples` (2–3 crisp example quotes).
- **Portraits & Scene Backgrounds (Global Asset Vault):**
  - Pick from Android gallery → crop/resize/compress to WebP (`512x512` portraits, `832x512` scene backgrounds) → store in Global Asset Vault referenced by asset ID only.
  - **Optional NovelAI Image Generation:** Configure a NovelAI Persistent API Token, editable model ID (defaulting to **NAI Diffusion V5 Full** `nai-diffusion-5-full` with **High / Medium Effort** selection routing Medium to `nai-diffusion-5-full-medium` and locking its distilled 14-step Euler Ancestral constraints, plus **V5 Curated** `nai-diffusion-5-curated`, V4.5, V4, and V3), default style/quality tags, negative prompt, steps, guidance, CFG rescale, sampler, and noise schedule in Settings. Uses V5 (`params_version: 4`) / V4 (`params_version: 3`) structured `v4_prompt` payloads. Generate character portraits (auto-drafting prompts from character appearance/race/class/world genre) and scene backgrounds (auto-drafting prompts from location description/world genre) via Capacitor native HTTP on Android (or optional proxy URL in browser), unzipping and storing compressed WebP directly in the Global Asset Vault. NovelAI tokens are stripped on `.zip` export by default.

## 8. 4-Bucket Memory & World Codex (No RAG)
Keep distinct concerns strictly separated:
1. **Engine DB:** Hard game state (nodes, stats, HP, items, quests, protagonist & companion sheets).
2. **World Codex (Living Lorebook):** Durable improvised facts (`id`, `title`, `category`, `summary`, `keywords[]`, `linked_entity_ids[]`, `visibility: "player" | "hidden_gm"`, `pinned`, `source_turn`).
   - Populated via: (a) World Creation Studio Lore tab, (b) inline optional `record_fact` op, (c) **Compaction Sweep checklist** (user reviews/unchecks proposed facts before saving), and (d) manual **"Save to Codex"** button on any message bubble.
   - `pinned` entries go into `[STATIC — BP1]`. Non-pinned entries match deterministically via `keywords[]` or `linked_entity_ids[]` and inject into `[VOLATILE — Tail]` inside `<relevant_codex>`.
   - **Live Location Discovery & Lore-Aware Expansion:** Narrator can emit `discover_location` (`mode: "rumor"` adds a tappable Uncharted Path; `mode: "enter"` creates a persistent `WorldNode` immediately with return link). Fog-of-War expansion pulls `World Bible` + matching Codex House/Location entries, `location` Codex cards offer one-tap **Chart Path / Explore / Travel**, and visited nodes in **Known world** support fast travel.
3. **NPC Memory Notes:** Location-scoped bullet list per NPC (+ user-editable Pinned Facts).
4. **Chapter Summaries:** Compacted timeline bullets created via Manual Compaction.

## 9. Anti-Bleed Character Context Injection
1. **Strict XML Envelopes:** Wrap each active character in an unambiguous isolated tag, deterministically sorted by `entity_id`:
   `<character id="..." name="..." role="...">` with `<voice>`, `<never>`, `<samples>`, protagonist metadata (`age`, `race`, `class`, `appearance`, `background`), and custom static fields.
2. **Identity vs. State Split:** Static identity stays in `[SEMI-STATIC — BP2]`; live `mood`, `HP`, `affinity`, and `memory_notes` go into matching `<state id="...">` tags inside `[VOLATILE — Tail]`.
3. **Strict Scene Filtering:** Only inject full sheets for Active Party + NPCs physically present in the current node.
4. **Tail Voice Lock:** Compact 1-line refresher right before generation (`VOICE LOCK — ...`).
5. **Optional Power-User Toggle:** `Strict Voice Isolation` mode.

## 10. Turn Loop, Safety & Saves
- **Unified Single-Call Default (Non-Streaming V1):**
  - Mechanical button actions (combat attack, skill, potion, travel) execute deterministically in code.
  - Freeform RP sends one AI call returning strict JSON: `{ segments[], engine_ops[], codex_ops[], roll_request?, turn_cost: "free" | "action" }`.
  - If no AI profile is configured, clearly surface an inline notice with a direct button to **Settings → Narrator** (never silently swallow input).
  - `turn_cost: "free"` does not advance combat initiative; `"action"` advances turn (or pauses on `roll_request` without generating outcome prose first, then narrates once the roll resolves).
- **Optional Toggle:** `Dedicated Fast Parser First` (`Parser → Engine/Roll → Narrator`).
- **No Full Rewind Tree:** Keep **only 1-turn `previousState` backup** for `Retry / Undo Last` on AI hiccups + Manual Save Copy + Manual God Mode editing.
- **Never-Crash Validation:** Repair minor JSON typos → validate op-by-op → apply valid ops, soft-reject bad ones with amber warning pills (`⚠ Skipped: ...`). On total parse failure, show raw output card with `Retry | Edit Raw | Undo Turn`.
- **Global Asset Vault & Backups:** Portraits, backgrounds, API profiles, NovelAI settings, and prompt presets live globally outside World saves. Export/Import single `.zip` bundle (`campaign.json + ruleset.json + assets/*.webp + optional api_profiles.json` with **`Strip API Keys` ON by default**).

## 11. Editable Internals & Cache-First Architecture
### API Profiles, Live Model List & Task Router
- Support **OpenRouter** and **Custom OpenAI-Compatible** endpoints (Base URL, Key, Model, Samplers, Custom Headers JSON, Extra Body JSON, Structured Output Mode: `json_schema | json_object | prompt_only_repair`).
- **Live Model List Picker (`GET {baseUrl}/models`):** Fetch available models directly from the configured endpoint with search/filter and context-length display, while retaining manual model ID entry as a fallback.
- **Strict Test Connection:** Validates that the endpoint returns a parseable JSON RP envelope (not merely an HTTP 2xx).
- Route each task independently (`Main RP/Narrator`, `Intent Parser`, `Director Beat`, `NPC Sheet Gen`, `World Expansion`, `World Builder`, `Compaction/Summary`) with a `"Use Main Profile for All"` toggle.

### Prompt Block Editor & Cache-First Prefix Stack (Cold → Hot)
1. `[STATIC — BP1]` System rules, output JSON contract, ruleset summary, World Bible, Pinned Codex facts.
2. `[SEMI-STATIC — BP2]` Active Cast static `<character>` XML envelopes (sorted by `entity_id`).
3. `[APPEND-ONLY — BP3]` Chapter Summaries + raw story log (chunked compaction, never sliding-window-by-1).
4. `[VOLATILE — Never Cached]` Live `<state>` tags, HP/MP/Clock/Inventory/Quests/Encounter, `<relevant_codex>`, `VOICE LOCK`, and latest player input.
- **Cost rule:** Never send cache-write markers on rare one-shot calls (World Builder, Sheet Gen, Edge Expansion, Director Beat) by default.
- **Baked-In Caching Settings & Manual Compaction:** Full OpenRouter (`cache_control`, TTL, `session_id`) & Custom OAI-Compat (`prompt_cache_key`, `Forward cache_control` OFF by default) settings, Raw Request & Cache Inspector, Context Fill Bar, Manual Compaction with Codex Sweep checklist, and separate Current vs Cumulative usage trackers.

## 12. Build Milestones
1. **Milestone 1 — Offline Deterministic Core:** Vite + React + TS + Capacitor scaffold, JSON ruleset & engine core, state store, dice engine, combat + threat + AI gambits, clock ticks, `previousState` undo.
2. **Milestone 2 — Unified Mobile UI & Portraits:** Top HUD, avatar strip, Encounter bar, inline portrait name tags, bottom action chips, bottom sheets, gallery WebP portrait uploader in global asset vault.
3. **Milestone 3 — Editable APIs, Prompts, Caching & LLM Integration:** API Profiles (`OpenRouter` + `Custom OAI-Compat`, Capacitor native HTTP), Task Router, Prompt Block Editor, Cache-First prefix builder, Editable NPC Sheet Schema + XML anti-bleed + `VOICE LOCK`, unified turn loop, Usage/Cache Dashboard + Raw Request Inspector.
4. **Milestone 4 — Living World & Safety Polish:** Fog-of-War edge expansion, Dynamic Story Arcs (Director Beat), Recruitment Tier 2 sheet generator, Manual Compaction with Codex Sweep review gate, `.zip` Export/Import (Strip API Keys default) + rolling backups.
5. **Milestone 5 — Production RP Frontend:** Cinematic dark-charcoal-and-gold design system, modular panels, refined JRPG Battle Stage, persistent multi-campaign storage, accessibility & Android APK packaging.
6. **Milestone 6 — Maverick World-First Sandbox, Creation Studio & NovelAI:** Rebrand to **Maverick**, remove Oakhaven demo & Terse mode, always-on **Your Worlds** Landing Page, 3-Stage World Creation Studio (`Mode` → `World Builder` with AI Lore Organizer & Autocomplete → `Protagonist Creator`), live `/models` picker + strict Test Connection + visible Narrator status, elevated UI polish, and optional **NovelAI** portrait & scene background generation.
