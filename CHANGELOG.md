# Changelog

Notable Maverick (formerly TADV) releases and milestones are documented here.

## 0.3.0 — Maverick World-First Sandbox, 3-Stage Studio & NovelAI

**Date:** 2026-12-28
**Milestone:** Milestone 6 — Maverick rebrand, Landing Page, 3-Stage World Creation Studio, Live `/models` Picker & NovelAI Art

This release transforms the app from the Oakhaven demo wrapper into **Maverick**, a genre-agnostic, AI-powered RP & world-sim frontend that always greets the user on an empty-sandbox **Your Worlds** Landing Page.

### Rebrand, Landing Page & AI-First Play

- Rebranded the frontend and Capacitor display name to **Maverick** while preserving the local IndexedDB database name and Android package ID (`com.tadv.worldsim`) so existing saves stay safe.
- Removed the forced Oakhaven demo world from the user-facing creation flow; opening Maverick now always lands on the **Your Worlds** Landing Page.
- Added Landing Page shortcuts to **Create New World**, **Resume Draft**, **Import `.zip`**, live **Narrator connection status**, and global **Settings** before entering any World.
- Removed **Terse mode** from the composer and settings in favor of a focused, AI-powered TADV workflow.
- Replaced silent offline fallback with a clear **Connect AI Narrator** banner/card linking directly to Settings → Narrator.
- Updated **Test Connection** to validate the returned JSON RP envelope rather than treating any HTTP 2xx response as valid.
- Added a **Home** button in World management and Settings to return to the Landing Page anytime.

### 3-Stage World Creation Studio (Manual + AI-Assisted)

- **Stage 1 — Choose Game Mode:** Select **Tabletop RPG (DnD)** now, with modular expansion slots visible for **Slice-of-Life** (bonds & emotion trackers) and **1-on-1 Chat** (*Coming Soon*).
- **Stage 2 — World Builder:** Tabbed studio (`Overview`, `Lore`, `Races & Classes`, `People`, `Mechanics`) with auto-saved local drafts so configuring API keys mid-creation never loses progress.
  - Added the **AI World Assistant** (`world_builder` task): **Organize Lore Dump** parses unstructured user notes into structured tabs, and **Autocomplete Idea** fills blank sections non-destructively with 1-tap Undo.
  - Added safe **Mechanics presets** (*Classic Fantasy*, *Sci-Fi / Cyber*, *Modern / Supernatural*, *Custom*) to rename attributes, resource pools (HP/MP equivalents), and currency without breaking deterministic dice or combat math.
- **Stage 3 — Protagonist Creation:** Identity (`Name`, `Age`, `Pronouns`, `Appearance`, `Background`, `Voice`, accent color, portrait), dynamic **Race/Origin** & **Class/Archetype** pickers driven by Stage 2, attribute allocation with live derived-stat preview, and optional **AI Protagonist Polish**.

### Live Model Discovery & Optional NovelAI Art

- Added **Fetch Models (`GET /models`)** in Narrator API settings with a searchable model list (showing context length and OpenRouter pricing hints) while keeping manual model ID entry as a fallback.
- Added optional **NovelAI Image Generation** (`Settings → Image Gen`) supporting **NAI V5 Full** (`nai-diffusion-5-full`) with **High / Medium Effort** selection (routing Medium to distilled `nai-diffusion-5-full-medium` and enforcing its 14-step / `k_euler_ancestral` / Rescale 0 / Heavy UC constraints), **NAI V5 Curated** (`nai-diffusion-5-curated`), V4.5, V4, and V3 models, `params_version: 4` structured prompts, CFG rescale & noise schedule controls, editable default style/negative tags, and direct Capacitor native HTTP on Android (with editable Base URL for browser proxies).
- Extended the Global Asset Vault (`db.assets`) and `.zip` export/import to store both `portrait` (`512×512` WebP) and `background` (`832×512` WebP) assets.
- Integrated **Generate with NovelAI** and Gallery upload into Stage 3 Protagonist Creation, `PortraitUploader`, Stage 2 Starting Scene, and live `SceneCard` backdrops.

### Engine Decoupling & Verification

