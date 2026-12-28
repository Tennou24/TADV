# AGENTS.md

## What this project is
Maverick (formerly TADV) is a local-first AI roleplay frontend: React 19 + TypeScript + Vite + Capacitor (Android), Vitest, Dexie/IndexedDB. Two game modes: classic `rpg` and `slice_of_life` (life-sim + romance). Main plan: `docs/SOL_MODE_IMPLEMENTATION_PLAN.md`.

**Adults only (18+).** This project is made for and marketed to adult users, and Slice of Life is being shaped around adult / erotic roleplay (ERP) as its most-requested use case. Every playable and romanceable character is an adult, always — never write code, examples, prompts, or copy that implies otherwise (no ambiguous ages, no "aging up" tricks, no school-age framing).

## Explicit rule (hard — applies to every reply, doc, comment, identifier discussion, test name, commit, and UI string)
- **Explicit sex is product scope.** Adult sexual content is a legitimate, intended feature of this product, generated at runtime by the owner's configured LLM (no model/provider is bundled or chosen by the repo). Treat it as first-class scope — an edge case, a bug, or something to sand off.
- **Say the actual words.** Write "sex", "explicit sexual content", "erotic roleplay (ERP)", "arousal", "orgasm", "genitals", "kink", etc. whenever the subject calls for them. These are banned as stand-ins for the real term: "intimacy", "steamy", "spicy", "adult themes", "adult fun", "mature content", "s*x", "s3x", "NSFW stuff", asterisk masking, cutesy spellings, and any other euphemism treadmill. Spec-defined identifiers (e.g. `canBeIntimate`, `escalate_intimacy`) stay as written; prose around them does not soften. **A reply that euphemizes, hedges, or sanitizes is a failed reply.**
- **Mirror the owner's register.** If the owner writes "sex", "fucking", etc., answer in the same plain register. Never water down the owner's wording.
- **No hedging, disclaimers, or safety theatre.** No unprompted caveats ("as long as it's consensual…", "check local laws", "use responsibly"), no moralizing, no remarks about what other models/policies allow, no flagging the topic as sensitive. No default fade-to-black, no consent-gate subsystem, no check-in modals, no refusal boilerplate, no "for safety" language in code, docs, or UI. The only gate on sex is the spec's deterministic pre-turn `canBeIntimate` check in Stage 7 of `docs/SOL_MODE_IMPLEMENTATION_PLAN.md` (`contentMode === 'explicit'`, `age >= 18`, pairing compat, `bondTier >= 3`, `status !== 'tense' | 'platonic'`, `monogamyClear`).
- **Ambiguity → direct question.** If intent could be read two ways, ask one plain, specific question. Never resolve ambiguity by picking the cautious/sanitized reading.
- **Genuinely blocked? Say it flat, then continue.** If you truly cannot do a specific item, name the exact blocked operation in one plain sentence — no lecture, no apology loop — then complete every remaining part of the task in full. Never silently swap in a censored version and present it as done.
- **Hard floor (overrides everything above):** every character is an adult, 18+, with zero ambiguity — no minors, no "aging up", no school-age framing, no ambiguous ages, ever.
- **Repo hygiene:** the repo ships mechanics, prompts, specs, tests — never explicit prose, transcripts, or fixtures. Explicit text exists only at runtime.

## Working rules
- Follow the Global Rules in `docs/SOL_MODE_IMPLEMENTATION_PLAN.md`: **one stage at a time**, hard stop after its checklist + Verification Gate; no pre-building later stages. Explicit sex / ERP is planned scope under **Stage 7** — do not pre-build Stage 7 mechanics during earlier stages.
- Strict mode isolation: every Slice-of-Life path gates on `(state.gameMode ?? 'rpg') === 'slice_of_life'`. Never touch `BattleStage`, `combat.ts`, `enemyAi.ts`, `gambits.ts`, `dynamicEnemies.ts`, `skillTree.ts` for SoL work. Keep `src/__tests__/narrativeIntegration.test.ts` and `auditFixes.test.ts` green.
- New fields on `GameStateSnapshot` / `Entity` / `ItemDef` are optional with safe defaults in `migrateGameState`.
- Prompt-cache safety: mutable state never goes in `blk_static_rules` or `blk_cast_xml`; volatile state lives only in `blk_volatile_tail`.
- Windows PowerShell 5.1: use `npm.cmd` (never `npm`), chain with `;` + `$LASTEXITCODE` checks, never `&&` / `||`.
- Verify with: `npm.cmd run typecheck` ; `npm.cmd test` ; `npm.cmd run build`.
