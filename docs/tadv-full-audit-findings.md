# TADV 0.3.0 Pre-Release Audit — Bug Hunt & Findings

- **Date:** 2026-12-28
- **Repository:** `C:\Users\bobar\Desktop\TADV`
- **Audit baseline:** `HEAD = d71a83c` (`fix: close in on ranged targets from Melee and prevent silent turns`)
- **Remediation status:** **All confirmed audit findings (H1–H15, M1–M14, L1–L14) and the RPG-only `BattleStage` lock-in are resolved or explicitly mitigated** (verified with `npm.cmd run typecheck`, `npm.cmd test` — 19 files / 104 tests, and `npm.cmd run build`). See Section 6 below for the exact Fixed vs. Intentional/Deferred breakdown.
- **Scope:** full read-only sweep of `src/engine`, `src/store`, `src/data`, `src/platform`, `src/components`, and types, plus targeted in-memory traces of the highest-impact paths.
- **Audit-time verification:**
  - `npm.cmd test -- --reporter=dot` → **18 files / 90 tests passed**
  - `npm.cmd run typecheck` → **passed**
- **Post-fix verification:**
  - `npm.cmd run typecheck` → **passed**
  - `npm.cmd test` → **19 files / 104 tests passed** (expanded `src/__tests__/auditFixes.test.ts` to 14 tests)
  - `npm.cmd run build` → **passed** (`tsc -b && vite build`)

> The existing untracked `docs/tadv-solo-combat-findings.md` documents the earlier solo-combat investigation and the fix that is now committed in `d71a83c`. This report covers the rest of the codebase and re-checks the committed combat paths.

---

## How to read this report

- **Confirmed** = directly visible in code and, where noted, reproduced with an in-memory trace using the real engine (no repo files changed).
- **Code-traced** = behavior is unambiguous from control flow but was not separately simulated.
- **Suspected / latent** = depends on future data, edge inputs, or a missing feature; lower confidence.
- Severity is release-oriented:
  - **Critical/High** = state corruption, combat/quest bypass, lost user data, cross-campaign corruption.
  - **Medium** = exploitable or clearly incorrect behavior with narrower impact.
  - **Low** = edge cases, UX/data hygiene, dead code, or latent maintainability issues.

---

## 1. Critical / High findings

### H1. `complete_contract` turns in any active/completed contract remotely and pays full rewards; can revive dead party members (CONFIRMED)

**Files:**
- `src/engine/llmValidator.ts:916-961`
- `src/engine/llmValidator.ts:936-946`
- `src/engine/stats.ts:211-266`
- `src/engine/quests.ts:406-449`

**What happens:**
`complete_contract` searches **all** active/completed bounties (`openList` at `llmValidator.ts:919`) and immediately:
- sets `status: 'turned_in'` and `progress = requiredCount` (`931-933`),
- adds `quest.rewardGold` (`952-955`),
- grants `quest.rewardXp` to every party member (`936-945`), with **no dead check**,
- never checks `turnInMode`, `giverNodeId`, current node, objective completion, or expiry.

`grantXp` then calls `recalculateEntityDerived(..., { fillPools: true })`, clears `downed`/`dead`, and removes the `'downed'` status on level-up (`stats.ts:258-263`). A dead party member can therefore be revived and fully healed by a remote contract completion.

**Reproduced in memory:**
- Quest had `status: 'active'`, `turnInMode: 'giver_node'`, `giverNodeId: 'node_town'`; current node was `node_field`.
- `complete_contract` changed status to `turned_in`, added gold `75 → 120`, and the dead player (`dead: true, hp: 0, xp: 95`) became `dead: false`, `hp: 145`, `level: 2`.

**Impact:** Entire contract/turn-in/location/objective system can be bypassed by the LLM; dead characters can be revived outside combat/rest rules. Because LLM ops are model-generated, a hallucinated or prompt-injected `complete_contract` can pay out any contract.

**Fix direction:** Route `complete_contract` through the same `TURN_IN_BOUNTY` validation/action path (or reject unless `status === 'completed'` and the current node passes `canTurnInHere`); skip dead party members when granting XP; never use `grantXp` fill/revive semantics as a reward side effect.

---

### H2. Level-up (`grantXp`) revives downed/dead characters and refills HP/MP; reachable mid-combat via LLM `grant_xp` and `TURN_IN_BOUNTY` (CONFIRMED)

**Files:**
- `src/engine/stats.ts:258-263`
- `src/engine/llmValidator.ts:1404-1424`
- `src/engine/gameEngine.ts:1848-1860`
- `src/engine/gameEngine.ts:1820-1871`

**What happens:**
On any level-up, `grantXp` does:
```ts
updated = recalculateEntityDerived(updated, ruleset, pack, { fillPools: true });
updated.downed = false;
updated.dead = false;
updated.statuses = updated.statuses.filter((s) => s.key !== 'downed');
```
`grant_xp` has no `next.combat?.active` guard (`llmValidator.ts:1404`). `TURN_IN_BOUNTY` also has no combat guard (`gameEngine.ts:1820`) and grants XP to every party member including dead ones (`1850-1858`).

**Reproduced in memory:**
- During active combat, player was `downed: true, hp: 0, xp: 95`; `grant_xp` `{tier:'major'}` made `downed: false`, `hp: 145/max 145`, statuses `[]`.
- `TURN_IN_BOUNTY` with a dead player (`xp: 95`) revived them to `dead: false, hp: 145, level: 2`.

**Impact:** Mid-fight free resurrection/full heal; invalidates death saves, defeat state, and combat balance.

**Fix direction:** `grantXp` should not clear life state or fill pools; level-up should preserve current HP/MP (or increase max and proportionally fill), and any revival should be an explicit combat/rest action. Guard `grant_xp`/`TURN_IN_BOUNTY`/`complete_contract` against active combat or make them non-mutating while combat is active.

---

### H3. LLM `adjust_hp` / `adjust_mp` on combat enemies mutates a shadow entity in `state.entities`, leaving `combat.enemies` unchanged (CONFIRMED)

**Files:**
- `src/engine/llmValidator.ts:732-749`
- `src/engine/llmValidator.ts:588-614`
- `src/engine/combat.ts:191-194`
- `src/engine/combat.ts:196-210`

**What happens:**
`resolveEntityByIdOrName` finds combat enemies through `getCombatant` (`llmValidator.ts:601`). But `adjust_hp`/`adjust_mp` write the result to `next.entities` unconditionally (`748`):
```ts
next = { ...next, entities: { ...next.entities, [ent.id]: updated } };
```
`setCombatant` is not used. Because `getCombatant` checks `state.entities[entityId]` **before** `state.combat.enemies[entityId]` (`combat.ts:191-194`), later lookups can see the shadow copy while combat resolution/UI still reads `state.combat.enemies`.

Additional issues in the same handler:
- no active-combat guard;
- can target any entity anywhere (party, benched companion, combat enemy, absent/dead entity);
- sets `downed` based only on HP (`746`), clearing `downed` on any positive HP change without `revivesDowned`, and never clears `dead`;
- can set an enemy’s shadow entity `downed: true` at HP 0 (enemies use `dead`).

**Reproduced in memory:**
- Combat enemy `Moss Slime` HP `89`; `adjust_hp` `{entityId: enemy.id, delta: -999}`.
- `combat.enemies[enemy.id].pools.hp` remained **89**.
- `state.entities[enemy.id]` appeared with HP **44** (delta clamped to 50% max HP).
- Applied note reported `"Moss Slime -45 HP"` even though combat state did not change.

**Impact:** LLM narrative damage/healing does not affect actual combat enemies; duplicate entity IDs create inconsistent state and can leak into persistence/UI.

**Fix direction:** Use `setCombatant` or a dedicated combat-aware update; require entity presence/team/alive checks; do not allow narrative `adjust_hp` to bypass death/revival rules or to target arbitrary/absent entities during combat.

---

### H4. Combat target/ownership validation gaps: attacks/skills can hit allies, self, or non-combatants; unowned skills allowed (CONFIRMED)

**Files:**
- `src/engine/gameEngine.ts:1560-1593` (`COMBAT_ATTACK`)
- `src/engine/gameEngine.ts:1595-1655` (`COMBAT_SKILL`)
- `src/engine/combat.ts:1061-1074` (`resolveBasicAttackWithRoll`)
- `src/engine/combat.ts:1149-1188`, `1375-1387` (`resolveSkillWithRoll`)
- `src/engine/gameEngine.ts:1718-1724` (`USE_SKILL_OOC`)

**What happens:**
1. `COMBAT_ATTACK` only checks `!actor || !target || target.dead` (`1564`) and range (`1569`). It does **not** verify the target is an enemy or is in the combat turn order. `getCombatant` returns any `state.entities[id]`, so a benched companion, ally, or self can be attacked.
2. `COMBAT_SKILL` validates team only for `single_ally` (`1610-1615`). For `single_enemy` it checks only existence/dead/range (`1617-1629`), so an offensive skill can target an ally/self/benched entity. It also accepts **any skill id** resolvable by `getSkillDef(pack, action.skillId, base.combat, actor)` without checking `actor.skillIds`/`equippedSkillIds` (`1598`).
3. `resolveBasicAttackWithRoll` has no actor alive/downed check, no team check, no range check, and no cooldown check (`1071-1073`). `resolveSkillWithRoll` similarly lacks cooldown and actor-alive checks; for `single_enemy` it builds targets from any non-dead combatant with no team check (`1382-1385`).
4. `resolveSkillWithRoll` **pays MP and sets cooldown at `1179-1188` before validating the offensive target set at `1375-1387`**; if no valid target is found it returns `next` at `1387` with MP/cooldown already spent and no feed line.
5. `USE_SKILL_OOC` checks only `skill?.canUseOutOfCombat` and then calls `resolveSkillWithRoll` (`1718-1723`). It does not check actor alive/party/team, target alive/team, cooldown, or ownership; a dead `npc_mira` can heal `pc_rowan` repeatedly. It also uses `getSkillDef(pack, action.skillId)` without an entity/combat, so unlocked skill-tree active skills are rejected here even when `canUseOutOfCombat` is true.

**Reproduced in memory:**
- `COMBAT_ATTACK` on ally `npc_garrick`: HP `191 → 174`.
- `COMBAT_SKILL` with unowned `skill_shield_bash` on ally: HP `191 → 176` (`actorOwnsShieldBash: false`).
- `COMBAT_SKILL` with unowned `skill_shield_taunt` on ally: ally gained `taunted`.
- `COMBAT_ATTACK` on a benched non-combatant `npc_benched`: HP `191 → 179`.
- `USE_SKILL_OOC` by dead `npc_mira`: target HP `10 → 62 → 114`, MP `100 → 90 → 80` on two casts (cooldown check absent; `skill_mend` has 0 cooldown, but no check exists for any skill).

**Impact:** Direct action dispatches and LLM `attack`/`skill` ops can bypass team/ownership rules; players/LLM can kill allies, heal with dead actors, or use class skills not unlocked. Unowned-skill access also undermines the skill-tree progression system.

