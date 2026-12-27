# Project Design Blueprint — Android Genre-Agnostic RP & World-Sim Frontend

## 1. Vision & Core Principles
- **What it is:** An Android-first, mobile-native LLM RP & world-simulation frontend (the anti-SillyTavern: thumb-first, clean, zero Termux clutter).
- **Hybrid Core:** A deterministic **text-adventure / MUD engine** paired with an LLM layer.
  - **Code owns truth & math:** world graph, stats, dice, combat, inventory, quests, world clock, codex lookup, validation.
  - **LLM owns flavor & improvisation:** prose, character RP, intent translation, dynamic edge-node expansion, dynamic story-quest beats, companion sheet generation.
- **Genre-Agnostic Engine, MMORPG Vertical Slice:** All mechanics are driven by editable JSON Ruleset & World Packs. V1 ships with an MMORPG-style seed pack (Tank/Healer/DPS roles, Threat/Aggro, rarity tiers, hub town, dungeon, XP/leveling, gear, quests).
- **Dual-Speed Play:**
  - `Terse / MUD Mode`: 0 API calls, instant deterministic engine execution (grinding, combat, travel).
  - `Narrative / RP Mode`: Rich LLM narration, dialogue, and party banter.
- **Builder Constraint:** The project owner is **not a programmer**. Keep architecture modular, data models simple and human-readable, avoid unnecessary abstractions/dependencies, and never silently break or wipe user data.

## 2. Recommended Tech Stack
- **UI / App:** React + TypeScript + Vite + Tailwind CSS (mobile-first layout, previewable in browser before Android build).
- **Android Packaging:** Capacitor (Android APK target).
  - Use **Capacitor native HTTP** on Android so custom OpenAI-compatible/local endpoints bypass browser CORS.
  - Use Capacitor haptics for dice rolls / combat hits and Android filesystem/document picker for backups & gallery portrait imports.
- **Storage:** Local structured storage (IndexedDB via Dexie or Capacitor SQLite). Store compressed image blobs in a **separate global asset store**, never inline inside campaign JSON.
- **Validation & Safety:** `zod` (or lightweight schema checks) + standard JSON repair utility (`jsonrepair`) + `fflate`/`jszip` for `.zip` exports.
- **Non-Goals (DO NOT BUILD):** No RAG/vector databases, no full conversation branching trees, no real-time multiplayer, no VTT hex/tile grids, no streaming partial-JSON parsing in V1.

## 3. World Generation (Hybrid)
1. **Seed World Pack (JSON):** Ruleset schema + starter hub (Town, Guild Hall, Shop, Field Zone, Starter Dungeon) + mobs, items, loot tables, starter quests.
2. **Fog-of-War Edge Expansion:** Nodes can include uncharted exits or rumor hooks. Entering one triggers a one-shot LLM generation call returning strict JSON matching the schema (room, exits, NPCs, encounter/loot table), validated and committed permanently to the local DB.

## 4. UI / UX — Unified Exploration Feed & JRPG Battle Stage
Exploration, dialogue, loot, and quest pings live in one scrollable timeline — **and when combat begins, a dedicated JRPG-style Battle Stage window opens** (with a quick toggle to switch back to `Classic Feed` anytime).
- **Top Pinned HUD:** Slim bar (`HP | MP | Gold | In-World Clock | Location | Context Fill %`). Tapping Context % opens the Usage & Cache Dashboard.
- **Active Scene Avatar Strip:** Horizontal portrait row of Party + NPCs currently in the active node. Tap an avatar to inspect sheet, affinity, or target them.
- **JRPG Battle Stage Window (Opens During Combat):**
  - Parallel side-by-side arena: **Party portraits on the left, Monster portraits facing them on the right**, aligned on a consistent portrait frame (`object-cover object-top`) ready for future NPC & monster WebP portraits (with styled monogram fallback).
  - Range bands (`Far · Close · Melee`) visually shift battlers closer to or farther from the center clash line.
  - Turn-order mini-portrait ribbon, active-turn spotlight lighting, target reticle, aggro/taunt rings, ambient zone lighting, and synchronized attack/projectile/hit/crit/heal/status animations + floating numbers.
  - Normal speed when `Auto` is off (plus `Skip ⏭` button); snappy fast-forward playback (`» 3×`) when `Auto` is on.
  - Compact mini-log caption + interactive `Tap-to-Roll` card + action chips live cleanly inside the stage bottom.
  - *(Toggleable back to the slim Contextual Encounter Bar + Classic Feed view anytime.)*