- Decoupled per-World `WorldPack` and `Ruleset` resolution (`resolveWorldPackForState` / `resolveRulesetForState`), fixed dynamic-node lookups in `codex.ts`, `llmValidator.ts`, and `CodexPanel.tsx`, and scrubbed hardcoded Oakhaven fallback strings.
- Added configurable **Context Budget Ceiling** (`contextBudgetTokens` per API profile, default `16k`) with quick presets (`16k`–`1M`), custom token input, and a 1-tap `Use model max` button after fetching `/models`, wired into both the top HUD fill meter and **Settings → Usage**.
- Added **World Builder JSON recovery** (4,096-token floor for world generation, non-RP `response_format` scoping, `<think>` tag stripping, unclosed code-fence repair, and tolerant field aliasing) so reasoning models and large lore dumps parse reliably.
- Added **Live Location Discovery & Lore-Aware Map**:
  - New `discover_location` AI narrator op (`mode: "rumor"` attaches a tappable Uncharted Path; `mode: "enter"` creates a persistent `WorldNode` with a return exit and moves the party there).
  - Fixed `getAllWorldNodes` so `dynamicNodes` overrides seed nodes by ID when new exits are charted.
  - Fed `World Bible` and matching/pinned Living Codex entries (e.g., noble houses, cities) into Fog-of-War path expansion (`buildWorldExpansionPrompt` & sandbox-safe offline fallback).
  - Added **Chart Path / Explore / Travel** actions directly on `location` entries in the Living Codex, made visited nodes in **World → Known world** tappable for fast travel (while keeping AI `travel` strict to adjacent exits), and tuned **Organize Lore Dump** to preserve each distinct House/Faction and Location as its own Codex entry.
- Added **Prompt Caching & History Accumulation Fix**:
  - Replaced sliding-window-by-1 `state.feed.slice(-24)` in `promptBuilder.ts` (which dropped old turns and kept `prompt_tokens` flat while busting cache prefixes every turn) with greedy forward-filled frozen chunks (`HISTORY_CHUNK_TARGET_TOKENS = 600`) plus an ongoing uncached `{{history_recent}}` tail (keeping backwards compatibility with saved `0.3.0` prompt templates).
  - Enforced the 4-breakpoint cap with rollover-pair breakpoints for Anthropic, skipped empty `CHAPTER SUMMARIES:` / `FROZEN TIMELINE:` breakpoints on fresh worlds, scoped `ttl: '1h'` to Claude models, and wired OpenRouter `auto` mode to top-level `cache_control` on Claude with free implicit caching on Gemini 2.5+/OpenAI/DeepSeek/Grok/Z.AI/Moonshot/Groq.
  - Sorted pinned/relevant Codex entries deterministically by creation ID, changed `appendFeed` trimming from sliding-by-1 at 250 to chunked trimming at 400, guarded `stream_options` to streaming requests, added DeepSeek `prompt_cache_hit_tokens` + Anthropic-direct `input_tokens` telemetry, scoped `prevMainBlocks` to the active campaign (excluding `Test Connection` and `strictVoiceIsolation`), measured `cacheFloorWarning` against `cacheableEstTokens`, and clarified `Auto`, `Explicit`, `TTL: 1h (Claude only)`, and `X-OpenRouter-Cache (exact replay)` in Settings.
- Added **Mobile UI Spacing & Enlarged Portraits**:
  - Compacted `GameHeader`, `RpComposer` (collapsed `Actions` by default, shorter single-line placeholder, progressive `field-sizing: content`), `BottomNav`, and default `.story-copy` scale/line-height to give the story timeline more vertical space.
  - Fixed `ResourceBar` label/value overflow onto the Context pill and switched `SceneCard`'s top bar from `absolute` positioning to flex flow so long region/location names never collide with `Safe haven` or `Backdrop`; skipped auto-scroll on fresh worlds with only 1 entry so `SceneCard` starts fully visible.
  - Upgraded portraits from tiny circles to crisp `4:5` cards across `PartyStrip` (`64×80px` with overlaid name/HP bar), `FeedMessage` (`58px`/`68px` for NPCs, `46px`/`52px` for player), `EntityHero` (`96px`), `PartyPanel` ambient NPCs (`68px`), and `AmbientNpcDialog` (`120px`), with proportional monogram crest scaling.