**Fix direction:** Centralize combat target validation in `resolveBasicAttackWithRoll`/`resolveSkillWithRoll`: actor must be alive/not downed and in combat (or valid OOC party member for OOC), target must be living opposite team for offensive skills, skill must be owned/equipped for actor (except explicitly granted battle skills), check cooldown, check range for all callers, and validate before paying MP/cooldown. Make `USE_SKILL_OOC` use entity-aware `getSkillDef(pack, id, null, actor)` and validate actor/target/cooldown.

---

### H5. `ad_hoc_action` / `executeBoundedAdHocAction` lacks actor, target, alive/team, and status validation (CONFIRMED)

**Files:**
- `src/engine/llmValidator.ts:646-666`
- `src/engine/combat.ts:1938-1987`

**What happens:**
- `ad_hoc_action` accepts `op.actorId` if `getCombatant(next, op.actorId)` exists (`llmValidator.ts:648`). That includes **enemy combatants** as well as any entity, and defaults to the player otherwise.
- `executeBoundedAdHocAction` only checks `!actor || !target || !state.combat` (`combat.ts:1952`). It does not check actor alive/downed/team, target alive/dead/team, range, or whether the actor owns the action.
- It clamps damage by `actor.level * safetyBounds.maxAdHocDamagePerLevel` and status duration, but applies any known `statusKey` via `applyStatusEffect` (`1973-1979`).
- Status application is inside `if (safeDmg > 0)` (`1963-1985`), so a status-only ad-hoc action with `damage: 0` does nothing.
- It sets `downed`/`dead` flags directly (`1965-1971`) without adding the `'downed'` status for allies and without emitting combat events; dead targets can be damaged/statused.
- `llmValidator` pushes `ad_hoc_action` into `appliedNotes` even if `clampedNotes` says no active target? (The early return `No active target` still returns state; caller pushes `ad_hoc:...` unconditionally at `666`.)

**Reproduced in memory:**
- Enemy `mob_moss_slime#1` as actor targeting ally `npc_garrick` with `damage: 999`, `statusKey: 'stunned'`, `statusDuration: 99`.
- Ally HP `191 → 176`; ally statuses included `stunned`; damage clamped to 15, duration to 5; `clampedNotes` returned.

**Impact:** LLM/enemy improvisation can damage allies, apply arbitrary hard control (stun) to any target, and use enemies as actors. Combined with H4/H6 this makes narrated combat trivially exploitable.

**Fix direction:** Require actor and target to be living combatants in the active combat; enforce opposite teams for damage/debuff, allow self/ally only for explicit support actions; reject dead/downed targets unless a revive path; validate status key against allowed status list and target eligibility; emit combat events or route through normal skill/attack resolution; return a clear warning when skipped.

---

### H6. `useConsumableItem` has no user/target life or team validation; can heal enemies/dead allies and still consumes item; failed item use still advances turn (CONFIRMED)

**Files:**
- `src/engine/combat.ts:1811-1932`
- `src/engine/gameEngine.ts:1707-1716`

**What happens:**
`useConsumableItem` checks item existence and `usableInCombat`/`usableOutOfCombat`, then removes the item **before** validating user/target life/team (`combat.ts:1819-1839`):
- `getCombatant` accepts any party entity or combat enemy; dead entities are accepted.
- `eff.healHp` heals a dead target’s HP pool but leaves `dead: true` unless `revivesDowned` is set (`1854-1868`); the item is consumed.
- `eff.cleanseStatuses`/`eff.applyStatus` can target an enemy or dead entity.
- `eff.guaranteedFlee` uses `resolveFleeAttempt(next, user.id, ...)` with no user alive check.
- `eff.partyHealHp && !inCombat` returns early before `dropThreatPct`/other effects (`1843-1851`).
- In `gameEngine.ts:1707-1716`, `USE_ITEM` calls `useConsumableItem`; if the result is only a warning and combat is still active, it unconditionally calls `processCurrentAndSubsequentTurns` (`1712-1714`). A failed use (out of item, unusable in combat, invalid target) therefore **consumes the player’s turn**.

**Reproduced in memory:**
- Combat enemy at HP 10; `useConsumableItem(player, enemy.id, 'item_health_potion')` → enemy HP `10 → 45`, inventory `[]`, feed `"Rowan uses Health Potion on Moss Slime."`
- Dead ally HP 0, `dead: true`; potion → HP `35`, `dead` still `true`, inventory decremented.

**Impact:** Items can be wasted or weaponized against enemies; dead characters consume resources; invalid clicks silently skip turns.

**Fix direction:** Validate user is living party member and target is valid living/dead ally (or self/all-party as defined) before removing item; reject enemy targets; only revive when `revivesDowned`; return a result flag indicating success so `USE_ITEM` only processes turns on actual use.

---

### H7. Mid-combat party mutations via LLM `leave_party` / `recruit_companion` and UI recruiting; stale turn order and no party cap (CONFIRMED)

**Files:**
- `src/engine/llmValidator.ts:1199-1285`
- `src/engine/gameEngine.ts:926-948` (`RECRUIT_COMPANION`)
- `src/store/useGameStore.ts:1289-1356`
- `src/components/panels/PartyPanel.tsx:340-479`

**What happens:**
- `leave_party` (`llmValidator.ts:1268-1285`) removes a companion from `partyIds` with no active-combat guard. The companion remains in `combat.turnOrder` and `state.entities`, so they can still act (via `getCombatant`) while no longer being counted in party/defeat checks.
- `recruit_companion` (`1199-1267`) adds a new companion to `partyIds` with no combat guard and no party-size cap. The new companion is not added to `combat.turnOrder`; if added mid-combat, they exist in `partyIds` but have no combat slot.
- `RECRUIT_COMPANION` action (`gameEngine.ts:926-948`) blindly appends `action.entity.id` to `partyIds` without checking whether the ID already exists or whether it is already in the party, and no cap. It also doesn't validate combat.
- Store `recruitCompanion` (`useGameStore.ts:1289-1356`) can run during combat (UI `RecruitCompanion` in `PartyPanel.tsx:340-479` is not disabled when `inCombat`), and uses `stateRef.current` after an awaited LLM call (also stale-campaign issue H8).
- `PartyPanel` benches companions only when `!inCombat` (`117-126`), but the recruit form remains active.

**Reproduced in memory (during active combat):**
- `leave_party` `npc_garrick`: `partyIds` `['pc_rowan','npc_garrick','npc_mira'] → ['pc_rowan','npc_mira']`; `combat.turnOrder` still contained `npc_garrick`.
- `recruit_companion` `New Ally`: `partyIds` gained `npc_rec_11`; `combat.turnOrder` did **not** contain the new ally.

**Impact:** Stale/ghost combatants, invalid turn order, party cap bypass, and possible state divergence between `partyIds` and `turnOrder`. A player can also use recruiting mid-combat to add a fresh healer/tank.

**Fix direction:** Reject `leave_party`/`recruit_companion`/`RECRUIT_COMPANION` while `combat?.active` (and reject `RECRUIT_COMPANION` with duplicate/invalid IDs); enforce a maximum party size in both engine and UI; if mid-combat roster changes are ever allowed, update turn order and combatant state atomically.

---

### H8. Async LLM actions have no campaign-staleness/cancellation guards; responses can mutate a different campaign (CONFIRMED CODE-TRACED)

**Files:**
- `src/store/useGameStore.ts:543-803` (`sendLlmTurn`)
- `src/store/useGameStore.ts:1022-1126` (`expandUnchartedExit`)
- `src/store/useGameStore.ts:1128-1182` (`advanceStoryArc`)
- `src/store/useGameStore.ts:1184-1241` (`generateArcHook`)
- `src/store/useGameStore.ts:1243-1287` (`generateLocalContracts`)
- `src/store/useGameStore.ts:1289-1356` (`recruitCompanion`)
- `src/store/useGameStore.ts:1358-1400` (`personalizeSkillTreeAi`)
- `src/store/useGameStore.ts:1402-1462` (`generateCompactionDraft`/`confirmCompaction`)
- `src/store/useGameStore.ts:254-290` (`clearTransientCampaignState`/`activateCampaign`)

**What happens:**
None of these async callbacks capture a campaign-transition token or verify that `stateRef.current.campaignId` still equals the campaign at request start after an `await`. `activateCampaign` / `switchCampaign` / `returnToLanding` only clear transient UI state; they do not cancel in-flight promises. Examples:
- `sendLlmTurn`: after parser/main/voice-isolation awaits, it dispatches `APPLY_LLM_TURN` into whatever `stateRef.current` is at that moment (`791-797`); `liveRuleset`/`livePack` are captured early (`575-576`) and can also be stale.
- `expandUnchartedExit`: captures `pending`, `fromNode`, `livePack` before the LLM await, then dispatches `COMMIT_EXPANDED_NODE` unconditionally (`1115-1120`) into the current campaign; can insert old-world node into new campaign.
- `advanceStoryArc`: dispatches `ADVANCE_STORY_ARC` with an `arcId` from the old campaign after await; `gameEngine` still appends feed and counts a turn even when no matching arc exists (`gameEngine.ts:792-820`).
- `generateArcHook` / `generateLocalContracts`: dispatch `CREATE_STORY_ARC` / `ADD_CONTRACTS` into the current campaign after await.
- `recruitCompanion`: builds the entity using `stateRef.current` after await and dispatches into whatever campaign is active.
- `personalizeSkillTreeAi`: captures `entityId` (often `pc_protagonist`) and base tree before await, then dispatches `SET_SKILL_TREE` after await; `pc_protagonist` exists in every campaign, so an old-world skill tree can overwrite the new campaign’s protagonist tree.
- `generateCompactionDraft` / `confirmCompaction`: draft built against one campaign/feed can be confirmed into another; no feed-length or campaign check.
- `clearTransientCampaignState` sets `llmBusy(false)` while the underlying request continues, allowing another request to start and race.

**Impact:** High risk of cross-campaign corruption or confusing state when the user switches worlds/returns home/creates a new world while an LLM call is in flight. With slow reasoning models this window can be tens of seconds.

**Fix direction:** Introduce a campaign transition generation/token (or AbortController) checked before every dispatch/state mutation after each await; compare `stateRef.current.campaignId` and active campaign id; abort/ignore stale results and avoid setting `llmBusy` false for another request’s completion. Guard `confirmCompaction` with draft campaign ID and feed length.

---

### H9. `APPLY_LLM_TURN` executes before the pending-roll guard and can mutate state while a roll card is open (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/gameEngine.ts:1066-1262` (`APPLY_LLM_TURN`)
- `src/engine/gameEngine.ts:1264-1269` (pending-roll guard)
- `src/engine/llmValidator.ts:617-1426` (`applyValidatedEnvelopeExtras`)

**What happens:**
The pending-roll guard at `gameEngine.ts:1266-1269` only applies to the `switch` below it. All top-level `if` handlers before it — including `APPLY_LLM_TURN` (`1066`), `DISCOVER_LOCATION` (`687`), `COMMIT_EXPANDED_NODE` (`723`), `CREATE_STORY_ARC`, `ADVANCE_STORY_ARC`, `APPLY_COMPACTION`, `GOD_MODE_PATCH`, etc. — run even when `state.pendingRoll` is set.