- **Inline Name Tag + Mini Portrait Badges (Primary Speech Style):**
  - LLM returns typed segments (`narration` vs `speech`).
  - Speech renders with an inline mini-portrait pill: `[portrait | Name · Role]` + optional emotion tag + role color accent + text. Tapping opens quick inspect/target.
  - Narration renders cleanly as subtle prose/action text; system math renders as compact inline pills (`🎲 17 vs DC 14 ✓`, `[+18 HP → 42/60]`, `[-1 Potion]`, `[Quest Updated]`).
  - Always show a styled monogram/color fallback circle if no portrait image is uploaded.
  - *(Include a UI setting placeholder to optionally toggle `Inline Tag` vs `Avatar Bubble` style later.)*
- **Hybrid Bottom Controls:** Contextual action chips (`Attack`, `Skill`, `Potion`, `Move`, `Loot`) + targeting pill (`All | Party | @NPC`) directly beside the freeform text input.
- **Bottom Sheets / Drawers:** `Character`, `Party`, `Inventory/Gear`, `Quests`, `Map/Clock`, `Codex`, `Usage & Cache`, `Settings (APIs / Prompts / Schema / Backups)`.

## 5. Deterministic Game Engine
- **Custom Ruleset Schema:** Configurable attributes, derived stat formulas (safe expression evaluator, no `eval`), bounded resource pools (`current/max`), integer currencies, equipment slots, rarity tiers, status effects with durations & modifiers.
- **Dice Engine:** Supports `NdM+K`, `kh`/`kl` (advantage/disadvantage), crit ranges. Interactive **Tap-to-Roll Card** pauses resolution when a check is requested (pre-roll modifier toggles, Android haptic roll, optional Auto-Roll toggle). Injects immutable result back into LLM.
- **Party Combat:** Multi-entity turn order, abstract range bands (`Melee`, `Close`, `Far`), MMO **Threat/Aggro** table, deterministic **AI Combat Gambits** per companion (e.g., `heal lowest ally < 50% HP`, `taunt highest threat`), hard fail states (`0 HP → Downed / Death Saves`).
- **Inventory, Loot & Economy:** Typed items (stat modifiers, consumables, rarity, stacks), equipment slots (auto-recalculate derived stats), weighted loot/encounter tables, shops with stock, crafting recipes.
- **World Clock & Tick System:** Advances in combat rounds or minutes/hours/days; deterministically ticks cooldowns, buffs, DOTs, and board resets.

## 6. Two Quest Types
1. **Repeatable Contracts / Bounties:** 100% deterministic templates + zone mob/item tables, 0 tokens, refreshed on in-world clock. Event hooks (`onMobKilled`, `onItemLooted`, `onNodeEntered`, `onDialogueFlag`) auto-increment progress.
2. **Dynamic Multi-Part Story Quests ("Arcs"):** Just-in-time chapters.
   - Store a compact **Arc Sheet** pinned in context: `title`, `premise`, `involved_ids`, `completed_stage_summaries[]`, `consequence_flags{}`, and `current_stage` (only the current stage has active objectives!).
   - Finishing `current_stage` triggers a **Director Beat** call using the Arc Sheet + how the stage was resolved to generate the next stage JSON dynamically, validated and persisted.

## 7. Tiered NPCs, Editable Sheet Schema & Portraits
- **NPC Tiers:**
  - `Tier 0 (Ambient)`: Name + 1-line blurb.
  - `Tier 1 (Named)`: Persistent ID, location, persona, affinity, shop/quest hooks, optional portrait.
  - `Tier 2 (Recruited Companion)`: Full character sheet, level/XP, role, equipment, skills/cooldowns, AI Combat Gambits, bond meter, location-scoped memories.
- **Single-Source-of-Truth Editable NPC Sheet Schema:** Users can edit/add/remove sheet fields (`key`, `label`, `type`, `default`, `required`, `ui_placement`, `cache_tier: "static" | "volatile"`, `gen_instruction`). This field list auto-generates: (a) the Android sheet UI, (b) the manual editor form, and (c) the LLM JSON schema for recruitment generation.
  - *Migration safety:* Editing schema mid-campaign never wipes existing NPCs; new fields simply default to empty/default values.
- **Default Anti-Bleed Fields (Built-in, Editable):** `voice`, `never` (anti-patterns), and `samples` (2–3 crisp example quotes).
- **Portraits:** Pick from Android gallery → crop → resize/compress to WebP (`512x512`) → store in Global Asset Vault referenced by `portrait_id` only.

