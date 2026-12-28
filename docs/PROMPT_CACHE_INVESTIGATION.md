# Prompt Cache Investigation (`gemini-helium` via ModelGo)

**Status:** **RESOLVED** (2026-12-28 UTC)  
**Resolved in commit:** `7681384` (`TADV-0.3.0-debug.apk`, SHA-256 `cf60881d0e247d60b0700e27f9fb026458b82fd129be7d68cfe7e941c239fd52`)  
**Provider / model under test:** `custom_oai` → `https://api.modelgo.ai` with model `gemini-helium` (and comparison test on DeepSeek)  
**Control:** User reports the same provider (`api.modelgo.ai`) and model (`gemini-helium`) **does** hit cache in SillyTavern when using **OpenAI Responses (`/v1/responses`)**.

---

## 1. Problem Statement

1. **Original symptom (pre-`e359ee5`):** Consistent prompt cache misses and flat/non-growing input token counts on the provider dashboard despite long prior outputs.
2. **Current symptom (on `d576931`):** Input token counts now grow properly and Maverick's prefix hashes stay byte-identical across turns, DeepSeek caches (`50–60%`), **but `gemini-helium` on ModelGo still returns `cached_tokens: 0` on both `/v1/chat/completions` and `/v1/responses`**.

---

## 2. What Has Already Been Fixed & Pushed

### Commit `e359ee5` — Prompt caching, history accumulation & mobile UI
- Replaced sliding-window-by-1 `state.feed.slice(-24)` in `src/engine/promptBuilder.ts` with greedy forward-filled frozen chunks (`HISTORY_CHUNK_TARGET_TOKENS = 600`) plus an ongoing uncached `{{history_recent}}` tail (keeps compatibility with legacy saved `0.3.0` templates).
- Enforced `MAX_EXPLICIT_CACHE_BREAKPOINTS = 4` with rollover-pair breakpoints for Anthropic, skipped empty `CHAPTER SUMMARIES:` / `FROZEN TIMELINE:` breakpoints, and scoped `ttl: '1h'` to Claude models (`isAnthropicModel`).
- Wired OpenRouter `auto` mode to top-level `cache_control` on Claude and omitted markers for implicit caching on Gemini 2.5+, OpenAI, DeepSeek, Grok, Z.AI, Moonshot, and Groq.
- Sorted pinned and relevant Codex entries deterministically by creation ID (`compareCodexCreationOrder` in `src/engine/codex.ts`).
- Switched `appendFeed` trim in `src/engine/combat.ts` from sliding-by-1 at 250 to chunked trimming (`> 400` → drop oldest 100).
- Guarded `stream_options` to `stream === true`, clamped `session_id` to 256 chars, added DeepSeek `prompt_cache_hit_tokens` + Anthropic-direct `input_tokens` parsing, scoped `prevMainBlocks` to the active campaign (excluding `Test Connection` and `strictIsolated`), and measured `cacheFloorWarning` against `cacheableEstTokens`.
- Fixed mobile UI spacing/overlaps and enlarged portraits to `4:5` cards.

### Commit `d576931` — Seamless rollover, Inspector diagnostics & OpenAI Responses API
- Removed the moving `RECENT TIMELINE:` seam in `src/data/llmDefaults.ts` and `src/engine/promptBuilder.ts`; merged bare `{{history_recent}}` tails into the preceding non-cacheable `user` message when explicit breakpoints are off so chunk rollovers don't shift message boundaries.
- Added `chunkHashes` on `BlockTelemetry` and `appended` status in `computePrefixDiffs` so chunk rollovers report `appended new chunk — earlier prefix matched ✓` instead of amber `changed!`.
- Captured `x-request-id` / `request-id` headers (case-insensitive) and `rawUsage` JSON in `src/engine/llmClient.ts`, and rendered both in `src/components/RequestInspectorModal.tsx`.
- Added **OpenAI Responses API (`/v1/responses`)** support for `custom_oai` profiles (`Endpoint Protocol` dropdown in `src/components/LlmSettingsPanels.tsx`, `apiProtocol` migrated in `src/store/llmSettings.ts`):
  - Resolves URL to `${normalizedBase}/responses` (and strips `/responses` when calling `/models`).
  - Merges leading `system` messages into `instructions` and maps remaining messages into `input`.
  - Sends `max_output_tokens`, `text.format` (`json_object` / `json_schema`), and `prompt_cache_key` (when enabled).
  - Maps `extraBody.reasoning_effort` → `reasoning: { effort }` and omits `frequency_penalty`, `presence_penalty`, and `stream_options`.
  - Parses `output_text` / `output[]` (including reasoning-only and `incomplete_details.reason === 'max_output_tokens'`).
  - Fixed `extractUsageTelemetry` so Responses `input_tokens` (which already includes `input_tokens_details.cached_tokens`) is not double-counted.