`APPLY_LLM_TURN` also executes `applyValidatedEnvelopeExtras` with no check for `next.pendingRoll`, active combat, or whose turn it is. A slow LLM response arriving while the player is looking at a roll card can apply ops (including `adjust_hp`, `grant_xp`, `leave_party`, `apply_status`, `advance_time`, etc.) on top of the pending-roll state. Then resolving the roll applies its purpose against a mutated state.

**Impact:** Roll-card decisions can be invalidated; combat can be altered while the player is supposed to be rolling; two async responses can interleave.

**Fix direction:** Move `APPLY_LLM_TURN` (and other world-mutating top-level handlers) behind the pending-roll guard, or explicitly reject/queue LLM ops while `pendingRoll` is set. Add explicit combat/turn guards inside `applyValidatedEnvelopeExtras` for each op category.

---

### H10. `resetCurrentCampaign` is incomplete for custom/sandbox worlds (CONFIRMED CODE-TRACED)

**Files:**
- `src/store/useGameStore.ts:1556-1617`
- `src/components/campaign/CampaignScreens.tsx:466-476`

**What happens:**
For custom/sandbox worlds (`current.worldConfig || current.worldPackId === 'sandbox_v1'`), the reset builds `next = { ...current, ... }` (`1587-1603`) and only overrides:
- `turnCount`, `currentNodeId`, `visitedNodeIds`, `dialogueFlags`, `clock`, `entities` (level/xp/cooldowns/statuses/downed/dead/deathSaves/memoryNotes recalculated), `combat`, `pendingRoll`, `chapterSummaries`, `dynamicNodes`, `resolvedExitTargets`, `storyArcs`, `feed`, `previousState`.

It **does not reset**:
- `currencies` (gold/currency remains),
- `inventory`, `shopStock`, `bounties`, `dynamicItems`,
- `nodeGatherReadyDay`, `nodeChestLooted`, `ambientNpcState`,
- `storyClocks`, `storyDirector` (pending nudge/tension/turn counters),
- `campaignUsage`,
- `partyIds` / `benchedCompanionIds` (recruited companions remain; party roster unchanged),
- `dynamicNodes` mutations on the start node (e.g., shops/NPCs/exits added by `register_shop`/`spawn_npc`/`discover_location` are preserved if they mutated the start node),
- entity build state: `baseAttributes`, `unspentStatPoints`, `unspentSkillPoints`, `equipment`, `skillIds`, `equippedSkillIds`, `skillTree`, `gambits`, `affinity`, `customFields`, `profile` are all preserved because the spread `...ent` is retained and only selected fields are overwritten.
- `nextIdCounter`, `lastBattleReport`, `nodeBackgroundOverrides`/`portraitOverrides` (some may be intentionally preserved).

The UI confirmation text says restart “Resets Day, Turn, HP/MP, and story log back to your World’s starting scene while keeping your custom world rules, codex, and protagonist.” It does not mention retaining gold, inventory, contracts, recruited companions, level-up build, or shop/chest/gather progress; those remain. Also, for legacy worlds, `createInitialGameState` is used, which resets to the bundled pack rather than the live pack/ruleset.

**Impact:** “Restart World” does not actually restart a custom world; players keep most progression/economy/party state, and the start node can retain dynamically added content. This is a data-integrity/UX bug likely to be noticed at release.

**Fix direction:** Build a canonical fresh state from the original world draft/config (store draft/config in campaign metadata or reconstruct from `worldConfig` + start node), explicitly reset all progression fields, and preserve only declared things (world rules, codex, protagonist identity/profile, custom portraits/backgrounds if desired). Add tests asserting all progress fields reset.

---

### H11. Opening “Create New World” immediately overwrites an unfinished saved draft in localStorage (CONFIRMED CODE-TRACED)

**Files:**
- `src/components/campaign/WorldCreationStudio.tsx:50-64`, `154-156`, `185-191`
- `src/components/campaign/CampaignScreens.tsx:166-175`

**What happens:**
`WorldCreationStudio` initializes `draft` to `resumeDraft ? loadSavedWorldDraft() : createEmptyWorldDraft()` (`154-156`). A `useEffect` immediately writes `JSON.stringify(draft)` to `DRAFT_STORAGE_KEY` whenever `draft` changes, including on initial mount (`185-191`). Therefore, when a saved draft exists and the user clicks **Create New World** (`resumeDraft === false`), the mount effect writes the empty draft over the saved draft. `hasSavedWorldDraft()` will then return false (unless the empty draft has some content) and the draft is lost without confirmation.

**Impact:** User data loss: unfinished world drafts are destroyed by the “new world” action, and even cancelling the studio does not restore them because the saved draft was already overwritten.

**Fix direction:** Only persist drafts after the user has modified the draft, or keep separate storage keys for “new draft” vs “saved draft”; do not overwrite an existing draft on mount. Prompt/confirm before starting a new draft if one exists.

---

### H12. LLM extra ops lack combat/entity guards; `register_shop` stock is wiped at dawn and has unbounded stat modifiers (CONFIRMED)

**Files:**
- `src/engine/llmValidator.ts:617-1426` (op loop)
- `src/engine/llmValidator.ts:1118-1167` (`register_shop`)
- `src/engine/clock.ts:36-42`, `93-108` (`restockShops` on dawn)
- `src/engine/llmValidator.ts:1311-1346` (`apply_status` / `clear_status`)
- `src/engine/llmValidator.ts:1091-1117` (`equip_item`)
- `src/engine/llmValidator.ts:1357-1362` (`advance_time`)
- `src/engine/llmValidator.ts:1199-1285` (party ops)

**What happens:**
- `advance_time` (`1357-1362`) has no active-combat guard; it clamps minutes to 5..1440 but still advances the clock during combat. `advanceClockMinutes` skips status/cooldown ticking during combat (`clock.ts:72`), but still applies clock changes and dawn refresh: `restockShops(pack)` and `expireOverdueContracts` run at `clock.ts:97-107`. This can expire active contracts and reset shop stock mid-combat.
- `apply_status` (`1311-1328`) and `clear_status` (`1329-1346`) resolve any entity or combat enemy via `resolveEntityByIdOrName`, with no alive/dead/combat/presence check. Dead characters can receive `blessed`/etc.; absent/benched entities can be mutated.
- `equip_item` (`1091-1117`) resolves combat enemies via `resolveEntityByIdOrName`; if it targets a combat enemy, it writes `equipItemOnEntity` result to `next.entities` (`1112-1115`), creating the same shadow-entity bug as H3; no combat guard.
- `register_shop` (`1118-1167`) creates `stock` only in `state.shopStock[curNode.id]`; it never updates `pack.shops`. On the next 06:00 dawn reset, `restockShops(pack)` rebuilds `shopStock` solely from `pack.shops` (`clock.ts:36-42`), wiping the dynamically registered shop’s stock. Also `spec.statModifiers` is copied unclamped (`1149`), unlike `grant_item` which clamps to `[-5, 20]` (`1030-1033`); an LLM can sell an item with arbitrarily large `atk`/`max_hp`/etc.
- `spawn_npc` (`1168-1198`) mutates the current dynamic node via `upsertDynamicNode`; if current node is a base pack node, it adds a shadow copy to `dynamicNodes`; no combat guard.
- `start_story_arc` / `advance_story_arc` / `create_contract` / `progress_contract` / `complete_contract` / `grant_xp` have no combat guard and can be applied mid-combat.
- `rest` is the only op with an explicit combat guard (`1364-1367`).

**Impact:** LLM ops can mutate combat/economy/shop state mid-combat; dynamic shop stock disappears at dawn; LLM can create unbalanced items via unbounded stat modifiers. Dead/absent entities can be mutated.

**Fix direction:** Centralize combat/turn guards for all mutating ops; reject or queue combat-incompatible ops while `combat.active`; validate entity presence/alive/team; clamp `register_shop` stat modifiers like `grant_item`; persist dynamic shop definitions/stock in state (or merge `state.shopStock` on restock) so dawn does not wipe registered shops.

---

### H13. `sendLlmTurn` mutates state before network success; fast-parser ops persist if main RP fails; no request mutex; aftermath report cleared before LLM (CONFIRMED CODE-TRACED)

**Files:**
- `src/store/useGameStore.ts:543-803`
- `src/store/useGameStore.ts:1783-1789`
- `src/engine/gameEngine.ts:1272-1305`

**What happens:**
- `sendLlmTurn` dispatches `SEND_FREEFORM_MESSAGE` before calling the LLM (`567-570`). If the main request fails, the player echo remains in the feed and is persisted.
- If `dedicatedFastParserFirst` is enabled, parser ops are applied via `APPLY_LLM_TURN` before the main RP request (`579-620`). If the main request then fails, the parser ops persist and are already baked into the main prompt; the failure card only lets you retry or undo once. Undo restores the state before parser ops (player echo remains) rather than the pre-send state.
- There is no `llmBusy`/in-flight guard inside `sendLlmTurn`; UI disables composer during `llmBusy`, but other callers (`BattleStage` parley, `narrateBattleAftermath`, retry, tests) can start concurrent turns. `setLlmBusy(false)` in each `finally` can clear busy while another call is still active.
- `narrateBattleAftermath` reads `lastBattleReport`, dispatches `CLEAR_BATTLE_REPORT` **before** `sendLlmTurn` (`1783-1789`). If the request fails or is dismissed, the report is gone from state/UI (though it is embedded in the failure prompt for retry).

**Impact:** Failed calls still alter feed/state; concurrent calls can interleave; aftermath data lost on failure.

**Fix direction:** Keep the player echo pending until request succeeds (or mark it failed/remove on failure), apply fast-parser ops only after main success or roll back atomically, add a single-flight/request-id guard, and clear `lastBattleReport` only after successful application/continue.

---

### H14. Combat correctness cluster: death-save status, non-lethal revival of dead, loot/gold skip, dynamic kill IDs, unsorted reinforcements (CONFIRMED)

**Files:**
- `src/engine/combat.ts:1497-1555` (`resolveDeathSave`)
- `src/engine/combat.ts:671-737` (`endCombatEarly`)
- `src/engine/combat.ts:739-877` (`resolveVictory`)
- `src/engine/combat.ts:599-668` (`addEnemiesToEncounter`)
- `src/engine/dynamicEnemies.ts:383-521`
- `src/engine/combat.ts:251-253` (`getCombatant` etc.)