## 8. 4-Bucket Memory & World Codex (No RAG)
Keep distinct concerns strictly separated:
1. **Engine DB:** Hard game state (nodes, stats, HP, items, quests, recruited NPC sheets).
2. **World Codex (Living Lorebook):** Durable improvised facts (`id`, `title`, `category`, `summary`, `keywords[]`, `linked_entity_ids[]`, `visibility: "player" | "hidden_gm"`, `pinned`, `source_turn`).
   - Populated via: (a) inline optional `record_fact` op, (b) **Compaction Sweep checklist** (user reviews/unchecks proposed facts before saving!), and (c) manual **"Save to Codex"** button on any message bubble.
   - `pinned` entries go into `[STATIC - BP1]`. Non-pinned entries match deterministically via `keywords[]` or `linked_entity_ids[]` in current room/active cast/last 3 turns and inject into `[VOLATILE - Tail]` inside `<relevant_codex>`.
3. **NPC Memory Notes:** Location-scoped bullet list per NPC (+ user-editable Pinned Facts). Only NPCs physically present in the room receive memories of events there.
4. **Chapter Summaries:** Compacted timeline bullets created via Manual Compaction.

## 9. Anti-Bleed Character Context Injection
1. **Strict XML Envelopes:** Wrap each active character in an unambiguous isolated tag, deterministically sorted by `entity_id`:
   `<character id="npc_garrick" name="Garrick" role="Tank">` with `<voice>`, `<never>`, `<samples>`, and custom static fields.
2. **Identity vs. State Split:** Static identity stays in `[SEMI-STATIC - BP2]`; live `mood`, `HP`, `affinity`, and `memory_notes` go into matching `<state id="...">` tags inside `[VOLATILE - Tail]`.
3. **Strict Scene Filtering:** Only inject full sheets for Active Party + NPCs physically present in the current node.
4. **Tail Voice Lock:** Inject a compact (~25 token) 1-line refresher right before generation:
   `VOICE LOCK — Garrick: clipped, deadpan, no slang | Mira: warm, teasing.`
5. **Optional Power-User Toggle:** `Strict Voice Isolation` mode (narrator outlines beat → separate isolated API call per speaking NPC seeing only its own character sheet).

## 10. Turn Loop, Safety & Saves
- **Unified Single-Call Default (Non-Streaming V1):**
  - Button actions execute immediately in code (0ms); optional Narrator call wraps logs if Narrative Mode is on.
  - Freeform chat sends one call returning JSON: `{ segments[], engine_ops[], codex_ops[], roll_request?, turn_cost: "free" | "action" }`.
  - `turn_cost: "free"` does not advance combat initiative; `"action"` advances turn (or pauses on `roll_request` without generating outcome prose first, then narrates once the roll resolves).
  - Support bounded **ad-hoc combat actions** (e.g., dropping a chandelier) validated against safe max-damage/status bounds.
- **Optional Toggle:** `Dedicated Fast Parser First` (`Parser → Engine/Roll → Narrator`).
- **No Full Rewind Tree:** Keep **only 1-turn `previousState` backup** for `Retry / Undo Last` on AI hiccups + Manual Save Copy + Manual God Mode editing.
- **Never-Crash Validation:** Repair minor JSON typos → validate op-by-op → apply valid ops, soft-reject bad ones with amber warning pills (`⚠ Skipped: ...`). **No silent infinite retries.** On total parse failure, show raw output card with `Retry | Edit Raw | Undo Turn`.
- **Global Asset Vault & Backups:** Portraits, API profiles, rulesets, and prompt presets live globally outside campaign saves. Export/Import single `.zip` bundle (`campaign.json + ruleset.json + portraits/*.webp + optional api_profiles.json` with **`Strip API Keys` ON by default**). Support rolling auto-backup to a user-chosen Android folder.

## 11. Editable Internals & Cache-First Architecture
### API Profiles & Task Router
- Support **OpenRouter** and **Custom OpenAI-Compatible** endpoints (Base URL, Key, Model, Samplers, Custom Headers JSON, Extra Body JSON, Structured Output Mode: `json_schema | json_object | prompt_only_repair`).
- Route each task independently (`Main RP/Narrator`, `Intent Parser`, `Director Beat`, `NPC Sheet Gen`, `World Expansion`, `Compaction/Summary`) with a `"Use Main Profile for All"` toggle.

### Prompt Block Editor
- Ordered editable blocks per task with tappable `{{variable}}` chips, `Cacheable?`, and `Enabled?` toggles.
- **Raw Request & Cache Inspector:** Tap any message pill to inspect exact sent payload, per-block token estimates, cache breakpoints, and prefix-hash diff showing which block broke the cache if a miss occurs.

