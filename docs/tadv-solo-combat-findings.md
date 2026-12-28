# Investigation Notes — Solo Combat "Free Turns" and MP Refill

- **Date:** 2026-12-28
- **Repo:** `C:\Users\bobar\Desktop\TADV`
- **Repo state:** Investigation at `HEAD = 6e6d55c` (combat overhaul introduced in `592dfeb`); **fix committed & pushed at `d71a83c`**
- **Scope:** button-driven combat test reported by user — solo character vs. 3 enemies
- **Status:** **Fixed in `d71a83c`** (Option A close-in + no-silent-turn Guard fallback + companion `gambits.ts` close-in + `clock.totalRounds` fix). Verified by `npm.cmd test` (18 files / 90 tests) and `npm.cmd run typecheck`. MP balance tuning, separate LLM-path notes, and Android APK rebuild remain open.

---

## 1. Executive Summary

Two separate observations turned out to have different causes:

| Observation | Verdict | Cause |
|---|---|---|
| MP barely decreases / seems to refill while spamming skills | **Intentional design**, but overtuned for starter pools; amplified by bug below | Start-of-turn passive MP regen + Guard MP recovery + low skill costs (`592dfeb`) |
| "Heal → Heal → Guard" before enemies get a turn | **Real bug (fixed in `d71a83c`)** | Enemy (and companion) turns ran as **silent no-ops**: Melee combatants could not reach a Close/Far target, and `advance` clamped at Melee with no fallback action, feed line, or animation |

Button-driven combat is fully deterministic engine code (`processCurrentAndSubsequentTurns`). The LLM multi-op turn bug (Section 7) applies only to narrated/RP combat, not to this button test.

```mermaid
flowchart TD
    A[Player clicks Heal/Guard/skill] --> B[Action resolves<br/>MP deducted, cooldown set]
    B --> C[processCurrentAndSubsequentTurns]
    C --> D[advanceTurnPointer → enemy slot]
    D --> E[tickCombatantStartOfTurn:<br/>cooldowns −1, MP regen, statuses tick]
    E --> F{Enemy canReach target?}
    F -- "Melee enemy vs Far/Close target" --> G[No]
    G --> H[AI returns move advance]
    H --> I[moveCombatantBand clamps Melee at Melee]
    I --> J[beforeBand === afterBand → break]
    J --> K[No feed, no event, no animation]
    K --> L{More enemy slots?}
    L -- Yes --> D
    L -- No --> M[advanceTurnPointer wraps → round +1]
    M --> N[tickCombatantStartOfTurn: player cooldown −1, MP regen]
    N --> O[activeIndex = player → loop returns]
    O --> P[playerCanAct true again → action bar reappears instantly]
```

---

## 2. Symptom Reproduction

### 2.1 Test setup (in-memory)

- Custom sandbox world created with `createEmptyWorldDraft()` → role **Healer** → solo party `['pc_protagonist']`.
- `draft.protagonist.role = 'Healer'`, `startingNodeType = 'field'`, `startingSafeZone = false`, seed `11`.
- `START_ENCOUNTER` with 3 dynamic enemies: `{ name: 'Foe A/B/C', archetype: 'bruiser', threat: 'minion' }`.
- Turn order observed: `pc_protagonist` (Far) first, then 3 enemies (Melee).
- Enemy MP was manually lowered to `10` in-memory before the test so enemy start-of-turn ticks would be observable.

### 2.2 Observed trace

| Click | Action | Round | Active after | Player MP | New feed | Enemy bands | Enemy MP |
|---|---|---|---|---|---|---|---|
| 1 | Heal (`skill_mend`) | R1 → R2 | `pc_protagonist` | 95 → 93 (cost 6, regen +4) | only `Solo Healer casts Quick Mend...` | all `Melee` | 10 → **12** |
| 2 | Heal attempt | R2 → R2 | `pc_protagonist` | 93 → 93 | `Quick Mend is on cooldown (1t).` | all `Melee` | 12 → 12 |
| 3 | Guard | R2 → R3 | `pc_protagonist` | 93 → 95 (Guard +2 actual, capped; +4 regen) | only `raises guard (+4 DEF, -35% damage taken, +2 MP).` | all `Melee` | 12 → **14** |

Key evidence: enemy MP rose `10 → 12 → 14` during their "invisible" turns, proving:

- Their turns *did* execute in the engine.
- Their start-of-turn tick ran (MP regen, cooldown/status decrement).
- Their AI action produced **no feed line, no combat event, no damage, and no animation**.

### 2.3 Movement workaround confirms enemy AI is otherwise functional