**Findings:**
1. **Failed death save leaves `'downed'` status:** `resolveDeathSave` sets `dead = true, downed = false` when failures reach threshold (`1539-1542`), but `statuses` is only filtered in the crit branch (`1521-1527`); the final entity keeps `{ key: 'downed', ... }` while `dead: true` and `downed: false` (`1548-1555`). Reproduced with seed 7: `{dead: true, downed: false, statuses: ['downed']}`.
2. **`endCombatEarly` revives dead party members:** for `yielded`/`parley`, `if (ent.downed || ent.pools.hp <= 0)` sets `dead: false`, `downed: false`, and HP at least 1 (`686-694`). Reproduced: dead `npc_garrick` became `dead: false, hp: 1`. This contradicts lethal stakes/defeat semantics and can be triggered by `END_COMBAT` action/LLM `end_combat`.
3. **Victory gold reward skipped when `lootTableId` is set:** `resolveVictory` uses `if (enemy.lootTableId) { ... } else if (enemy.goldReward ...)` (`768-784`). If an enemy has `lootTableId` that is missing from `pack.lootTables`, or a table with zero gold, `goldReward` is never added. Reproduced: enemy with `lootTableId: 'missing_table', goldReward: 500`; combat ended, gold stayed `75`, report `goldGained: 0`.
4. **Dynamic enemy kill template ID mismatch:** `resolveVictory` derives `templateId = enemy.id.split('#')[0]` (`752`). Pack mobs get `mob_x#1` → `mob_x`, but dynamic enemies built by `buildDynamicEnemies` get IDs like `dyn_<slug>#1` (`dynamicEnemies.ts:414,428`); contracts using `onMobKilled` with a mob/entity target ID will not match. The separate `onEnemyKeywordKilled` hook may catch name keywords, but exact `onMobKilled` contracts silently fail for dynamic enemies.
5. **Reinforcements appended unsorted:** `addEnemiesToEncounter` pushes new slots to `nextTurnOrder` (`612,619-626`) instead of re-sorting by initiative/dex/id like `startEncounter` (`517-523`). New enemies always act after existing slots regardless of initiative.
6. **Downed allies included in turn order at combat start:** `startEncounter` skips `dead` but not `downed` (`483-485`); they enter turn order and rely on death-save handling; likely intentional but worth noting for solo/party edge cases.
7. **`requestPlayerRollOrExecute` ignores requested `advantageMode` when `autoRoll` is true:** `combat.ts:2431-2440` passes `'normal'` instead of `request.advantageMode`. Current callers mostly pass `'normal'`, but this is a latent bug for any auto-rolled advantage/disadvantage request.

**Impact:** Inconsistent death state, non-lethal semantics leaking into lethal combat, missing rewards, broken kill contracts, initiative fairness issues.

**Fix direction:** Filter `'downed'` on death; make `endCombatEarly` only revive `downed` (not `dead`) or gate on `stakes === 'non_lethal'`; always add `goldReward` or fallback when loot table missing; store/use `templateId` on enemy entities; re-sort turn order or insert by initiative; pass `request.advantageMode` in auto-roll path.

---

### H15. `USE_SKILL_OOC` dead actor/cooldown/ownership/team gaps and skill-tree OOC skills unreachable (CONFIRMED)

**Files:**
- `src/engine/gameEngine.ts:1718-1724`
- `src/engine/combat.ts:1149-1188`
- `src/engine/combat.ts:179-189`
- `src/engine/skillTree.ts:644-654`
- `src/components/panels/PartyPanel.tsx:60-71`, `86-88`, `218-231`

**What happens:**
- `USE_SKILL_OOC` checks `getSkillDef(pack, action.skillId)` and `skill.canUseOutOfCombat`, then calls `resolveSkillWithRoll`. It does not validate:
  - `actorId` exists in party / alive / not dead / not downed;
  - `targetId` exists / is alive / is ally / not dead;
  - `actor.cooldowns[skill.id]` is 0 (the only cooldown check for OOC is absent; `resolveSkillWithRoll` itself never checks cooldown);
  - actor owns the skill (any pack skill with `canUseOutOfCombat` is accepted);
  - range (irrelevant OOC for `AnyAlly` heals, but still).
- `resolveSkillWithRoll` pays MP and sets cooldown before validating `single_ally`? For single_ally it validates team before paying (`1172-1177`), so dead target is rejected; but dead **actor** still casts and pays MP.
- Skill-tree active skills with `canUseOutOfCombat: true` (e.g., tree heal tiers) are not found by `getSkillDef(pack, skillId)` in `USE_SKILL_OOC` or in `PartyPanel`’s out-of-combat list (`getSkillDef(pack, skillId)` without entity/combat), even though `getTreeSkillDef` can resolve them and `unlockSkillNode` adds them to `skillIds` (`skillTree.ts:745-748`). So they appear missing from OOC UI and are rejected by the action.
- `PartyPanel.lowestHealthPartyMemberId` (`60-71`) sorts all party members including dead/downed; a dead ally with hp 0 is selected as default OOC target, causing rejected/failed casts that still increment turn count via `withSnapshot` warning.

**Reproduced in memory:**
- Dead `npc_mira` cast `skill_mend` on `pc_rowan` twice: target HP `10 → 62 → 114`, actor MP `100 → 90 → 80`; no cooldown rejection (cooldown set to 0 for mend, but code path lacks check for any skill).

**Impact:** Dead characters can heal/buff; OOC heals can ignore cooldowns/ownership; tree heal skills unusable out of combat; dead-target UX wastes turns.

**Fix direction:** Validate actor/target alive/party/ally, use entity-aware `getSkillDef(pack, id, null, actor)` and ownership/cooldown checks, reject dead/downed actors; make OOC target selector exclude dead (and prefer downed/revivable only when skill can revive); return warning without `withSnapshot` turn increment on rejected OOC casts.

---

## 2. Medium findings

### M1. Mid-combat build/economy/management actions are not gated (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/gameEngine.ts:530-674` (top-level stat/skill/entity handlers)
- `src/engine/gameEngine.ts:1015-1050` (`GOD_MODE_PATCH`)
- `src/engine/gameEngine.ts:1707-1957` (switch cases)
- `src/components/panels/InventoryPanel.tsx:79-105`
- `src/components/panels/PartyPanel.tsx:148-166`, `340-479`
- `src/components/panels/SkillTreePanel.tsx:176-182`, `346-408`
- `src/components/BackupsPanel.tsx:246-273`
- `src/components/panels/JournalPanel.tsx:894-928`

**What happens:**
Many actions mutate character/party/economy state while `combat?.active`:
- `EQUIP_ITEM`, `UNEQUIP_SLOT`, `BUY_ITEM`, `SELL_ITEM`, `CRAFT_RECIPE`, `ACCEPT_BOUNTY`, `TURN_IN_BOUNTY` (switch cases 1726-1871) have no combat guard. `InventoryPanel` hides Equip/Sell during combat (`79,83`) but **Buy** and **Craft** buttons are not disabled (`100,105`); `JournalPanel` Turn In/Accept are not disabled.
- `ALLOCATE_STAT_POINTS`, `AUTO_ALLOCATE_STATS`, `UNLOCK_SKILL_NODE`, `EQUIP_SKILL`, `UNEQUIP_SKILL`, `REORDER_EQUIPPED_SKILL`, `RESPEC_SKILL_TREE`, `SET_SKILL_TREE`, `SET_ENTITY_BUILD_MODE`, `SET_ENTITY_FIELD`, `SET_ENTITY_PROFILE` are top-level handlers before the pending-roll/combat checks. UI panels for character/party/skill tree remain usable during combat (drawer is available; no disabled flags for these controls).
- `GOD_MODE_PATCH` (`1015-1050`) has no combat guard: `healPartyFull` clears statuses/cooldowns and revives dead/downed mid-combat; `advanceHours` advances the clock mid-combat. `BackupsPanel` exposes these buttons without disabling in combat (`246-273`).
- `TOGGLE_GAMBIT`/`MOVE_GAMBIT` mutate gambits mid-combat (not necessarily harmful, but inconsistent).

**Impact:** Players/LLM can swap gear, buy/craft, allocate stats, respec/unlock skills, turn in contracts (with H2 revive bug), or full-heal via God Mode mid-combat, trivializing fights and creating state inconsistencies (equipment recalculated without fillPools preserves current HP, etc.).

**Fix direction:** Decide which actions are legal in combat and enforce centrally in the engine (not just UI). At minimum block equipment/economy/build/god-mode mutations during active combat and hide/disable corresponding UI controls; if allowing stat allocation mid-combat, document and test.

---

### M2. LLM validator ops accept targets anywhere / dead entities and permissive contract/clock mutations (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/llmValidator.ts:600-614`, `588-599`
- `src/engine/llmValidator.ts:879-961` (`progress_contract`/`complete_contract`)
- `src/engine/llmValidator.ts:1311-1346` (`apply_status`/`clear_status`)
- `src/engine/llmValidator.ts:750-830` (`start_story_arc`/`advance_story_arc`)
- `src/engine/llmValidator.ts:962-1018` (`start_clock`/`tick_clock`)
- `src/engine/llmValidator.ts:1118-1198` (`register_shop`/`spawn_npc`)
- `src/engine/llmValidator.ts:600-614` (`resolveEntityByIdOrName`)

**What happens:**
- `resolveEntityByIdOrName` resolves any entity in `state.entities` anywhere (not just present/active party), plus combat enemies by name/id. `apply_status`/`clear_status`/`equip_item`/`adjust_hp`/`adjust_mp` use it without presence/combat/life checks. Reproduced: dead `npc_garrick` received `blessed`.
- `progress_contract` (`879-915`) advances any active contract by `1..10` or `complete: true`, with no objective/event validation; `complete_contract` is covered in H1.
- `advance_story_arc` (`782-830`) matches an arc by id/title or defaults to the first active arc, even if `arcId` refers to a completed arc; it can complete/advance arcs without the requested stage resolution.
- `start_clock`/`tick_clock` (`962-1018`) can tick completed clocks backward (`delta` negative), and `tick_clock` clamps delta to `-2..3` in the applier while normalizer allows `-4..4` (see M5).
- `start_story_arc` deadline/expiry validated by schema; direct `CREATE_STORY_ARC` action has no min clamp (`gameEngine.ts:775`).
- `applyValidatedEnvelopeExtras` computes `presentIds` once before the op loop (`563-566`); entities spawned/recruited later in the same envelope are not in `presentIds` for `grant_affinity`/`add_npc_memory`/`set_mood` (ordering-dependent).

**Impact:** Narrative ops can mutate absent/dead characters; contracts/arcs/clocks can be skipped or manipulated; ordering-dependent validation.

**Fix direction:** Add explicit op-level validation helpers for presence, life, team, and combat; require contract completion via normal turn-in rules; require story arc transition validation; recompute presence set per op; reject clock ticks on completed clocks unless explicit reset.

---

### M3. World Builder `mergeWorldPatchIntoDraft` mode semantics are inconsistent (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/worldBuilder.ts:664-812`
- `src/store/useGameStore.ts:927-932`

**What happens:**
- `overwrite_present` is passed for “Organize Lore Dump”; `fill_empty` for “Autocomplete Idea.”
- **Lore entries:** In `overwrite_present`, incoming lore includes all entries regardless of existing titles (`695`), but if existing lore is non-empty it **appends** incoming entries instead of replacing (`705`). Result: duplicates of existing titles and no actual overwrite.
- **Races/classes/people/exits:** All four blocks always filter out existing names (`710-713`, `726-729`, `743-746`, `764-767`) even in `overwrite_present`; existing definitions are never updated/replaced, only new names added.
- **Mechanics:** `patch.mechanics` is applied unconditionally (`781-808`) even in `fill_empty`, so autocomplete can overwrite the user’s existing custom preset/currency/labels/stats. `attributeLabels` is also merged unconditionally.
- **Summary:** `summary` pushes `'Mechanics'` whenever `patch.mechanics` exists, even if no field changed.