- All **46/46 tests**, `tsc -b --noEmit`, `vite build`, `npm run cap:sync`, and APK checks passed.

---

## 3. Observed Empirical Results

| Build | Endpoint | Model | Request ID (`x-request-id`) | Input | Output | Cache Usage Reported | Notes |
| --- | --- | --- | --- | ---: | ---: | --- | --- |
| `e359ee5` | `/v1/chat/completions` | `gemini-helium` | _(pre-header capture)_ | `4,187 → 5,212` | `2,056` | `0.0%` (ModelGo Console) | Flat-token bug confirmed fixed; settled `$0.0232`, `12.6s`, `0` fallbacks. |
| `e359ee5` | `/v1/chat/completions` | DeepSeek | _(not captured)_ | — | — | `50–60%` hit | Confirms Maverick can hit implicit cache on non-Helium models; `d576931` rollover fix not yet re-tested on DeepSeek. |
| `e359ee5` | `/v1/chat/completions` | `gemini-helium` | _(pre-header capture)_ | `6.8k`, `7.2k` | — | `0` hits | Two turns past Gemini Helium's `4,096 + 2,050` threshold. |
| `d576931` | `/v1/chat/completions` | `gemini-helium` | `gw_ac95bbb6-fd76-4a65-8ba4-643df06fbb71` | `10,562` | `1,146` (`719` reasoning / `427` text) | **No `cached_tokens` key** | `prompt_tokens_details` was only `{"text_tokens": 10562}`. |
| `d576931` | `/v1/responses` (Turn 1) | `gemini-helium` | `gw_6ecfaa92-057b-4fda-a5fb-883226a7c3c6` | `8,108` | `2,087` | `cached_tokens: 0`, `cached_creation_tokens: 0` | Endpoint **now returns** `input_tokens_details`. |
| `d576931` | `/v1/responses` (Turn 2) | `gemini-helium` | `gw_300176b1-30e7-40f8-a712-540a09859f9c` | `8,471` (`+363`) | `1,782` | `cached_tokens: 0`, `cached_creation_tokens: 0` | Still zero cache read on the next turn. |

### Raw Usage JSON Comparison

**`/v1/chat/completions`** (`gw_ac95bbb6-fd76-4a65-8ba4-643df06fbb71`):
```json
{
  "prompt_tokens": 10562,
  "completion_tokens": 1146,
  "total_tokens": 11708,
  "prompt_tokens_details": {
    "text_tokens": 10562
  },
  "completion_tokens_details": {
    "reasoning_tokens": 719,
    "text_tokens": 427
  }
}
```

**`/v1/responses`** — Turn 1 (`gw_6ecfaa92-057b-4fda-a5fb-883226a7c3c6`) and Turn 2 (`gw_300176b1-30e7-40f8-a712-540a09859f9c`):
```json
{
  "input_tokens": 8108,
  "input_tokens_details": {
    "cached_creation_tokens": 0,
    "cached_tokens": 0
  },
  "output_tokens": 2087,
  "total_tokens": 10195
}
```
```json
{
  "input_tokens": 8471,
  "input_tokens_details": {
    "cached_creation_tokens": 0,
    "cached_tokens": 0
  },
  "output_tokens": 1782,
  "total_tokens": 10253
}
```

### Confirmed Prefix Integrity (Inspector Screenshot of `gw_6ecfaa92-057b-4fda-a5fb-883226a7c3c6`)
- `STATIC` **System Rules & JSON Contract** — `~1957 tok` — `hash: 902c5eda (cache prefix matched ✓)`
- `SEMI STATIC` **Active Cast XML Envelopes** — `~432 tok` — `hash: 79a40957 (cache prefix matched ✓)`
- `APPEND ONLY` **Summaries & Frozen History** — `~4639 tok` — `hash: cfb442bc (appended new chunk — earlier prefix matched ✓)`
- `APPEND ONLY` **Recent Timeline (Ongoing Tail)** — `~306 tok` — `hash: b4817346 (was 547f29ca — changed!)`
- `VOLATILE` **Live State, Codex & Input** — `~1050 tok` — `hash: cf80feb9 (was cd6b36de — changed!)`

