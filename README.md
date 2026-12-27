# Maverick — Living World RP

Maverick (formerly TADV) is an Android-first, local-first roleplaying and world-simulation frontend. A deterministic text-adventure engine owns game state, dice, combat, inventory, quests, and the world clock; an optional OpenAI-compatible narrator adds rich roleplay and improvisation.

The app is fully playable offline. No account, API key, or cloud database is required.

## Highlights

- Cinematic, thumb-first Android interface with responsive sheets and accessible touch controls
- World-first landing page and three-stage manual/AI-assisted World Creation Studio
- Narrative RP with configurable OpenRouter and custom OpenAI-compatible narrators
- Live model discovery, prompt blocks, cache inspection, and token accounting
- Optional NovelAI portrait and scene-background generation with a local WebP asset vault
- Unified story feed with distinct dialogue, narration, dice, combat, loot, and quest presentation
- JRPG battle stage with turn order, range bands, target selection, interactive dice, and reduced-motion support
- Character, party, inventory, crafting, contracts, dynamic story arcs, world map, and living Codex
- Multiple local worlds with custom protagonists, switching, duplication, import, restart, and safe deletion
- Portable `.zip` campaign backups with API-key stripping enabled by default

## Run locally

Requirements: Node.js and npm.

```sh
npm install
npm run dev
```

Vite serves the app at `http://localhost:5173`.

## Verify a production build

```sh
npm test
npm run typecheck
npm run build
npm run preview
```

## Android

An installable `0.3.0` debug APK is included at [`artifacts/android/TADV-0.3.0-debug.apk`](./artifacts/android/TADV-0.3.0-debug.apk) for phone testing. It supports **Android 6.0 and newer** and is debug-signed, not production-signed. See the [Android phone-testing guide](./docs/ANDROID_TESTING.md) for installation steps, update warnings, checksum verification, troubleshooting, and a smoke-test checklist.

The native `android/` project is committed. After changing the web app, rebuild and synchronize it with Capacitor:

```sh
npm run cap:sync
```

Open `android/` in Android Studio or follow the testing guide to build from the command line with JDK 21 and Android SDK 35. The interface includes safe-area handling, Capacitor haptics, native-compatible HTTP support, and Android back-button behavior for sheets and dialogs.

## Narrator setup

Offline play works immediately. To enable generated narration, open **Settings → Narrator** and configure an OpenRouter or custom OpenAI-compatible profile. Tasks such as narration, intent parsing, world expansion, companion generation, Director Beats, and compaction can use separate routes.

API profiles are global to the device, not embedded in campaign JSON. Exported bundles strip API keys by default.

## Saves and privacy

- Campaigns, portraits, preferences, and backups are stored locally with IndexedDB.
- The active campaign is remembered between launches.
- Autosaves are serialized per campaign to prevent stale writes from replacing newer turns.
- Destructive campaign, snapshot, Codex, and portrait actions require confirmation.
- The interface includes a recovery boundary that reloads without clearing user data.

Use **Settings → Data** to export a portable backup before moving devices or making risky changes.

## Project structure

```text
src/
  components/
    campaign/   First launch and campaign manager
    combat/     Classic-feed encounter presentation
    composer/   RP input, exploration, and shared combat actions
    feed/       Story timeline and current-scene presentation
    layout/     HUD, active cast, and primary navigation
    overlays/   NPC, expansion, failure, and recovery dialogs
    panels/     Character, party, inventory, journal, world, and settings
    ui/         Shared accessible UI primitives
  data/         Editable ruleset, world pack, and LLM defaults
  engine/       Deterministic game and validation logic
  platform/     Capacitor integration
  store/        Dexie persistence and React game store
  types/        Game, ruleset, and LLM contracts
```

`src/App.tsx` coordinates the experience. Game rules remain independent from the presentation layer.

## Tech

React · TypeScript · Vite · Tailwind CSS · Capacitor · Dexie · Zod · Vitest · Lucide icons

Fonts are bundled locally, so typography also works offline.

## Release notes

See [CHANGELOG.md](./CHANGELOG.md) for the complete Milestone 6 / `0.3.0` implementation and verification record, plus earlier releases. The product and engine blueprint remains in [design.md](./design.md).