**Impact:** AI “organize” can duplicate lore and fail to replace races/classes/people; AI “autocomplete” can overwrite custom mechanics; summary claims changes that may not have occurred.

**Fix direction:** Implement one explicit merge policy per collection for both modes: overwrite mode replaces collections (or replaces matching entries and keeps unmatched), fill-empty mode only fills blanks; do not overwrite mechanics in fill-empty; only summarize actual changes.

---

### M4. Clock status ticking ignores `tickType` and never applies DOT/HOT out of combat; only active party ticks (CONFIRMED)

**Files:**
- `src/engine/clock.ts:44-121`, `70-91`
- `src/engine/clock.ts:126-231`
- `src/engine/clock.ts:149-186`
- `src/data/mmorpg-ruleset.json` status defs (`tickType: "round"`)

**What happens:**
- `advanceClockMinutes` only ticks when `!state.combat?.active && safeMinutes >= 10` (`72`), using `roundEquiv = floor(safeMinutes / 10)` (`73`). It decrements `st.remaining` for **all** statuses except `'downed'` (`82-84`), ignoring `st.tickType` (e.g., future `'minute'` statuses would still be ticked per 10 minutes), and it never applies `damagePerTickFormula` or `healPerTickFormula`. Reproduced: poisoned party member (`remaining: 2`, hp 50) after 60 minutes → statuses `[]`, HP still `50`.
- Only `state.partyIds` are ticked (`74`); benched companions are not.
- `tickCombatantStartOfTurn` also treats every status as one round per turn (`148-186`) regardless of `tickType`, and preserves `'downed'` indefinitely with remaining 99.

**Impact:** DOTs/HOTs vanish out of combat without damage/healing; durations are time-scale dependent on 10-minute chunks; benched companions never recover/expire statuses; custom/future tick types would be mishandled.

**Fix direction:** Respect `tickType` (minute vs round vs hour), apply DOT/HOT formulas during time advancement (with death/downed handling), tick benched/known entities as appropriate, and define how combat rounds map to out-of-combat time.

---

### M5. `llmOpNormalizer` loses `grant_xp` amount for numeric/unknown tiers, only converts hours for time, and clamps inconsistently (CONFIRMED)

**Files:**
- `src/engine/llmOpNormalizer.ts:1385-1396`, `1538-1570`
- `src/engine/llmValidator.ts:352-356`, `986-1018`
- `src/engine/llmValidator.ts:1404-1408`

**What happens:**
- `grant_xp` normalizer (`1558-1570`): if `tier` is a string not in `XP_TIER_ALIASES`, it deletes `tier`; if `tier` is numeric, it deletes `tier` and only derives from `amount`/`xp`. If the model sends `{op:'grant_xp', tier: 2}` with no `amount`/`xp`, tier is dropped and Zod default `minor` applies (30 * avg level), losing the intended amount. Reproduced: `{op:'grant_xp', tier: 2}` normalizes to `{op:'grant_xp', tier:'minor'}`. Also `grant_xp` schema has no `amount`/`xp` fields; even if normalizer derives tier from `amount`, the amount is only bucketed to minor/moderate/major, not preserved.
- `advance_time` (`1538-1543`) converts `hours` only when `minutes`/`amount`/`delta` absent; it does not handle `days`/`seconds`; schema requires `minutes` (`350`), so such ops are dropped.
- `tick_clock` normalizer clamps delta to `-4..4` (`1390-1395`); validator accepts any int (`257`); applier clamps to `-2..3` (`llmValidator.ts:1005`). Normalizer can therefore pass a value that silently changes at application.
- `OP_NAME_ALIASES` maps many distinct verbs to mutating ops (`finish_contract`/`turn_in_contract` -> `complete_contract`, `add_item` -> `grant_item`, `consume_item` -> `remove_item`, `wait`/`pass_time` -> `advance_time`, etc.) with no disambiguation; this increases the surface for H1/H12.

**Impact:** XP rewards may be wrong/lost; time/clock ops may be dropped or clamped unexpectedly; aliasing makes permissive mutations easier to trigger.

**Fix direction:** Preserve explicit `amount`/`xp` fields in `grant_xp` schema (clamped), or reject numeric tiers; support days/hours/minutes consistently and validate/clamp once; align normalizer/validator/applier bounds; consider stricter alias mapping or warnings for ambiguous aliases.

---

### M6. Gemini Native model listing uses wrong auth header and returns `models/`-prefixed IDs (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/llmClient.ts:931-956`
- `src/engine/llmClient.ts:375-380`
- `src/engine/llmClient.ts:1002-1030`
- `src/components/LlmSettingsPanels.tsx:196-207`

**What happens:**
- `callLlmChatCompletion` correctly sends Gemini native requests with `x-goog-api-key` (`375-380`).
- `fetchAvailableModels` always sets `headers.Authorization = Bearer ...` (`954-956`) regardless of profile protocol; it does not accept/read `customOai.apiProtocol` in its type or logic. For a Gemini native profile, `/models` requests will be unauthorized.
- Even with auth fixed, Gemini’s `/models` response entries use `name: "models/gemini-..."` and `displayName`, not `id`/`context_length`; `fetchAvailableModels` takes `rec.name` as `id` (`1012`) and `context_length`/`max_context_length` (`1015`), so the picker would store `models/...` as the model ID (then URL-encode it into `.../models/models%2F...`), and context length would be missing.
- Base URL normalization for `:generateContent` strips to `/v1`, then appends `/models`; check whether target Gemini deployment expects `/v1beta/models` (some keys only support v1beta).

**Impact:** “Fetch Models” fails for Gemini native profiles even though chat works; manual model entry still works if user knows exact ID, but live model picker is broken.

**Fix direction:** Pass full profile/protocol into `fetchAvailableModels`; send `x-goog-api-key` for Gemini native; strip `models/` prefix from Gemini IDs, use `displayName`, read `inputTokenLimit`/`outputTokenLimit`; use the protocol-appropriate `/models` endpoint.

---

### M7. Alternating-history prompt mode duplicates the current player message; conversation role classification only treats player speech as `user` (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/promptBuilder.ts:476-503`
- `src/engine/promptBuilder.ts:735-821`
- `src/engine/promptBuilder.ts:926-959`

**What happens:**
- `buildConversationTurns` classifies only feed entries with `kind === 'speech'` and a speaker entity where `isPlayer` is true as `user`; everything else (narration, dice, combat, quests) is `assistant`. Player-authored freeform messages are appended as player speech by `SEND_FREEFORM_MESSAGE`, so current flow is okay, but any player-authored narration/action feed entries (e.g., if added later or from other paths) would replay as assistant. Marked as latent/design risk.
- In `alternatingHistory` mode (`semi_strict`/`strict`), the history block pops the last `user` turn into `pendingUserText` and pushes it as a user message (`770-819`), while `vars.history_recent` is cleared but `vars.player_input` is still populated from `userMessage` (`726`). The default `blk_volatile_tail` block still renders `PLAYER INPUT:\n{{player_input}}` (`194-218`). Since `sendLlmTurn` echoes the current player message into the feed before building the prompt, the current player message appears twice: once as the popped `pendingUserText` user turn, and again in the volatile tail’s `PLAYER INPUT`. For roll-result/retry paths where the echo is skipped, the duplicate behavior differs (no popped user turn), making prompt shape inconsistent.

**Impact:** Extra tokens and potential model confusion; player input duplication can distort strict alternating turn semantics and cache-prefix behavior.

**Fix direction:** When emitting `pendingUserText`, clear/suppress `player_input` in the volatile tail (or don’t include player_input there in alternating mode); ensure current input is emitted exactly once. If player-authored narration is ever added, classify by author metadata rather than only speech kind.

---

### M8. Compaction/async flow lacks stale guards; `autoCompactEnabled` is a dead setting (CONFIRMED CODE-TRACED)

**Files:**
- `src/store/useGameStore.ts:1402-1462`
- `src/engine/gameEngine.ts:950-1013`
- `src/components/LlmSettingsPanels.tsx:1555-1612`
- `src/data/llmDefaults.ts:387-388`

**What happens:**
- `generateCompactionDraft` captures `feedLen`, `safeKeep`, `removeCount` and builds a prompt; after `await`, it parses the response against `stateRef.current` (which may be a different campaign/feed) and sets `compactionDraft`. `confirmCompaction` dispatches `APPLY_COMPACTION` without verifying the active campaign or that the feed still has the expected prefix; a stale draft can remove the wrong number of entries from a newer feed.
- `CompactionModal`/`confirmCompaction` can run during combat or after campaign switch (UI `compactionDraft` is cleared on campaign transition by `clearTransientCampaignState`, but in-flight draft can be set after transition).
- `APPLY_COMPACTION` slices `base.feed.slice(Math.min(draft.removeCount, base.feed.length))` with no lower-bound clamp (`gameEngine.ts:953`); a negative `removeCount` would slice from the end. UI does not edit removeCount, but direct actions/imported drafts could.
- `llmSettings.autoCompactEnabled` and `autoCompactThresholdPct` are exposed in UI (`LlmSettingsPanels.tsx:1567-1576`, defaults `387-388`) but never read anywhere in `src` (grep shows only type/UI/defaults). The “Auto” checkbox does nothing.

**Impact:** Compaction can delete wrong/stale feed entries; auto-compaction feature is non-functional.

**Fix direction:** Bind drafts to campaign ID + feed length/hash; revalidate before applying; clamp `removeCount` to `[0, feed.length]`; implement auto-compaction or remove the toggle/label until implemented.

---

### M9. Contract turn-in rules are inconsistent between UI/engine/offline generators (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/gameEngine.ts:1824-1827`
- `src/components/panels/JournalPanel.tsx:140-143`
- `src/engine/livingWorld.ts:952-970`, `1008-1012`, `1031-1033`
- `src/engine/llmValidator.ts:860-863`

**What happens:**
- `TURN_IN_BOUNTY` and `JournalPanel.canTurnInQuest` allow a `giver_node` contract to be turned in at **any** node with a bounty board (`|| Boolean(node?.hasBountyBoard)`), even when `giverNodeId` is a different node. The UI hint when not allowed says “Return to {giverName} to claim this reward,” but at any board `turnInOk` is true. This may be intentional fallback, but it contradicts the `giver_node` mode and the displayed hint.
- `parseLocalContractsJson` sets `turnInMode: 'giver_node'` when `giverName` is present (`969-970`), while `createOfflineLocalContracts` sets `turnInMode: 'anywhere'` even when it sets `giverName`/`giverNodeId` (`1008-1012`, `1031-1033`). The same contract shape behaves differently depending on AI vs offline generation.
- `create_contract` LLM op sets `giverNodeId` to current node and `turnInMode: giver_node` if giverName (`860-861`), consistent with parser; offline differs.

**Impact:** Players can turn in giver-specific contracts from unrelated boards; AI vs offline contracts have different turn-in rules; UI text can be misleading.

**Fix direction:** Decide whether boards may accept giver contracts; if not, remove `boardHere` from `giver_node` condition in both engine and UI (and only use board fallback when no giver node/mode is board). Align offline generator with parsed generator.

---

