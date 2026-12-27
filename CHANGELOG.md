# Changelog

Notable TADV releases and frontend milestones are documented here.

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

### Known verification boundary

The production preview was exercised in Chromium, and the debug APK was successfully generated and statically verified through command-line Gradle. Physical-device installation and runtime testing remain pending; no Android Studio IDE or emulator run was performed. The full development-only audit still reports a transitive `tar` advisory under Capacitor CLI; no forced breaking override was applied.