- Added **OpenAI Responses API (`/responses`), Seamless Rollover & Inspector Diagnostics**:
  - Added an **Endpoint Protocol** dropdown (`Chat Completions (/chat/completions)` vs `OpenAI Responses (/responses)`) for `custom_oai` profiles so ModelGo and similar gateways can use the same `/v1/responses` protocol as SillyTavern (with safe migration defaulting existing profiles to `chat_completions`).
  - Added `/responses` translation in `llmClient.ts`: merges leading `system` messages into `instructions`, maps remaining messages into `input`, sends `max_output_tokens`, `text.format`, and `prompt_cache_key`, maps `reasoning_effort` → `reasoning.effort`, strips `/responses` when fetching `/models`, parses `output_text` / `output[]` (including reasoning-only and `max_output_tokens` incomplete responses), omits `frequency_penalty`/`presence_penalty`/`stream_options`, and avoids double-counting `input_tokens` when `input_tokens_details.cached_tokens` is present.
  - Removed the moving `RECENT TIMELINE:` seam in `promptBuilder.ts` and `llmDefaults.ts`, merged bare `{{history_recent}}` tails into the preceding non-cacheable `user` message when explicit breakpoints are off, and added `chunkHashes` + `appended` prefix diffing so implicit-cache prefixes stay continuous across chunk rollovers.
  - Extended `RequestInspectorModal` with `appended new chunk — earlier prefix matched ✓` status, `x-request-id` (case-insensitive capture for matching provider logs), and **Raw Provider Usage JSON**.
- Updated [design.md](design.md) for Milestone 6 and bumped package version to `0.3.0`.
- **46/46 automated tests pass** across 10 test files (including new `maverickStudio.test.ts` coverage for custom Cyberpunk sandbox creation, AI lore-organizer JSON parsing/merging, live `discover_location` + lore-aware expansion + fast travel, NovelAI V5 High/Medium Effort, V5 Curated, V4.5, and V3 payloads, and `milestone3.test.ts` regression coverage for frozen chunked history, legacy templates, 4-breakpoint cap, pinned Codex ordering, OpenRouter `auto`, Claude-only `1h` TTL, DeepSeek cache metrics, non-streaming `stream_options`, seamless rollover/`appended`/`x-request-id`/`rawUsage`, and OpenAI Responses `/responses` translation + usage parsing).
- `npm run typecheck`, `npm run build`, and `npm run cap:sync` pass (existing >500 kB warning on `index-BT6GpMNT.js` at 525.97 kB).
- A `gradlew assembleDebug` build passes with JDK 21 and Android SDK 35. The 4,730,754-byte `0.3.0` (`versionCode 3`) debug APK was checked with `aapt`, `apksigner`, and `zipalign`; package `com.tadv.worldsim`, display name Maverick, API 23 minimum, API 35 target, launcher activity, v1/v2 signatures, alignment, and bundled production web assets (`index-BT6GpMNT.js`, `index-DU5aWcfN.css`) were verified. Its SHA-256 checksum is included beside the artifact. Physical-phone re-testing of this rebuilt `0.3.0` APK remains pending.

### Pre-Tag Audit Remediation, RPG BattleStage Lock-in & Balance (`70a9dbd`)

- **Combat fixes & RPG-only lock-in:** Fixed solo-combat silent turns (`closeInOnTarget` + Guard fallback) and `clock.totalRounds` per-round counting (`d71a83c`). Gated combat exclusively to `gameMode === 'rpg'`, dropped mid-battle LLM combat ops and `Parley` input so RPG battles run strictly inside `BattleStage`, and bumped `CURRENT_PROMPT_CONTRACT_VERSION` to `5`.
- **Full audit fixes (H1–H15, M1–M14, L1–L13):** Fixed XP/death-save/end-combat revival leaks, combat target/ownership/item/OOC validation, mid-combat guards and pending-roll ordering, async LLM staleness/rollback/mutex guards, fast-parser duplicate-op deduplication, ruleset-driven status flags across AI/gambits/combat/UI, clock `tickType` + out-of-combat DOT/HOT ticking (including benched companions), zip import validation/limits/collision handling/asset namespacing, `WorldCreationStudio` draft safety and in-flight AI edit protection, Gemini native `/models` header/ID normalization, alternating-history prompt dedup, non-destructive `autoCompactEnabled` review drafts, and legacy `migrateGameState` defaults. (`L14` `playMode`/`SET_PLAY_MODE` retained intentionally for save compatibility.)
- **Complete custom-world restart (H10):** Persisted `startingCurrency`, `initialEntities`, `initialPartyIds`, and `initialStartNode` on `WorldConfig` so `Restart World` resets stats, equipment, skill trees, party roster, and starting scene cleanly while preserving portrait/background overrides, rules, and codex.
- **MP & starting difficulty balance:** Tuned passive MP regen (`5% → 3%`), Guard MP gain (`12% → 8%`), sandbox/Oakhaven starter skill costs (+2 to +5 MP), dynamic `minion`/`standard` HP (`0.55`/`0.85`) and `standard` `statMod` (`-1`), and solo/duo party-size HP scaling (`0.78×`/`0.90×`) for non-boss dynamic enemies.
- **Verification & artifact:** `npm run typecheck`, **19 test files / 104 tests**, Vite build, Capacitor 7 sync, and Gradle `assembleDebug` pass (`artifacts/android/TADV-0.3.0-debug.apk`, 4,998,193 bytes, SHA-256 `ad404016f5519f5ee5b0605b196207983cc082dcdf6298f7c04132c7d9e05974`). Legacy `TADV-0.2.0-debug.apk` removed from the working tree (preserved in git history).