### M10. Zip import can overwrite existing campaign/assets and does not validate imported state/ruleset/version (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/backup.ts:65-129`
- `src/store/useGameStore.ts:1713-1751`

**What happens:**
- `importCampaignFromZipBytes` reads `campaign.json`, checks only `campaignId` and `rulesetId` presence (`75-79`), then calls `migrateGameState` without checking `version`, `rulesetId === ACTIVE_RULESET.id`, or state shape (`80`). `importZipBundle` then `activateCampaign(imported)`, `upsertCampaignCopy(imported)`, `writeCampaignState(imported)` (`1722-1731`). If the zip’s `campaignId` matches an existing campaign, it overwrites that campaign without warning.
- Portrait/background entries are imported by filename-derived `assetId` (`83-108`), which can overwrite existing global assets with the same ID.
- `api_profiles.json` replaces all current profiles (`1725-1730`) rather than merging/asking; `stripApiKeys` only restores keys by matching profile ID (`120-124`), but any profiles not in existing are added with empty keys; existing profiles not in the zip are removed.
- `unzipSync` has no uncompressed size/entry count limit; a malicious/corrupt zip can consume memory. `campaign.json` fields are not schema-validated, so malformed imported state can crash later UI (`state.bounties.filter`, etc.).
- `importCampaignFromZipBytes` returns `importedPortraits` counting backgrounds too (`52-53`), and `importZipBundle` message says “portrait(s)”.

**Impact:** Data loss/overwrite of existing campaign or assets; importing a zip from another ruleset/version can create an unplayable campaign; untrusted zip DoS; profile loss.

**Fix direction:** Validate/parse imported campaign with `WorldPackSchema`/`GameState` shape or at least check version/rulesetId and required fields; generate new campaignId if collision or ask user; merge profiles by ID or confirm replacement; limit zip size/entry count; avoid overwriting assets with existing IDs or namespace imported assets; count backgrounds separately in messages.

---

### M11. `GOD_MODE_PATCH` bypasses combat and resets life state; UI exposes it during combat (CONFIRMED)

**Files:**
- `src/engine/gameEngine.ts:1015-1050`
- `src/components/BackupsPanel.tsx:246-273`

**What happens:**
`GOD_MODE_PATCH` is a top-level handler before pending-roll/combat guards. `healPartyFull` sets `downed:false, dead:false, statuses:[], cooldowns:[]` and fills HP/MP for all party members (`1024-1039`); `advanceHours` advances the clock (`1041-1045`), which can expire contracts/restock shops during combat. `BackupsPanel` shows `+100g`, `Full Heal/MP`, `+6 Hours` buttons with no `inCombat` disable.

**Impact:** Debug panel can trivialize or alter active combat; if intentionally debug-only, it still bypasses pending-roll state and can create inconsistent combat (dead/statuses cleared while combat active).

**Fix direction:** Either block God Mode edits during active combat/pending roll (and disable UI), or explicitly document debug behavior and avoid clearing combat-only statuses/life state without updating combat state consistently.

---

### M12. World/quest/combat actions with missing combat/pending-roll guards (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/gameEngine.ts:687-762` (`DISCOVER_LOCATION`, `COMMIT_EXPANDED_NODE`)
- `src/engine/gameEngine.ts:764-820` (`CREATE_STORY_ARC`, `ADVANCE_STORY_ARC`)
- `src/engine/gameEngine.ts:905-948` (`ADD_CONTRACTS`, `RECRUIT_COMPANION`)
- `src/engine/gameEngine.ts:950-1013` (`APPLY_COMPACTION`)
- `src/engine/gameEngine.ts:1059-1064` (`SET_PENDING_LLM_ROLL`)
- `src/engine/llmValidator.ts:1357-1362` (`advance_time`)
- `src/components/panels/JournalPanel.tsx:145-170`, `894-928`
- `src/components/CodexPanel.tsx:370-408`

**What happens:**
- `DISCOVER_LOCATION` calls `applyDiscoverLocation`; helper downgrades `enter` during combat to `rumor` (`worldNodes.ts:158-163`), so it won't teleport mid-combat, but it can still add a charted/uncharted exit and mutate `dynamicNodes` while combat is active (top-level action not guarded). `CodexPanel` “Chart Path” is not disabled in combat.
- `COMMIT_EXPANDED_NODE` has no combat guard; it moves `currentNodeId`, advances clock, adds node/exits, and counts a turn. UI only opens expansion dialog outside combat, but action/LLM/store can call it.
- `CREATE_STORY_ARC`, `ADVANCE_STORY_ARC`, `ADD_CONTRACTS`, `RECRUIT_COMPANION`, `APPLY_COMPACTION` have no combat/pending-roll guard; `JournalPanel` exposes arc/contract actions during combat.
- `ADVANCE_STORY_ARC` when `arcId` does not exist still appends feed (`Story Arc Completed: ! ...`) and counts a turn (`gameEngine.ts:792-820`); stale async responses can trigger this.
- `APPLY_COMPACTION` no combat guard and no `removeCount` lower clamp (see M8).
- `DISCOVER_LOCATION` `travelMinutes` clamps 5..1440 only in enter path; `COMMIT_EXPANDED_NODE` uses `Math.max(5, action.travelMinutes)` without upper clamp.
- `SET_PENDING_LLM_ROLL` can be dispatched top-level at any time (overwrites any existing pending roll) and doesn't validate request shape; direct/LLM/store only.
- `USE_ITEM` out-of-combat failed use still `withSnapshot(..., true)` counts turn (see H6).
- `WAIT_MINUTES` with negative minutes: `advanceClockMinutes` clamps to 0, but `gameEngine.ts:1462` still appends “Passed -N minutes” and counts a turn; UI only sends positive, direct/LLM uses `advance_time` clamped to >=5.

**Impact:** Actions can mutate world/quest/compaction state mid-combat or while a roll is pending; stale/invalid actions can still create feed/turn effects.

**Fix direction:** Put all mutating top-level handlers behind the pending-roll guard and add explicit combat guards where appropriate; validate arc existence before advancing; clamp travel times; reject/no-op invalid compaction/time actions without counting turns.

---

### M13. Combat/gambit/enemy AI hardcoded status keys and range gap (CONFIRMED CODE-TRACED)

**Files:**
- `src/engine/enemyAi.ts:44-49`, `66-71`, `102`, `114`, `130-134`
- `src/engine/gambits.ts:54`, `116`, `138-145`, `229-237`
- `src/engine/combat.ts:296-301`
- `src/engine/combat.ts:995-999`
- `src/data/mmorpg-ruleset.json` status defs

**What happens:**
- `enemyAi.ts` hardcodes `'taunted'`, `'stunned'`, `'marked'`, `'charging'`, and `'silenced'` checks, and `gambits.ts` hardcodes `'taunted'`/`'silenced'`; the ruleset exposes `skipsTurn` and `blocksSkills` flags (`enemyAi.ts:44-49` correctly uses `blocksSkills` in one helper, but `gambits.ts:116` checks only key `'silenced'`; `enemyAi.ts:114` checks only `'stunned'`; `combat.ts:297` checks only `'taunted'`; `combat.ts:995-999` checks `'marked'` plus kind). Any added/renamed control status in ruleset JSON will be ignored by these systems.
- `evaluateCompanionGambit` explicit `basic_attack` rule (`138-145`) returns `{kind:'basic_attack'}` without checking weapon range; `processCurrentAndSubsequentTurns` calls `resolveBasicAttackWithRoll` which also lacks range validation, so a companion with a Melee weapon at Far/Close can attack a distant target through an explicit gambit. (Fallback at `229-237` does check range, and `gambits` skill path checks range only for `single_enemy`.)
- `enemyAi.ts` `pickLivingTarget` uses `'marked'` directly; `shouldTriggerPhaseShift` checks `threatTier` etc. fine.
- `resolveSkillWithRoll` `single_ally` validation checks team/dead but not `revivesDowned`; healing a downed ally without revive flag leaves them downed while consuming MP; may be intended but worth noting.

**Impact:** Custom/future status effects won't drive AI/gambits; explicit basic-attack gambits can ignore range; `taunt`/stun behavior is brittle against ruleset changes.

**Fix direction:** Use `getStatusDef(ruleset, key)` flags (`skipsTurn`, `blocksSkills`, `kind`, `attackRollBonus`, etc.) and source/key data instead of hardcoded keys; pass ruleset to gambits; enforce range in `resolveBasicAttackWithRoll` or gambit decision; add tests with renamed/custom statuses.

---

### M14. Inventory/loot edge cases (CONFIRMED CODE-TRACED / low-medium)

**Files:**
- `src/engine/inventory.ts:31-65`, `135-165`, `173-193`
- `src/engine/rng.ts:10-19`
- `src/engine/combat.ts:1811-1932` (item removal)

**What happens:**
- `rollLootTable` uses `chanceStep.value <= entry.dropChance` (`inventory.ts:183`); `nextRandom` can return exactly `0` (`((t ^ ...) >>> 0) / 4294967296`), so a `dropChance: 0` entry can still drop in that rare case. Use `<` and/or clamp 0 chance.
- `addItemToInventory` silently returns unchanged inventory when `getItemDef(pack, itemId)` is undefined (`38-39`); callers like `grant_item` build `livePack` first, but any caller using base pack (e.g., `resolveVictory` with dynamic item loot table? store passes live pack; tests/direct actions may pass base pack) can silently lose dynamic item drops/rewards.
- `unequipSlotOnEntity` adds the item to inventory only if `getItemDef(pack, currentId)` resolves; if unknown item ID (e.g., dynamic item not in passed pack), it clears equipment and drops the item (`146-157`). `equipItemOnEntity` similarly returns previous item only if `addItemToInventory` finds its def (`111-113`), so an unknown previous item can be lost.
- `buyShopItem`/`sellInventoryItem`/`craftRecipe` probably similar pack assumptions; not fully traced.
- `removeItemFromInventory` with negative qty returns unchanged ok (`72`); callers clamp qty mostly.

**Impact:** Rare free drops at 0% chance; dynamic/unknown item loss when pack isn't merged; potential reward loss.

**Fix direction:** Use `nextRandom < dropChance` with guard; make inventory operations report/throw on unknown item defs rather than silently dropping; ensure all callers pass the live merged pack; add tests for dynamic items and zero drop chances.

---

## 3. Low / Suspected / Code-quality findings

### L1. WorldCreationStudio “Reset” starting attributes uses obsolete `con`/`cha` keys (CONFIRMED)

- `src/components/campaign/WorldCreationStudio.tsx:1730-1744`
- `src/data/sandboxWorld.ts:226-232` (uses `str,dex,int,vit,wis`)

The reset button sets `baseAttributes: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }` instead of `vit` (and includes `con`/`cha` not in the ruleset). Because `createCustomWorldState` falls back to `attr.defaultValue` when `vit` is missing, the displayed/effective result is usually all 10s, but the draft now contains stray keys and the existing `vit` value is removed; `derivedPreview`/state handling rely on fallback. Clean up to use ruleset attribute keys (`vit`) and no obsolete keys.

### L2. `LlmSettingsPanels.deleteSelectedProfile` calls state setter inside state updater (SUSPECTED React issue)