So the matched, static/append-only prefix is already **`~6,400–7,028` tokens** — well above `gemini-helium`'s documented `4,096`-token minimum and `2,050`-token trailing snap-back window (`6,146` tokens).

*(Note: Turn 2's own Prefix-Hash screenshot has not been captured yet — the uploaded screenshot was for `gw_6ecfaa92-...` — so verifying Turn 2's `hash:` rows is still a quick sanity check.)*

---

## 4. Confirmed Facts vs. Open Hypotheses

### Confirmed from Docs & Data
- **Gemini 4 / `gemini-helium` rules** (official Google docs, Dec 2026):
  - Implicit caching only (explicit caching removed; 95% read discount; published price `$1.50` input / `$0.075` cache read / `$7.50` output per 1M).
  - Minimum prefix `4,096` tokens, with a `2,050`-token trailing snap-back window on short follow-ups.
  - Implicit caching is best-effort across the serving pool — routing consecutive turns to different backend nodes produces `cached_tokens: 0` even when the prefix matches byte-for-byte.
- **ModelGo gateway behavior:**
  - `/v1/chat/completions` omitted `cached_tokens` in `prompt_tokens_details` entirely at `10,562` tokens.
  - `/v1/responses` returns `input_tokens_details.cached_tokens` and `cached_creation_tokens` (both `0` so far).
  - Every response includes `x-request-id: gw_...`, searchable in ModelGo Console → **Logs** → *Request ID exact search*.
  - ModelGo also exposes native Gemini endpoints (`POST /v1beta/models/{model}:generateContent` and `:streamGenerateContent`), which bill directly from `usageMetadata.cachedContentTokenCount`. On that native route, `cachedContent`, `serviceTier`, and `store` return `400`.
- **Profile defaults caveat:** Editing the original `OpenRouter (Main)` slot (slot 0) to `custom_oai` leaves its display name as `OPENROUTER (MAIN)`, leaves `customOai.promptCacheKey` as `false` by default, and leaves price rates at `0` (so Inspector shows `$0.0000`).