## 0.2.0 — Production RP Frontend

**Date:** 2026-12-28
**Milestone:** Milestone 5 — genre-neutral cinematic, complete product pass, Android-first

This release turns the deterministic engine and milestone scaffold into a cohesive roleplaying frontend while preserving existing campaign saves and game behavior.

### Cinematic interface and story experience

- Introduced a layered charcoal-and-gold visual system with character accent colors, subtle scene lighting, reusable surfaces, and consistent interactive states.
- Bundled Manrope and Source Serif fonts locally for reliable offline typography.
- Replaced emoji-heavy controls with Lucide icons and accessible labels.
- Added a compact campaign/location HUD with HP/MP bars, gold, world clock, context usage, save status, and active-scene portraits.
- Added illustrated CSS scene cards with location descriptions, safety state, and tracked story objectives.
- Redesigned the story feed with distinct narration, dialogue, player actions, dice, combat, loot, quests, warnings, and story-log separators.
- Added smart scroll behavior and a new-message indicator instead of always forcing readers to the bottom.
- Added a multiline RP composer with target selection, visible Narrative/Terse modes, offline/narrator status, and collapsible contextual actions.
- Unified exploration and combat actions into reusable mobile action bars.

### Purpose-built game panels

- Split the former monolithic `SimplePanels.tsx` into focused components under `src/components/panels/`.
- **Character:** portrait, level/XP, resources, attributes, derived statistics, equipment, skills, and editable roleplay identity.
- **Party:** active and benched companions, targeting, out-of-combat skills, gambit priorities, local memories, NPC interactions, and AI/offline recruitment.
- **Inventory:** search, category filters, item details, stat modifiers, use/equip/sell actions, merchant stock, and crafting.
- **Journal:** active-objective overview, dynamic story arcs, Director Beat resolution, repeatable contracts, progress, and rewards.
- **World:** current location, connected exits, uncharted paths, known locations, clock controls, and the searchable living Codex.
- **Settings:** separated everyday player preferences from advanced narrator, prompt, schema, usage, and backup tooling.

### Combat and dice

- Preserved the deterministic combat engine, snapshots, haptics, and animation queue.
- Refined the cinematic battle stage with clearer round/turn presentation, target selection, range information, and shared combat actions.
- Kept the classic-feed encounter view as an alternative to the full stage.
- Redesigned interactive roll cards with advantage/disadvantage selection, optional modifiers, and accessible controls.
- Added reduced-motion handling across story and battle animation.

### Campaign lifecycle and persistence

- Added a first-launch welcome and setup flow with world-pack introduction, campaign name, hero name, and play-mode selection.
- Added a campaign manager for creating, continuing, switching, duplicating, importing, restarting, and deleting local adventures.
- Persisted the active campaign ID in the existing global-settings store without changing the campaign save schema.
- Preserved compatibility with the original default campaign and older saves through the existing migration path.
- Added custom hero naming and monogram generation during campaign creation.
- Serialized writes per campaign and guarded against stale autosave completion, campaign-switch races, and deleted records being recreated by pending saves.
- Added visible saving, saved, and error states.
- Made imported campaigns active and restored backup snapshots into the current campaign rather than a hardcoded ID.
- Added safe handling for deleting the final campaign and starting another immediately afterward.

### Safety and accessibility