- `src/components/LlmSettingsPanels.tsx:175-187`

`setSelectedProfileId(nextMain)` is called inside the `onUpdateLlmSettings((prev) => { ... })` updater. Under React StrictMode/updater replay, calling a setter from within another state updater can produce warnings or extra renders; also `taskRoutes` entries pointing to the deleted profile are not cleaned up (resolveProfileForTask falls back, so functional but stale). Move selection update outside the updater and clean routes.

### L3. `RpComposer` allows send when no LLM profile configured (UX/low)

- `src/components/composer/RpComposer.tsx:60-67`, `170-175`
- `src/store/useGameStore.ts:555-565`

Submit button is disabled only for `!text.trim() || llmBusy`, not `!llmReady`. Clicking Send with no configured profile invokes `sendLlmTurn`, which shows the failure card. Not data-corrupting, but the placeholder says “Connect AI above” while Send is enabled. Either disable send or make it clear it will show a configuration notice.

### L4. `resolvePendingRoll`/BattleStage roll paths diverge for LLM checks (SUSPECTED/latent)

- `src/store/useGameStore.ts:806-820`
- `src/components/BattleStage.tsx:1179-1187`
- `src/App.tsx:481`

`App` uses `resolvePendingRoll` (which feeds `llm_check` rolls back to the LLM). `BattleStage` directly dispatches `RESOLVE_PENDING_ROLL`, bypassing that hook. LLM `roll_request` is suppressed whenever combat is active (`useGameStore.ts:744-751`), so normal UI cannot hit this in combat; however if a `llm_check` pending roll exists and the battle stage is shown (or future callers set a pending LLM roll during combat), resolving from BattleStage would not send the result back to the LLM. Consider routing both through the store helper or a shared resolver.

### L5. `parseExpandedNodeJson` accepts unsanitized ambient IDs and picks any loot table containing `chest` (LOW)

- `src/engine/livingWorld.ts:133-199`

`npc.id || ...` is accepted verbatim (could contain spaces/slashes/duplicate IDs; `dialogueFlag` uses index rather than ID). `chestLootTableId` uses `params.pack.lootTables.find((t) => t.id.includes('chest'))` (`195`), which can pick an unintended table. `finalMobs` falls back to `pack.mobs[0]` for any non-safe node when AI returns no valid mobs (`151`), which may spawn a default mob unexpectedly in legacy packs. Sanitize IDs and use explicit loot-table selection/validation.

### L6. `WorldCreationStudio` AI results can overwrite edits made while request is in flight (LOW)

- `src/components/campaign/WorldCreationStudio.tsx:278-300`, `302-329`

While `llmBusy` disables the AI button, form inputs remain editable. After await, `setDraft(res.draft)` (for world AI) replaces the entire draft including edits made during the request; protagonist assist merges into `prev` so is safer. Snapshot/compare draft or disable inputs while busy.

### L7. `migrateGameState` only defaults some legacy fields (SUSPECTED)

- `src/engine/gameEngine.ts:188-229`

`migrateSnapshot` defaults `codex`, portrait/background overrides, `gameMode`, `worldPackId`, `uiPrefs`, `chapterSummaries`, `campaignUsage`, `dynamicNodes`, `resolvedExitTargets`, `storyArcs`, `storyDirector`, `storyClocks`, `dynamicItems`, `ambientNpcState`, `lastBattleReport`, and skill trees, but not `benchedCompanionIds`, `nodeGatherReadyDay`, `nodeChestLooted`, `shopStock`, `bounties`, `inventory`, `currencies`, `partyIds`, `visitedNodeIds`, `dialogueFlags`, `clock`, `rngSeed`, `turnCount`, `playMode`, `autoRoll`, `currentNodeId`, `feed`, `pendingRoll`, `combat`. Existing migration tests use fixtures with most fields; older saves missing any of these could crash UI/engine. Add defensive defaults for all required snapshot fields.

### L8. `importCampaignFromZipBytes`/zip parsing robustness (LOW/SECURITY)

- `src/engine/backup.ts:65-129`

No size/entry count limit before `unzipSync`; `JSON.parse` on arbitrary campaign/profiles; `campaignId` from zip used directly. Local-file threat model is lower, but a malformed zip can consume memory or produce invalid state. Covered partially in M10; keep as security/robustness note.

### L9. `estimateContextTokens` and prompt metrics are approximations (LOW/known)

- `src/engine/codex.ts:153-194`
- `src/data/llmDefaults.ts:115-220`

HUD estimate uses ~4 chars/token and fixed 1600 base; not a correctness bug per se, but users may see misleading percentages for non-English text or long system prompts. Document as approximation; not blocking.

### L10. `llmValidator` `discover_location` in combat still mutates map; `start_encounter`/`end_combat` mapped ops only work on player turn or active combat (LOW/MEDIUM)

- `src/engine/llmValidator.ts:618-645`
- `src/engine/worldNodes.ts:158-163`
- `src/engine/gameEngine.ts:1143-1183`

`applyDiscoverLocation` downgrades `enter` to `rumor` during combat, so no teleport, but the LLM can still chart exits during combat. Mapped `attack`/`skill` ops dispatch through `COMBAT_ATTACK`/`COMBAT_SKILL`, which require `isPlayerTurn`; LLM combat actions during enemy/companion turns are silently skipped (warnings only if feed/turn changed). Confirm intended behavior; if LLM is meant to drive enemy turns, this won’t work; if not, reject explicitly.

### L11. `party`/`combat` UI minor issues (LOW)

- `src/components/composer/CombatActionBar.tsx:75` and `src/components/panels/PartyPanel.tsx:86-88`, `218-231`: `isSilenced`/out-of-combat skill lookup hardcode `'silenced'`/pack-only `getSkillDef`; tree skills not listed (covered in H15/M13).
- `src/components/panels/InventoryPanel.tsx:100,105`: Buy/Craft enabled in combat (covered M1).
- `src/components/panels/PartyPanel.tsx:340-479`: recruit form enabled in combat (covered H7).
- `src/components/BackupsPanel.tsx:246-273`: God Mode buttons enabled in combat (covered M11).
- `src/components/campaign/WorldCreationStudio.tsx:1730-1744`: reset keys (L1).

### L12. `requestPlayerRollOrExecute` ignores advantage mode on auto-roll (confirmed code, latent)

- `src/engine/combat.ts:2431-2440`

As noted in H14 item 7; callers currently pass `'normal'`, but fix to use `request.advantageMode` so future auto-rolled advantage/disadvantage requests work.

### L13. `llmClient` SSE/response parsing edge cases (SUSPECTED)

- `src/engine/llmClient.ts:40-184`, `767-857`

`parseSseResponseBody` ignores non-`data:` events and only parses first choice; Chat Completions streaming `delta.content` array parts are not handled; Gemini streaming only takes first candidate; Responses streaming error shapes vary. Low risk for common providers, but worth testing against actual OpenRouter/ModelGo/Gemini streams. Also `wantStream` true for Gemini native only if `profile.customOai.stream` is set; otherwise normal generateContent.

### L14. `LlmSettingsPanels` / `autoCompact` and `playMode` dead code (confirmed)

- `src/components/LlmSettingsPanels.tsx:1555-1612` (`autoCompactEnabled` UI; no implementation)
- `src/store/useGameStore.ts:104-108`, `1503-1511` (`StartCampaignOptions.playMode` ignored; `CampaignSetup` in `CampaignScreens.tsx:29-33` unused)
- `src/engine/gameEngine.ts:137`, `404-406` (`SET_PLAY_MODE` exists but never dispatched)

These features appear unfinished; either implement or remove UI/settings to avoid misleading users.

---

## 4. Suggested priority order for fixes

1. **H1, H2, H3, H12** — LLM state integrity/contract/XP/combat entity mutations. These are the highest risk because any model response or prompt injection can corrupt campaign state.
2. **H4, H5, H6, H15** — combat validation (team/ownership/cooldowns/targeting/items/OOC).
3. **H8, H9, H13** — async/stale/campaign-switch and pending-roll guards; `sendLlmTurn` single-flight.
4. **H7, H10, H11, H14** — party mutation, reset completeness, draft data loss, combat outcome correctness.
5. **M1, M2, M3, M4, M5** — combat gating, validator semantics, world builder merge, clock/status, normalizer.
6. **M6-M14 and low items** — Gemini model fetch, prompt duplication, compaction, contracts, zip import, God Mode, AI/gambit status/range, inventory/loot, UI polish.

---

## 5. Reproduction / trace notes

The in-memory traces used the real exported engine functions (`createInitialGameState`, `startEncounter`, `dispatchGameAction`, `applyValidatedEnvelopeExtras`, `repairAndValidateTurnEnvelope`, `resolveDeathSave`, `endCombatEarly`, `useConsumableItem`, `executeBoundedAdHocAction`, `advanceClockMinutes`, `processCurrentAndSubsequentTurns`) with the bundled `mmorpg-ruleset.json` / `mmorpg-world-pack.json` schemas. They were bundled with the repo’s `esbuild` to a temporary file outside the repo and executed with Node; no application or test files were modified. Key observed values are quoted inline in the findings above.

**Notable trace excerpts:**

| Trace | Before | After |
|---|---|---|
| `COMBAT_ATTACK` ally `npc_garrick` | HP 191 | HP 174 |
| `COMBAT_SKILL` unowned `skill_shield_bash` on ally | HP 191 | HP 176 |
| `COMBAT_ATTACK` benched non-combatant | HP 191 | HP 179 |
| `USE_SKILL_OOC` dead `npc_mira` → `pc_rowan` twice | HP 10 / MP 100 | HP 114 / MP 80 |
| `useConsumableItem` enemy at HP 10 | HP 10, inventory 1 | HP 45, inventory 0 |
| `adjust_hp` combat enemy delta -999 | combat enemy HP 89 | combat enemy HP 89; shadow entity HP 44 |
| `complete_contract` remote + dead player | active, dead, gold 75 | turned_in, alive Lv2 HP145, gold 120 |
| `grant_xp` mid-combat downed player | downed, HP 0 | not downed, HP 145/145, statuses [] |
| `leave_party` / `recruit_companion` mid-combat | party 3 | party 2 / party 3; stale/new missing turnOrder |
| `resolveDeathSave` lethal failure (seed 7) | downed status | dead true, downed false, statuses ['downed'] |
| `endCombatEarly('yielded')` dead ally | dead true, HP 0 | dead false, HP 1 |
| `advanceClockMinutes` 60m with poisoned status | HP 50, poisoned remaining 2 | HP 50, statuses [] |
| `advance_time` 1440m during combat | day 1, combat active | day 2, combat active |
| `ad_hoc_action` enemy actor → ally target | ally HP 191 | ally HP 176, stunned (duration 5) |
| `grant_xp` normalizer `{tier:2}` | numeric tier | tier 'minor' |

---

## 6. Post-Audit Remediation Status (2026-12-28)