### Cache-First Prefix Stack (Cold → Hot)
1. `[STATIC — BP1]` System rules, output JSON contract, ruleset summary, static World Bible, Pinned Codex facts.
2. `[SEMI-STATIC — BP2]` Active Cast static `<character>` XML envelopes (sorted by `entity_id`).
3. `[APPEND-ONLY — BP3]` Chapter Summaries + raw story log (chunked compaction, never sliding-window-by-1).
4. `[VOLATILE — Never Cached]` Live `<state>` tags, HP/MP/Clock/Inventory/Quests/Encounter, `<relevant_codex>`, `VOICE LOCK`, and latest player input.
- **Cost rule:** Never send cache-write markers on rare one-shot calls (Sheet Gen, Edge Expansion, Director Beat) by default.

### Baked-In Caching Settings (Per Profile)
- **OpenRouter:**
  - `Caching Mode`: `Off | Auto | Explicit (cache_control)` (injects `cache_control: { type: "ephemeral" }`).
  - `TTL`: `Default (5m) | 1h` (note: TTL doesn't translate across all upstream providers).
  - `Sticky Session ID (session_id)`: On by default, tied to `campaign_id` (display warning if manual `provider.order` is set, since manual order overrides sticky routing).
  - Optional provider routing controls + separate `X-OpenRouter-Cache` toggle (off by default).
- **Custom OAI-Compat:**
  - `prompt_cache_key`: Toggle + auto-key (`campaign_id:task`).
  - `Forward cache_control`: **OFF by default** (prevents 400 errors on strict servers).
  - `stream_options.include_usage`: Toggle (for future/custom streaming backends).
  - `Custom cache_options JSON` + optional custom `$/1M` input/cached/output rates.

### Manual Compaction (Default) & Token/Cache Trackers
- **Manual Compaction Default:** Context Fill Bar (`green → amber → red`) → user taps `Compact History` → chooses oldest `X` messages to summarize (keep `Y` fresh) → LLM drafts **(a) Chapter Summary** + **(b) Proposed Codex Facts & NPC Memory checklist** → user edits/unchecks → taps Confirm. *(Optional Auto-Compact toggle, OFF by default.)*
- **Trackers (Separate Current Context vs. Cumulative):**
  - Current Next-Call breakdown (`Static | Cast | History | Volatile`) + minimum token floor warning (`~1,024–4,096` tokens) if explicit caching yields 0 cached tokens.
  - Cumulative (`Turn / Campaign / All-Time`): `Fresh Input`, `Cached Read`, `Cache Write`, `Output`, `Reasoning`, `Grand Total`, `Hit Rate %`, `Cost`, and OpenRouter `cache_discount` (clearly surfacing negative write turns vs positive read savings).
  - Compact pill under every AI message (`12.4k in (88% cached) · 320 out · $0.004`) + full Usage/Cache Dashboard with `Reset Counters`.

## 12. V1 Build Milestones (Build In Order!)
1. **Milestone 1 — Offline Deterministic Core (0 API Keys):** Vite + React + TS + Capacitor scaffold, JSON ruleset & MMORPG seed pack (1 town, guild hall, shop, field, starter dungeon, 3 mobs, items, repeatable contracts), state store, dice engine, combat + threat + AI gambits, clock ticks, `previousState` undo. *Verify playable purely via buttons in browser.*
2. **Milestone 2 — Unified Mobile UI & Portraits:** Top HUD, avatar strip, Encounter bar, inline portrait name tags (with monogram fallback), bottom action chips, bottom sheets (`Character`, `Party`, `Inventory`, `Quests`, `Map`, `Codex`), gallery WebP portrait uploader in global asset vault.
3. **Milestone 3 — Editable APIs, Prompts, Caching & LLM Integration:** API Profiles (`OpenRouter` + `Custom OAI-Compat`, Capacitor native HTTP), Task Router, Prompt Block Editor, Cache-First prefix builder, Editable NPC Sheet Schema + XML anti-bleed + `VOICE LOCK`, unified turn loop with `roll_request` + `never-crash` validation, Usage/Cache Dashboard + Raw Request Inspector.
4. **Milestone 4 — Living World & Safety Polish:** Fog-of-War edge expansion, Dynamic Story Arcs (Director Beat), Recruitment Tier 2 sheet generator, Manual Compaction with Codex Sweep review gate, `.zip` Export/Import (Strip API Keys default) + Android auto-backup folder.
5. **Milestone 5 — Production RP Frontend:** Genre-neutral cinematic design system, immersive scene/story feed, multiline RP composer with visible play mode, purpose-built Character/Party/Inventory/Journal/World panels, refined JRPG stage, first-launch setup, persistent multi-campaign manager, safe destructive-action confirmations, Android back handling, accessible motion/text preferences, local font bundling, and production bundle splitting. Existing saves and all deterministic engine behavior remain compatible.