| Action | Round | Player band after | Result |
|---|---|---|---|
| Guard at Far | R1 → R2 | Far | no enemy output |
| Advance (free move) | R2 → R2 | Close | — |
| Guard at Close | R2 → R3 | Close | no enemy output |
| Advance (free move) | R3 → R3 | Melee | — |
| Guard at Melee | R3 → R4 | Melee | **All 3 enemies act** (Heavy Strike rolls, 2 hits, player HP 125 → 107 through Guard) |

Note: `COMBAT_MOVE` is a free 1-per-turn step that does not end the turn (`gameEngine.ts:1666-1681`, reset in `combat.ts:1969-1980`), so a Far character needs **two turns** to reach Melee (Far → Close, end turn, Close → Melee).

### 2.4 Why the "Heal → Heal" part can occur

- Sandbox `skill_mend` ("Quick Mend") costs 6 MP with `cooldown: 1` (`src/data/sandboxWorld.ts:266-280`); after casting, cooldown becomes `2`, then ticks down to `1` at the start of the player's next turn, so the *same* heal is blocked on the very next click (confirmed above).
- Chaining two heals across the silent rounds is possible with two different heal skills, a 0-cooldown heal (e.g., Oakhaven's Mira `skill_mend` has `"cooldown": 0`, `src/data/mmorpg-world-pack.json:421-437`), or heal consumables. `USE_ITEM` also advances turns through the same silent enemy process (`gameEngine.ts:1707-1716`).
- Either way, this detail does not change the root cause; the primary anomaly is the silent enemy turns plus the free MP/cooldown ticks they grant.

---

## 3. Root Cause Chain (with code references)

### 3.1 Default range bands put solo non-Tanks out of melee reach

- Custom sandbox protagonist default band (`src/data/sandboxWorld.ts:572`):
  - Tank → `Melee`
  - Healer → `Far`
  - DPS/other → `Close`
- Dynamic enemy archetype default bands (`src/engine/dynamicEnemies.ts:35-94`):
  - `bruiser`, `beast`, `tank` → `Melee`
  - `skirmisher` → `Close`
  - `caster`, `support` → `Far`
- Dynamic bruisers get Melee-range skills (verified: generated `es_dyn_foe_a_smash` "Heavy Strike", range `Melee`), and dynamic enemies have no weapon equipped so `getWeaponRange` falls back to `Melee` (`src/engine/combat.ts:169-172`).

### 3.2 Range reach uses `max(actorBand, targetBand)`

- `getEffectiveRange` / `canReachBand` in `src/engine/combat.ts:152-167`:

  ```ts
  const rank = Math.max(RangeBandOrder[a], RangeBandOrder[b]);
  ...
  if (range === 'Self' || range === 'AnyAlly' || range === 'Far') return true;
  return RangeBandOrder[getEffectiveRange(actorBand, targetBand)] <= RangeBandOrder[range];
  ```

  `RangeBandOrder = { Melee: 0, Close: 1, Far: 2 }` (`src/types/game.ts:903-907`).

- Therefore a `Melee` enemy against a `Close` or `Far` target is always out of range.
- This max model is explicitly asserted in tests (`src/__tests__/combat.test.ts:28-33`):
  - `canReachBand('Melee', 'Melee', 'Close') === false`
  - `canReachBand('Close', 'Melee', 'Close') === true`
- Enemy AI duplicates the same helper (`src/engine/enemyAi.ts:27-42`).

### 3.3 Enemy AI falls back to `move advance`, but advance is a clamp no-op

- `evaluateEnemyTurn` (`src/engine/enemyAi.ts:89-242`):
  - Picks offensive skill only if `canReach(s.range, enemyBand, targetBand)` (lines 213-224).
  - Basic attack only if `canReach(weaponRange, ...)` (lines 232-234).
  - If already moved: returns `{ kind: 'guard' }` (lines 236-239).
  - Otherwise final fallback: `return { kind: 'move', direction: 'advance' };` (line 241).
- `moveCombatantBand` (`src/engine/combat.ts:1662-1697`):
  ```ts
  const order = ['Melee', 'Close', 'Far'];
  const currentIdx = order.indexOf(slot.band);
  const nextIdx = direction === 'advance' ? Math.max(0, currentIdx - 1) : Math.min(2, currentIdx + 1);
  if (nextIdx === currentIdx) return state; // ...
  ```
  An enemy already at `Melee` (index 0) advancing does `max(0, -1) = 0` → returns state unchanged. No feed, no event.

### 3.4 The turn loop silently abandons the enemy's turn

- `processCurrentAndSubsequentTurns` (`src/engine/combat.ts:1943-2340`):
  - For each active slot: reset `movedThisTurn` (1969-1980), run `tickCombatantStartOfTurn` and append its logs (1982-2025), then dispatch companion/enemy logic.
  - Enemy 2-step loop (`for (let step = 0; step < 2; step++)`, lines 2190-2335):
    - On `decision.kind === 'move'` (lines 2207-2213):
      ```ts
      const beforeBand = getSlot(next.combat, currentEnemy.id)?.band;
      next = moveCombatantBand(next, currentEnemy.id, decision.direction);
      const afterBand = next.combat ? getSlot(next.combat, currentEnemy.id)?.band : undefined;
      if (beforeBand === afterBand) break;
      continue; // Free step used; now take action!
      ```
    - Since band didn't change, it `break`s out of the enemy action loop. **No fallback Guard, no feed, no `emitCombatEvent`.**
  - The outer loop advances to the next slot; after the last enemy, `advanceTurnPointer` wraps to index 0 and increments `combat.round` (`combat.ts:1919-1937`).
  - The loop then reaches the player slot (start-of-turn tick already ran for the player), sees `tick.entity.isPlayer`, and returns (`combat.ts:2090-2093`).

### 3.5 Silent start-of-turn ticks make the "free turn" feel stronger

- `tickCombatantStartOfTurn` (`src/engine/clock.ts:126-232`):
  - Cooldowns reduce by 1 (`141-146`) — with no log.
  - Status durations tick and log only on fade/DOT/HOT (`148-186`).
  - Passive MP regen runs (`188-205`): `max(2, floor(maxMp * 0.05)) + mpRegenBonus` — **no log line**.
- So each silent enemy pass gives the player a new start-of-turn tick: cooldowns recover and MP refills, with the only visible change being the player's own next action.
- MP regen tick has no feed entry; Guard explicitly logs its MP gain (`+N MP`).

### 3.6 UI gating is not at fault

- `App.tsx:148`:
  ```ts
  const playerCanAct = Boolean(state.combat?.active && isPlayerTurn(state) && !state.pendingRoll && !isPlayingAnim);
  ```
- Action bar renders only when `playerCanAct` (`App.tsx:513`), and `isPlayingAnim` covers the queued combat animations (`useGameStore.ts:1791-1797`).
- `dispatch` updates `stateRef.current` synchronously (`useGameStore.ts:489-541`, `stateRef.current = next` line 524), so rapid clicks cannot execute twice within the same turn; each click is applied to the post-enemy-turn state.
- Because silent enemy turns emit no events, no animation queue is playing, so the action bar immediately reappears → user experiences consecutive actions "before enemies act".

---

## 4. Why Full-Party Testing Missed This

- In the default party, Garrick (Tank, `Melee`, high threat) and Rowan (`Melee`) are reachable targets for melee enemies; enemies attack them normally.
- Enemy target selection prefers threat/taunt (`getHighestThreatTarget`, `src/engine/combat.ts:285+`); initial threat seeds Tank 10 / DPS 5 / Healer 2 (`combat.ts:526-535`).
- Once all living party members are at `Close`/`Far` (e.g., solo DPS/Healer, or Tank downs), Melee enemies become permanently unable to reach anyone.
- Enemy archetypes most affected: `bruiser`, `beast`, `tank` (start `Melee`, Melee attacks); `skirmisher` can hit Close targets but once its own band reaches `Melee` and only Far targets remain, it also gets stuck. `caster`/`support` at Far can always use Far-range attacks (`canReachBand` returns `true` for `range === 'Far'`), so they are not affected.
- Player-side symmetric quirk: a Close-band player cannot melee a Melee enemy until they Advance to Melee; the UI warns `"out of Melee range — tap Advance first!"` (`gameEngine.ts:1569-1575`, `1617-1629`). That part is intentional; the bug is that enemies cannot perform the equivalent closing action.

---

## 5. MP Economy Findings (Intentional, Overtuned)

Documented in `docs/NARRATIVE_ENGINE_INTEGRATION_PLAN.md:54-56` and implemented in `592dfeb`:

| Mechanic | Formula / Value | Location |
|---|---|---|
| Max MP | `15 + int*4 + wis*4 + (level-1)*6` | `src/data/mmorpg-ruleset.json:51-57` |
| Start-of-turn regen (all combatants, in combat) | `max(2, floor(maxMp * 0.05)) + mpRegenBonus` | `src/engine/clock.ts:188-205` |
| T4 skill-tree passive | `mpRegenBonus: +2` on even paths | `src/engine/skillTree.ts:506-512` |
| T9 passive | `cooldownReduction: 1` (min 1t cooldown) | `src/engine/skillTree.ts:548-554` |
| Guard | `max(3, round(maxMp * 0.12))` MP + Guarding 2t (`+4 DEF`, −35% damage taken) | `src/engine/combat.ts:1699-1739` |
| Skill costs | Sandbox generic 4–6 MP; starter kit 5–10 MP; skill-tree actives 5/7/10/13/18 MP; Mana Tonic +28 MP | `src/data/sandboxWorld.ts`, `mmorpg-world-pack.json`, `skillTree.ts` |

Concrete starter examples:

- Solo custom Healer (default attrs int 10 / wis 10, level 1): max MP = `15 + 40 + 40 = 95`.
  - Start-of-turn regen = `floor(95 * 0.05) = 4` MP.
  - Guard = `round(95 * 0.12) = 11` MP.
  - Quick Mend costs 6 MP → a cast turn nets `−6 + 4 = −2` MP (first cast in sim: 95 → 93). Guard + next regen easily caps back to 95 (Guard at 93 gave +2 actual due to cap, then +4 regen).
- Rowan (`pc_rowan`, int 8 / wis 8, lv 1): max MP 79 → regen 3 MP/turn (5 with T4).
- Mira: max MP 115 → regen 5 MP/turn.

The intent (resource pressure softened by passive regen and Guard recovery) is documented and deliberate. It is **overtuned for starter pools**: low-cost skills are nearly neutral or positive per round, and the silent-enemy-turn bug gives free regen/cooldown rounds with no incoming damage. Fixing enemy turns will restore some of the intended pressure; additional tuning (lower regen or higher costs) is optional balance work separate from the bug.

---

## 6. Deterministic Button Combat Notes

- `COMBAT_ATTACK`, `COMBAT_SKILL`, `COMBAT_GUARD`, `USE_ITEM` all validate `isPlayerTurn` and then resolve + call `processCurrentAndSubsequentTurns` (`src/engine/gameEngine.ts:1560-1716`).
- Non-self/non-auto-hit attacks go through `requestPlayerRollOrExecute` → pending roll / auto-roll; resolving the roll calls the same subsequent-turn processor (`combat.ts:2389-2406`).
- No LLM/network code is on this path. Enemy decisions are deterministic (`evaluateEnemyTurn`, `evaluateCompanionGambit`), dice use seeded RNG (`state.rngSeed`).
- `advanceTurnPointer` minor note: `clock.totalRounds` previously incremented once per combatant slot (`combat.ts:1926`), not once per round; **fixed in `d71a83c`** so it now increments only when `round` wraps past the last slot.

---

## 7. Separate LLM-Path Findings (Not This Test)

Documented here only to keep it separate from the button-run diagnosis (updated after the 2026-12-28 audit remediation):

1. **Multi-op LLM turn = multiple turns/rounds in one envelope (resolved for combat).** Mid-battle LLM combat ops (`add_enemies`, `end_combat`, `attack`, `skill`, `guard`, `move`, `flee`, `ad_hoc_action`) were removed from default prompts and are now skipped by `APPLY_LLM_TURN`, and `Parley` input was removed from `BattleStage` so `'rpg'` battles are strictly played via deterministic controls.
2. **Fast-parser + narrator duplicate-op risk (mitigated).** Store dispatches parser ops (`useGameStore.ts`) then calls the main narrator; parser ops now roll back if the main request fails, and non-idempotent op types already applied by `intent_parser` are deduplicated out of `main_rp`'s `engine_ops` for that turn with a warning pill.
3. **LLM `adjust_mp` / `adjust_hp` clamp.** Now blocked during active combat and restricted to living present entities; each op remains clamped to ±50% of max pool (`src/engine/llmValidator.ts`).
4. **`rest` blocked in combat.** All combat-incompatible extra ops (including `rest`, `advance_time`, `grant_xp`, `complete_contract`, economy/party mutations) are now blocked during active combat.

---

## 8. Other Edge Cases Checked (Not the Primary Cause)

- **Stunned player turn skip:** `tickCombatantStartOfTurn` sets `skippedByControl` for statuses with `skipsTurn` (`clock.ts:149-154`); `processCurrentAndSubsequentTurns` hits `if (tick.skippedByControl) { ... continue; }` (`combat.ts:2059-2088`) and can skip the player's next turn, advancing an extra round in one click (verified earlier solo + stunned: Round 1 → 3 in one click). This matches the status wording (e.g., `"loses the turn"`), so it is intentional control behavior that can also look like a round jump.
- **Downed/stabilized loop:** downed combatants with stabilized death saves `continue` through the turn loop (`combat.ts:2033-2057`), bounded by the `guard < 50` loop limit; only relevant in multi-ally parties. Solo downed immediately ends in defeat/yield (`checkCombatOutcome`, `combat.ts:879-953`), so it does not apply to the user's solo test.
- **`clock.totalRounds`** incremented per slot (`combat.ts:1919-1937`) — **fixed in `d71a83c`** (now increments once per round).

---

## 9. Fix Implemented (`d71a83c`)

### Implemented changes (Option A + no-silent-turn fallback)

1. **Enemy AI (`src/engine/enemyAi.ts`):**
   - Added optional `targetId?: string` to `{ kind: 'move'; direction: 'advance' | 'retreat'; targetId?: string }`.
   - Passed `targetId: primaryTarget.id` on both advance returns (tank archetype check and final fallback).
2. **Companion Gambits (`src/engine/gambits.ts`):**
   - Added optional `targetId?: string` to `{ kind: 'advance'; targetId?: string; ruleLabel: string }` and passed it on out-of-range skill/basic-attack advances so Melee companions hit the same fix instead of silently skipping turns against Far/Close enemies.
3. **Combat Engine (`src/engine/combat.ts`):**
   - Added exported `closeInOnTarget(state, actorId, targetId)` and internal `moveOrCloseIn(state, actorId, direction, targetId)`: when an actor already at `Melee` advances toward a `Close`/`Far` target, it shifts the target one band closer (`Far → Close` or `Close → Melee`), marks only the actor's `movedThisTurn = true`, logs `${actor.name} closes in on ${target.name} (${nextBand} range).`, and emits a `move` combat event.
   - Updated both the companion turn branch and enemy 2-step loop in `processCurrentAndSubsequentTurns` to use `moveOrCloseIn` and fall back to `applyGuardAction` if neither actor nor target changed band (eliminating silent no-op turns).
   - Fixed `advanceTurnPointer` so `clock.totalRounds` increments only when `nextIdx >= len` (once per round, matching `combat.round`).
   - Kept the existing symmetric max-band model (`getEffectiveRange` / `canReachBand`) and player `COMBAT_MOVE` behavior unchanged.

### Regression tests added (`src/__tests__/dynamicCombat.test.ts`)

1. **Solo Far Healer vs. 3 Melee bruisers:** closes in to Melee in Round 1, emits `move` and `attack`/`skill` enemy events plus close-in feed text, and increments `clock.totalRounds` by 1 per real round.
2. **Solo Far Healer vs. 1 Melee bruiser:** Round 1 closes `Far → Close` + visible Guard; Round 2 closes `Close → Melee` + attack/skill.
3. **Solo Close DPS vs. 3 Melee bruisers:** closes `Close → Melee` and attacks in the same round.
4. **Companion close-in + full-party regression:** Garrick at `Melee` (taunt/wall on cooldown) closes in on a `Far` enemy instead of skipping his turn; full party vs. Melee slime keeps Garrick at `Melee` and Mira at `Far` with normal enemy attacks.
5. **Melee tank enemy vs. solo Far player:** emits visible `move` and `guard` events with non-zero feed delta.

### Verification

- `npm.cmd test`: **18 test files passed (90 tests passed)**.
- `npm.cmd run typecheck`: exited with code `0`.

### Remaining optional follow-ups (status)

- **MP & starting difficulty balancing — applied:** Passive regen tuned from `max(2, floor(maxMp*0.05))` to `max(1, floor(maxMp*0.03))`, Guard MP gain from `max(3, round(maxMp*0.12))` to `max(2, round(maxMp*0.08))`, sandbox/Oakhaven starter skill costs raised (+2 to +5 MP), dynamic `minion`/`standard` HP softened (`0.55`/`0.85`) with `standard` `statMod: -1`, and solo/duo party-size HP scaling (`0.78×`/`0.90×`) added for non-boss dynamic foes.
- **LLM-path items (Section 7):** Mid-battle LLM combat ops dropped; fast-parser + narrator rollback and duplicate-op deduplication implemented.
- **Android APK:** Rebuilt/synced via `cap:sync` + Gradle debug build (see commit log).

---

## 10. Question / Confirmation Point

The only detail I could not reproduce literally with one sandbox Healer skill is casting the *same* heal on consecutive clicks: sandbox Quick Mend has cooldown 1 and is blocked on the next click ("Quick Mend is on cooldown (1t)"), while two different heal skills / a 0-cooldown heal / consumables can chain across the silent rounds. If the user's actual test had the **Round counter not advancing** across those clicks, that would indicate a different bug and should be captured (e.g., which skill, Round number before/after each click).