- Added confirmation dialogs for campaign deletion/restart, backup restoration, Codex deletion, and global portrait deletion.
- Added reusable bottom sheets and dialogs with focus management, focus trapping, Escape handling, and nested-dialog isolation.
- Added Android hardware-back handling that dismisses overlays and panels before navigating or exiting.
- Added adjustable story text size and reduced-motion preferences persisted on the device.
- Improved touch targets, muted-text contrast, viewport zoom support, accessible button names, and form labeling.
- Added an application error boundary that reloads the interface without clearing local data.
- Added safe fallbacks for unavailable local storage and existing monogram portraits.

### Architecture, packaging, and documentation

- Reduced `src/App.tsx` to coordination code and organized the UI into campaign, combat, composer, feed, layout, overlay, panel, and shared-UI modules.
- Added shared utilities and design primitives instead of duplicating panel and dialog patterns.
- Added Vite vendor chunk splitting for React, validation, storage, data utilities, and Capacitor.
- Added the native Capacitor Android project with application ID `com.tadv.worldsim`, Android 6.0+ support, API 35 targeting, and `0.2.0` package metadata.
- Added an installable debug APK for physical-device testing plus installation, rebuilding, updating, and smoke-test guidance in `docs/ANDROID_TESTING.md`.
- Upgraded Zod to 4.6.x and Vitest to 5.1.x; all existing engine tests remain compatible.
- Added a production-oriented `README.md` with setup, Android, narrator, backup, privacy, and architecture guidance.
- Recorded Milestone 5 in `design.md` and added this changelog.
- Updated the package version to `0.2.0`.

### Copy and presentation cleanup

- Replaced milestone/development language in the opening story and uncharted-path presentation with in-world roleplay copy.
- Updated the Oakhaven world-pack introduction.
- Removed obsolete `Offline Note (LLM M3)` metadata from player messages.
- Removed the superseded `SimplePanels.tsx` implementation.

### Verification completed

- **36/36 automated tests pass** across 9 test files.
- `npm run typecheck` passes.
- `npm run build` passes with cacheable vendor chunks and no large-chunk warning.
- `npm run cap:sync` passes and bundles the production web assets into the native Android project.
- `gradle assembleDebug` passes with JDK 21 and Android SDK 35.
- The 4,654,008-byte debug APK was checked with `aapt`, `apksigner`, and `zipalign`; package `com.tadv.worldsim`, version `0.2.0` (`versionCode 2`), API 23 minimum, API 35 target, the launcher activity, v1/v2 signatures, alignment, and bundled web assets were verified. Its SHA-256 checksum is included beside the artifact.
- Production dependency audit reports **0 vulnerabilities**.
- `git diff --check` passes.
- Browser smoke tests covered first launch, custom campaign creation, save persistence, campaign switching/duplication/deletion/restart, freeform notes, travel, primary panels, preferences, combat, target selection, advantage rolls, and stage/feed switching.
- Verified the final-campaign deletion flow returns to onboarding and a new campaign starts without a stuck overlay.
- A physical Android phone subsequently launched the debug APK and completed hosted OpenAI-compatible narrator requests end to end. Both Test Connection and real Narrative RP lines appeared in provider logs after the tested profile was assigned as Main RP. The device model, Android version, and full phone smoke-test checklist were not recorded.

### Android narrator troubleshooting and follow-up

- Documented the difference between testing the selected Narrator profile and sending RP through the active Main RP profile in `docs/ANDROID_TESTING.md`.
- Confirmed that the reported phone issue was configuration rather than missing Android network capability: the composer showed Offline, so the app saved RP lines locally and returned before making a request. Setting the working profile as Main restored provider traffic without rebuilding the APK.
- Code review during diagnosis identified three UX/routing improvements for a future patch: make the no-Main-profile offline fallback visible instead of silent, validate the returned RP envelope during Test Connection rather than reporting success for every 2xx response, and make Terse mode actually bypass narrator calls to match its “zero API calls” label. These code changes are not part of the `0.2.0` APK.

### Known verification boundary

The production preview was exercised in Chromium, and the debug APK was successfully generated and statically verified through command-line Gradle. A physical phone confirmed launch and hosted narrator connectivity, but comprehensive physical-device smoke testing and a device/Android-version matrix remain pending. No Android Studio IDE or emulator run was performed. The full development-only audit still reports a transitive `tar` advisory under Capacitor CLI; no forced breaking override was applied.