### Design decision bundled with fixes: RPG-only, strictly played `BattleStage`
- Combat is now gated exclusively to `gameMode === 'rpg'` (`START_ENCOUNTER`, `APPLY_LLM_TURN` `start_encounter`, `ContextActions` Hunt button, and `promptBuilder.ts` stripping combat trigger rules and `start_encounter` outside `'rpg'`).
- Mid-battle `Parley` / `RP` free-text input (`onSendParley`) was removed from `BattleStage.tsx` and `App.tsx`, and active `'rpg'` battles are locked on `BattleStage` (`Feed` button hidden, `Escape` only closes the combatant inspector popover).
- `CURRENT_PROMPT_CONTRACT_VERSION` bumped from `4` to `5` in `src/data/llmDefaults.ts`; mid-battle LLM combat ops (`add_enemies`, `end_combat`, `attack`, `skill`, `guard`, `move`, `flee`, `ad_hoc_action`) were removed from default prompts and are skipped by `APPLY_LLM_TURN`.
- Updated `src/__tests__/llmOpNormalizer.test.ts` and `src/__tests__/milestone3.test.ts` to reflect strict `BattleStage` handoff (keeping direct unit coverage for `executeBoundedAdHocAction`).

### Fixed items
| ID | Summary | Primary files |
|---|---|---|
| **H1, H2** | `grantXp` never clears `dead`/`downed` or `'downed'` status and skips `fillPools` for dead/downed entities; `complete_contract` enforces `canTurnInHere`, blocks combat, and skips dead party members; `TURN_IN_BOUNTY` blocks combat and skips dead members. | `src/engine/stats.ts`, `src/engine/llmValidator.ts`, `src/engine/gameEngine.ts` |
| **H3, H12, M2** | Recomputes `presentIds` per op; blocks combat-incompatible extra ops during active combat; resolves `adjust_hp`/`adjust_mp`/`equip_item`/`apply_status`/`clear_status` only against living present entities (no shadow enemy copies in `state.entities`); adds `'downed'` status at 0 HP; rejects ticks on completed clocks; clamps `register_shop` `statModifiers` to `[-5, 20]`; `restockShops` preserves dynamic shops across dawn resets. | `src/engine/llmValidator.ts`, `src/engine/clock.ts` |
| **H4, H5, H6, H15** | `resolveBasicAttackWithRoll` checks alive, opposite team, in-combat, and range; `resolveSkillWithRoll` validates alive, ownership, cooldown, team/presence/range, and targets *before* paying MP/CD; `executeBoundedAdHocAction` rejects enemy actors, same-team targets, fallen targets, and unknown statuses, allows status-only (`damage: 0`), and adds `'downed'` at 0 HP; `useConsumableItem` validates user/target life & team *before* removing item; `USE_ITEM` advances turns only if consumed; `USE_SKILL_OOC` uses entity-aware `getSkillDef` and validates party/alive/cast; `PartyPanel` excludes dead targets, resolves tree OOC skills, and disables Recruit in combat. | `src/engine/combat.ts`, `src/engine/gameEngine.ts`, `src/components/panels/PartyPanel.tsx` |
| **H7, H9, M1, M11** | Added pending-roll/combat guards on `APPLY_LLM_TURN`, `DISCOVER_LOCATION`, `COMMIT_EXPANDED_NODE`, `CREATE_STORY_ARC`, `ADVANCE_STORY_ARC`, `ADD_CONTRACTS`, `RECRUIT_COMPANION`, `APPLY_COMPACTION`, `GOD_MODE_PATCH`, `SET_PENDING_LLM_ROLL`, `EQUIP_ITEM`, `UNEQUIP_SLOT`, `BUY_ITEM`, `SELL_ITEM`, `CRAFT_RECIPE`; enforced duplicate-ID check + 6-member party cap; fixed `ADVANCE_STORY_ARC` missing-arc no-op, `APPLY_COMPACTION` lower clamp, `WAIT_MINUTES` negative clamp; disabled Buy/Craft (`InventoryPanel`) and God Mode (`BackupsPanel`) in combat. | `src/engine/gameEngine.ts`, `src/components/panels/InventoryPanel.tsx`, `src/components/BackupsPanel.tsx` |
| **H8, H10, H13, M8** | Added `llmGenerationRef` staleness checks across all async LLM callbacks; single-flight mutex (`sendTurnInFlightRef`) and parser-op rollback on `main_rp` failure in `sendLlmTurn`; compaction draft campaign/feed-length check (`compactionMetaRef`); keeps `lastBattleReport` until aftermath call succeeds; expanded `resetCurrentCampaign` to clear progression/economy/inventory/bounties/clocks/director/ambient/usage state on custom worlds. | `src/store/useGameStore.ts` |
| **H11, L1** | Prevented `WorldCreationStudio` from overwriting an existing saved draft on initial mount; fixed attribute Reset to use `ACTIVE_RULESET.attributes` (`vit`, no `con`/`cha`). | `src/components/campaign/WorldCreationStudio.tsx` |
| **H14, L12** | `resolveDeathSave` filters `'downed'` on death; `endCombatEarly` no longer revives dead allies; `resolveVictory` falls back to `goldReward` when `lootTableId` is missing; `addEnemiesToEncounter` re-sorts turn order by initiative while preserving `activeIndex`; `requestPlayerRollOrExecute` honors `rest.advantageMode` under `autoRoll`. | `src/engine/combat.ts` |
| **M3** | Fixed `mergeWorldPatchIntoDraft`: `overwrite_present` updates matching entries instead of duplicating lore/entries; `fill_empty` protects user-customized mechanics while still filling factory defaults. | `src/engine/worldBuilder.ts` |
| **M5 (partial), M9** | Aligned `tick_clock` clamp (`-2..3`) and added `days` conversion in `llmOpNormalizer.ts`; aligned `giver_node` turn-in checks in `gameEngine.ts` and `JournalPanel.tsx` (bounty board fallback only when `!quest.giverNodeId`). | `src/engine/llmOpNormalizer.ts`, `src/engine/gameEngine.ts`, `src/components/panels/JournalPanel.tsx` |
| **M6** | Fixed Gemini native `fetchAvailableModels` to use `x-goog-api-key`, default to `/v1beta/models` when unversioned, strip `models/` prefix, and read `displayName`/`inputTokenLimit`. | `src/engine/llmClient.ts` |
| **M7** | Cleared `vars.player_input` in alternating-history mode after emitting `pendingUserText` so current input is not duplicated. | `src/engine/promptBuilder.ts` |
| **M13, M14, L2, L4** | Replaced hardcoded `'taunted'`, `'stunned'`, `'marked'`, `'silenced'`, `'charging'`, `'shielded'`/`'guarding'` checks across `enemyAi.ts`, `gambits.ts`, `combat.ts`, and `CombatActionBar.tsx` with ruleset status flags (`forcesTargetSource`, `skipsTurn`, `blocksSkills`, `damageTakenMult`); added `weaponRange` check on explicit `basic_attack` gambits; changed `rollLootTable` to `dropChance > 0 && value < dropChance`; rejected negative `qty` in `removeItemFromInventory` and preserved unknown/dynamic items on `equipItemOnEntity`/`unequipSlotOnEntity`; moved `setSelectedProfileId` outside updater and remapped deleted profile `taskRoutes`; wired `BattleStage` `RollCard` through `onResolveRoll`. | `src/engine/enemyAi.ts`, `src/engine/gambits.ts`, `src/engine/combat.ts`, `src/engine/inventory.ts`, `src/components/composer/CombatActionBar.tsx`, `src/components/BattleStage.tsx`, `src/components/LlmSettingsPanels.tsx` |
| **Follow-up pass (H10, H14, M4, M5, M8, M9, M10/L8, L3, L5, L6, L7, L10, L13)** | Persisted `startingCurrency` on `WorldConfig` and restored it in `resetCurrentCampaign`; added `templateId` on dynamic enemies for `onMobKilled`; updated `advanceClockMinutes` and `tickCombatantStartOfTurn` to respect `tickType`, apply DOT/HOT out of combat (handling `downed`), and tick `benchedCompanionIds`; added optional clamped `amount` and numeric `tier` mapping for `grant_xp` (`llmOpNormalizer.ts`, `llmValidator.ts`, `src/types/llm.ts`); wired non-destructive `autoCompactEnabled` offline review draft trigger at `autoCompactThresholdPct` in `sendLlmTurn` and updated UI label; aligned `createOfflineLocalContracts` `turnInMode` to `giver_node` when a giver is present; hardened `importCampaignFromZipBytes` / `importZipBundle` (zip size/entry/uncompressed limits, `rulesetId`/version/shape validation, collision-safe campaign IDs, profile merge by ID, colliding asset namespacing with ref rewriting, separate portrait vs. background counts); disabled `RpComposer` Send when `!llmReady` and `CodexPanel` `Chart Path` in combat; sanitized/deduped ambient NPC IDs and replaced `.includes('chest')` match in `parseExpandedNodeJson`; protected in-flight `WorldCreationStudio` edits with Apply/Discard banner; added full legacy defaults in `migrateGameState`; deduped non-idempotent `intent_parser` ops from `main_rp` in `sendLlmTurn`; handled Chat Completions `delta.content` array parts and SSE `event: error` in `parseSseResponseBody`. | `src/types/game.ts`, `src/types/llm.ts`, `src/data/sandboxWorld.ts`, `src/engine/dynamicEnemies.ts`, `src/engine/clock.ts`, `src/engine/llmOpNormalizer.ts`, `src/engine/llmValidator.ts`, `src/engine/livingWorld.ts`, `src/engine/backup.ts`, `src/engine/gameEngine.ts`, `src/engine/llmClient.ts`, `src/store/useGameStore.ts`, `src/components/composer/RpComposer.tsx`, `src/components/CodexPanel.tsx`, `src/components/campaign/WorldCreationStudio.tsx`, `src/components/LlmSettingsPanels.tsx` |

| **H10 follow-up (initial snapshot)** | Persisted `initialEntities`, `initialPartyIds`, and `initialStartNode` on `WorldConfig` in `createCustomWorldState` and restored them in `resetCurrentCampaign` (preserving `portraitOverrides` and `nodeBackgroundOverrides`, with safe fallback clearing `equipment` / `unspentStatPoints` / `unspentSkillPoints` for older saves). | `src/types/game.ts`, `src/data/sandboxWorld.ts`, `src/store/useGameStore.ts` |
| **MP & starting difficulty balancing** | Reduced passive start-of-turn MP regen from `max(2, floor(maxMp * 0.05))` to `max(1, floor(maxMp * 0.03))`, Guard MP gain from `max(3, round(maxMp * 0.12))` to `max(2, round(maxMp * 0.08))`, raised sandbox/Oakhaven starter skill MP costs (+2 to +5 MP), tuned dynamic `minion`/`standard` scaling (`hpMult` 0.7→0.55 and 1.0→0.85, `standard` `statMod` 0→-1), and added solo/duo HP scaling (`0.78×` / `0.90×`) for non-boss dynamic enemies. | `src/engine/clock.ts`, `src/engine/combat.ts`, `src/data/sandboxWorld.ts`, `src/data/mmorpg-world-pack.json`, `src/engine/dynamicEnemies.ts` |

### Remaining / Intentional notes
- **L14 (`playMode` / `SET_PLAY_MODE`):** Kept intentionally for save compatibility (`maverickStudio.test.ts` asserts `state.playMode === 'narrative'`).

*End of report.*