### Unverified Hypotheses to Test Next (Priority Order)
1. **Missing trailing fields from the pasted payload:** The user's paste of `gw_6ecfaa92-...` was truncated inside `input[0]`, so we have **not** seen whether `prompt_cache_key`, `text.format`, `temperature`, `top_p`, `max_output_tokens`, or `reasoning` were sent.
2. **Sticky routing / `prompt_cache_key`:** Check whether `prompt_cache_key` is enabled in Settings → Narrator (and whether ModelGo honors it on `/v1/responses` for `gemini-helium` vs needing a session header).
3. **Structured output (`text.format`) & non-streaming:** Maverick sends `text.format` (`json_object` or `json_schema`) and non-streaming requests (`stream` omitted). SillyTavern typically sends plain-text streaming requests. Test if disabling `structuredOutputMode` (or enabling streaming) changes cache hits on ModelGo.
4. **Flattened single-`user` input vs multi-turn `input` array:** Maverick packs frozen history + ongoing tail into one `input[0]` (`role: "user"`) and live state into `input[1]` (`role: "user"`). SillyTavern sends alternating `user` / `assistant` items. Compare how ModelGo's `/v1/responses` → Gemini translator handles both.
5. **Turn 2 prefix diff check:** Confirm Turn 2 (`gw_300176b1-...`) also shows `cache prefix matched ✓` / `appended new chunk` on `System Rules`, `Active Cast`, and `Summaries & Frozen History` (e.g., verify no `pinned: true` Codex op mutated `instructions` between Turn 1 and Turn 2).
6. **Direct native Gemini endpoint fallback:** If `/v1/responses` still misses after matching SillyTavern's payload fields, add a `gemini_native` protocol option targeting `POST /v1beta/models/{model}:generateContent` on ModelGo (and read `usageMetadata.cachedContentTokenCount` directly).
7. **Timing / TTL:** Verify Turn 1 and Turn 2 hit within the ~3–5 minute implicit cache window (the user's messages were ~3 minutes apart, close to the edge).

---

## 5. Next-Session Checklist

1. **Inspect ModelGo Console Logs** using exact Request ID search for:
   - `gw_ac95bbb6-fd76-4a65-8ba4-643df06fbb71` (`/v1/chat/completions`)
   - `gw_6ecfaa92-057b-4fda-a5fb-883226a7c3c6` (`/v1/responses` Turn 1)
   - `gw_300176b1-30e7-40f8-a712-540a09859f9c` (`/v1/responses` Turn 2)
   Check whether the two `/v1/responses` calls hit the same route/tier and whether cache reads were actually billed as `0`.
2. **Capture the bottom of `Sent Request Payload`** (after `input`) and Turn 2's **Prefix-Hash** breakdown from the Inspector.
3. **Compare side-by-side with a working SillyTavern `/v1/responses` request** to `api.modelgo.ai` (`gemini-helium`):
   - `prompt_cache_key` (present/absent/format)
   - `text.format` (`json_object` / `json_schema` / omitted)
   - `stream` (`true` / `false` / omitted)
   - `temperature` / `top_p` / `reasoning`
   - `input` shape (single merged `user` vs alternating `user`/`assistant`)
   - Any extra HTTP headers
4. **Re-test DeepSeek on `d576931`** to verify whether the seamless rollover fix raised hit rates above `50–60%`.
5. **Minor UX/cost polish (optional):**
   - Fill in `custom_oai` price rates (`$1.50` / `$0.075` / `$7.50` per 1M for `gemini-helium`) so Inspector stops showing `$0.0000`.
   - Test `{"reasoning_effort":"low"}` in Extra Body JSON to cut Helium's high thinking token usage (`719`–`2,087` tokens/turn).
   - ~~Add a **Copy** button on `RequestInspectorModal` sections~~ → Implemented as **Export JSON** & **Share JSON** (commit `8259d5b`).

---

## 6. Update (2026-12-27, post-`8259d5b`) — Confirmed 62% Hit & Routing Fix

Using the new **Export JSON** button, five consecutive `/v1/responses` turns (`8k–9.3k` input tokens) were captured and byte-diffed:

| Turn | UTC Time | Request ID | Input | Cached | Hit Rate | Prefix Match |
| --- | --- | --- | ---: | ---: | ---: | --- |
| 1 | `23:46:31` | `gw_bf725900-...` | `8,056` | `0` | `0%` | _(baseline)_ |
| 2 | `23:48:21` | `gw_fbee1528-...` | `8,564` | **`5,270`** | **`62%`** | `instructions` 25,515/25,515 + `input[0]` 8,987/8,987 ✓ |
| 3 | `23:50:01` | `gw_f4906041-...` | `8,718` | `0` | `0%` | `instructions` 25,515/25,515 + `input[0]` 10,400/10,400 ✓ |
| 4 | `23:50:56` | `gw_a6c7243a-...` | `9,051` | `0` | `0%` | `instructions` 25,515/25,515 + `input[0]` 11,772/11,772 ✓ |
| 5 | `23:51:42` | `gw_3da8313e-...` | `9,289` | `0` | `0%` | `instructions` 25,515/25,515 + `input[0]` 13,153/13,153 ✓ |

### Key Conclusions
1. **Maverick's payload format (`text.format: json_schema`, non-streaming, `prompt_cache_key`) is cache-compatible with `gemini-helium` on ModelGo:** Turn 2 hit `5,270` cached tokens (`62%`), right at the theoretical ceiling after Gemini 4's `2,050`-token snap-back window.
2. **Intermittent `0%` misses are gateway/upstream routing:** Because `input[0]` previously merged `FROZEN TIMELINE` + the changing `history_recent` tail into a single mutable string, `input[0]` changed on every turn — breaking gateway sticky-routing heuristics that hash `instructions + input[0]`.
3. **One-time 0→1 chunk seam:** When the first 600-token chunk froze, `FROZEN TIMELINE:\n` was prepended to char 0 of `input[0]`.

### Implemented Fixes (`4afb4df`)
- **Immutable per-chunk history messages (`src/engine/promptBuilder.ts`):** Under implicit caching, each frozen ~600-token chunk is now emitted as its own immutable message (so `input[0]` never changes once frozen), and the bare `FROZEN TIMELINE:` / `RECENT TIMELINE:` heading is stripped to eliminate the 0→1 seam.
- **Native Gemini protocol (`gemini_native`, `src/engine/llmClient.ts`):** Added `Google Gemini Native (:generateContent)` to `custom_oai` Endpoint Protocol, targeting `POST /v1beta/models/{model}:generateContent` with `x-goog-api-key`, `systemInstruction`, `contents`, `generationConfig` (including `responseSchema` and `thinkingConfig`), and `usageMetadata.cachedContentTokenCount` parsing.

---

## 7. Post-`4afb4df` Test Results & Next Plan

### Observed on `4afb4df`
- **Google Gemini Native (`:generateContent`):** Errored out on ModelGo (`gemini-helium` does not support the native `:generateContent` entrypoint on ModelGo; exact error JSON not yet exported).
- **OpenAI Responses (`/v1/responses`) with immutable `input[0]`:** Still not hitting cache consistently (only the single 62% hit on `gw_fbee1528-...` across many generations).

### Remaining Differences vs. Working SillyTavern `/v1/responses`
With prefix drift, token floor, TTL, and mutable `input[0]` all ruled out, only four request differences remain:
1. **Prompt post-processing / alternating roles:** Maverick sends multiple consecutive `role: "user"` items with **zero `assistant` turns**. SillyTavern uses **Semi-strict / Strict** prompt formatting (alternating `user` / `assistant` turns, merging consecutive same-role messages, no mid-chat system messages).
2. **`text.format` (`json_schema`):** SillyTavern sends plain text (no `text.format`).
3. **`prompt_cache_key`:** Maverick sends `"world_...:main_rp"`.
4. **Streaming (`stream: true`):** SillyTavern streams; Maverick is non-streaming.

### Planned Next Session Actions
1. **Implement SillyTavern-style Prompt Post-Processing** (`None` / `Merge consecutive roles` / `Semi-strict` / `Strict`) on `ApiProfile`:
   - Under **Semi-strict / Strict**, convert `state.feed` history into immutable alternating `user` (player) / `assistant` (narrator & NPCs) turns, merge consecutive same-role messages, and place Live State + Codex + Current Player Input in the final `user` turn.
   - Under **Strict**, also enforce `system → user → assistant → … → user` (static `user` opener if the scene begins with narration; fold mid-conversation system messages).
2. **Quick A/B toggles on `/v1/responses` (no extra rebuild needed):**
   - Test **Structured Output Mode → Prompt-only + Repair** (omits `text.format`) + **`prompt_cache_key` OFF** across 2–3 consecutive turns.
3. **Optional:** Export one failed `gemini_native` Inspector JSON to confirm whether ModelGo returned `403`/`404` vs `400`, and evaluate adding `stream: true` support for `/v1/responses` if alternating roles + `prompt_only_repair` still don't stabilize cache hits.

---

## 8. Update (2026-12-28) — Full SillyTavern `/v1/responses` Parity Implemented

All four remaining differences vs. SillyTavern's working `/v1/responses` flow are now configurable directly in **Settings → Narrator**:

1. **SillyTavern-style Prompt Post-Processing (`src/engine/promptBuilder.ts`, `src/types/llm.ts`, `src/components/LlmSettingsPanels.tsx`):**
   - Added `promptPostProcessing` (`none` / `merge` / `semi_strict` / `strict`, default `none`, migrated in `src/store/llmSettings.ts`).
   - Under **Semi-strict** / **Strict**, `buildConversationTurns` replays `state.feed` as immutable alternating `user` (player speech) / `assistant` (narration, NPC speech, dice, combat, quests) turns and suppresses the separate `blk_history_recent` tail. Once the other role speaks, every prior turn stays byte-for-byte frozen on every subsequent turn.
   - The current unanswered player turn is placed at the start of the final `user` message (before `LIVE STATE`, `SCENE SNAPSHOT`, `<relevant_codex>`, and `PLAYER INPUT`) followed by a static JSON envelope reminder (`Reply with the STRICT JSON turn envelope only.`), so next turn's closed `user` message is an exact byte-prefix of this turn's final `user` message.
   - Under **Strict**, `applyPromptPostProcessing` also folds any mid-chat `system` blocks into `user`, merges consecutive same-role messages, and prepends a static `[Start a new chat]` `user` opener whenever the scene begins with narration (`system → user → assistant → … → user`).
   - Updated `src/engine/llmClient.ts` so `/v1/responses` emits `{ role: "assistant", content }` items in `input[]` (matching ModelGo's documented multi-turn Responses format) rather than flattening them to `user`.
2. **SSE Streaming Support (`customOai.stream` + `parseSseResponseBody` in `src/engine/llmClient.ts`):**
   - Added a **Stream (SSE)** checkbox under Custom OAI-Compat settings (default `false`; also auto-handles `{"stream": true}` in Extra Body JSON).
   - Parses buffered SSE responses for OpenAI Responses (including ModelGo's data-only SSE without `event:` headers + trailing `data: [DONE]`, extracting `response.output_text.delta`, `response.completed.response.usage`, and mid-stream `error` / `response.failed` frames), OpenAI Chat Completions (with automatic `stream_options: { include_usage: true }`), and Gemini Native (`:streamGenerateContent?alt=sse`).
3. **ModelGo Docs Findings Confirmed:**
   - ModelGo's Google Gemini docs confirm that models without the native entrypoint return `400` on `:generateContent` — confirming `/v1/responses` is the right endpoint for `gemini-helium` on ModelGo.
   - ModelGo's Responses docs confirm standard multi-turn `input` uses alternating `{"role": "user", "content": ...}` / `{"role": "assistant", "content": ...}` objects.
4. **Verification:**
   - **53/53 Vitest tests pass** (including multi-turn byte-prefix assertions for `strict`/`semi_strict`, `/v1/responses` `assistant` role preservation, ModelGo data-only Responses SSE + mid-stream errors, Chat Completions SSE, Gemini Native SSE, and settings migration), `tsc -b --noEmit`, `vite build`, and `npm run cap:sync` all clean.
   - Rebuilt and verified `artifacts/android/TADV-0.3.0-debug.apk` (v1/v2 signed, zipaligned, `4,714,701` bytes, SHA-256 `cf60881d0e247d60b0700e27f9fb026458b82fd129be7d68cfe7e941c239fd52`).

### Recommended Test Recipe on ModelGo (`gemini-helium` via `/v1/responses`)
To match SillyTavern's exact wire shape on **Settings → Narrator**:
1. **Endpoint Protocol:** `OpenAI Responses (/responses)`
2. **Prompt Post-Processing:** `Strict (alternating, user first)` (or `Semi-strict`)
3. **Structured Output:** `Prompt + Repair` (omits `text.format`)
4. **Stream (SSE):** **ON** (`stream: true`)
5. **`prompt_cache_key`:** **OFF** (then A/B toggle **ON** once cache hits stabilize)
6. Run **3 consecutive turns** (within ~1–2 minutes of each other, total input > 6,146 tokens) and check `input_tokens_details.cached_tokens` in the Request Inspector. Once steady hits are confirmed, re-enable **Structured Output → JSON Schema Mode** if desired to isolate whether `text.format` affects hit rate.

---

## 9. Resolution (2026-12-28, Confirmed on `7681384`)

**Status: Solved.** Prompt caching now hits reliably on `gemini-helium` via ModelGo `/v1/responses`.

### Root Cause Summary
1. **Message-role formatting was the decisive missing piece:** Even after eliminating sliding-window drift (`e359ee5`), rollover seams (`d576931`), and mutable `input[0]` (`4afb4df`), sending history as consecutive `role: "user"` blocks with **zero `assistant` turns** failed to sustain implicit cache hits on ModelGo `/v1/responses` → `gemini-helium`.
2. **SillyTavern-style Prompt Post-Processing (`Semi-strict` / `Strict`) fixed it:** Replaying the feed as cleanly formatted, immutable alternating `user` / `assistant` turns (with consecutive same-role messages merged, mid-chat system messages folded, and a static `user` opener under `Strict`) gives both ModelGo's gateway translator and Gemini 4's implicit cache cleanly structured, byte-identical per-turn prefixes.
3. **`text.format` (`json_schema`) was NOT a blocker:** Prior A/B testing confirmed toggling JSON Schema Mode made no difference to cache hit behavior — consistent with Google's Gemini 4 caching docs, which inject the `response_format` JSON schema right before the latest user turn (Step 4) without invalidating `system_instruction` or earlier conversation turns.

### Recommended Working Configuration (`gemini-helium` on ModelGo)
- **Endpoint Protocol:** `OpenAI Responses (/responses)`
- **Prompt Post-Processing:** `Strict (alternating, user first)` (or `Semi-strict`)
- **Structured Output:** `JSON Schema Mode` or `Prompt + Repair` (both cache-compatible)
- **Stream (SSE):** `ON` (matches SillyTavern's default transport)

