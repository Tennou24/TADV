import { Capacitor, CapacitorHttp } from '@capacitor/core';
import {
  ApiProfile,
  BlockTelemetry,
  LlmTaskKind,
  ModelOption,
  PrefixHashDiff,
  RequestInspectorRecord,
  TurnUsageRecord,
} from '../types/llm';
import { BuiltChatMessage, isAnthropicModel } from './promptBuilder';

export interface LlmCallResult {
  ok: boolean;
  rawText: string;
  finishReason?: string;
  error?: string;
  usage: TurnUsageRecord;
  inspector: RequestInspectorRecord;
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Parses a buffered Server-Sent Events (SSE) response body into the equivalent
 * non-streaming JSON response shape so downstream text/usage/error extraction stays unified.
 * Handles standard OpenAI SSE, ModelGo's data-only Responses SSE (no `event:` lines + `[DONE]`),
 * Chat Completions SSE, and Gemini `:streamGenerateContent?alt=sse`.
 */
export function parseSseResponseBody(
  rawBodyText: string,
  protocol: 'chat_completions' | 'responses' | 'gemini_native',
): Record<string, unknown> {
  const frames: Array<{ event?: string; data: Record<string, unknown> }> = [];
  let lastEvent: string | undefined;
  for (const rawLine of rawBodyText.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      lastEvent = undefined;
      continue;
    }
    if (trimmed.startsWith('event:')) {
      lastEvent = trimmed.slice(6).trim().toLowerCase();
      continue;
    }
    if (!trimmed.startsWith('data:')) continue;
    const dataStr = trimmed.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') continue;
    const parsed = safeParseJsonObject(dataStr);
    if (Object.keys(parsed).length > 0) frames.push({ event: lastEvent, data: parsed });
  }
  if (frames.length === 0) return {};

  if (protocol === 'responses') {
    let deltaText = '';
    let sawReasoning = false;
    let completedResponse: Record<string, unknown> | undefined;
    let streamError: unknown;

    for (const { event, data: frame } of frames) {
      const fType = typeof frame.type === 'string' ? frame.type : (event ?? '');
      if (fType === 'response.output_text.delta' && typeof frame.delta === 'string') {
        deltaText += frame.delta;
      } else if (fType.startsWith('response.reasoning')) {
        sawReasoning = true;
      } else if (
        (fType === 'response.completed' || fType === 'response.incomplete') &&
        frame.response &&
        typeof frame.response === 'object' &&
        !Array.isArray(frame.response)
      ) {
        completedResponse = frame.response as Record<string, unknown>;
      } else if (fType === 'response.failed') {
        const resp = frame.response as { error?: unknown } | undefined;
        streamError = resp?.error ?? frame.error ?? { message: 'Streamed response failed.' };
      } else if (fType === 'error' || frame.error !== undefined) {
        streamError = frame.error ?? frame;
      }
    }

    const assembled: Record<string, unknown> = completedResponse ? { ...completedResponse } : {};
    if (deltaText && typeof assembled.output_text !== 'string') {
      const hasOutputText =
        Array.isArray(assembled.output) &&
        assembled.output.some(
          (item) =>
            item &&
            typeof item === 'object' &&
            (item as { type?: string }).type === 'message' &&
            Array.isArray((item as { content?: unknown[] }).content) &&
            ((item as { content: unknown[] }).content).some(
              (p) =>
                p &&
                typeof p === 'object' &&
                typeof (p as { text?: unknown }).text === 'string' &&
                ((p as { text: string }).text.length > 0),
            ),
        );
      if (!hasOutputText) {
        assembled.output_text = deltaText;
      }
    }
    if (!completedResponse && sawReasoning && !deltaText) {
      assembled.output = [{ type: 'reasoning' }];
    }
    if (streamError !== undefined) {
      assembled.error = streamError;
    }
    return assembled;
  }

  if (protocol === 'gemini_native') {
    const textParts: string[] = [];
    let sawReasoning = false;
    let finishReason: string | undefined;
    let usageMetadata: unknown;
    let streamError: unknown;

    for (const { event, data: frame } of frames) {
      if (event === 'error' || frame.error !== undefined) streamError = frame.error ?? frame;
      if (frame.usageMetadata !== undefined) usageMetadata = frame.usageMetadata;
      const candidates = Array.isArray(frame.candidates) ? frame.candidates : [];
      const first = (candidates[0] ?? {}) as {
        finishReason?: string;
        content?: { parts?: Array<{ text?: unknown; thought?: unknown }> };
      };
      if (typeof first.finishReason === 'string') finishReason = first.finishReason;
      const parts = Array.isArray(first.content?.parts) ? first.content.parts : [];
      for (const part of parts) {
        if (!part || typeof part !== 'object') continue;
        if (part.thought === true) {
          sawReasoning = true;
          continue;
        }
        if (typeof part.text === 'string') textParts.push(part.text);
      }
    }

    const outParts: Array<Record<string, unknown>> = [];
    if (sawReasoning) outParts.push({ thought: true, text: '' });
    if (textParts.length > 0) outParts.push({ text: textParts.join('') });
    return {
      ...(streamError !== undefined ? { error: streamError } : {}),
      candidates: [{ finishReason, content: { parts: outParts } }],
      ...(usageMetadata !== undefined ? { usageMetadata } : {}),
    };
  }

  // OpenAI Chat Completions SSE
  let contentText = '';
  let reasoningText = '';
  let finishReason: string | undefined;
  let usage: unknown;
  let streamError: unknown;

  for (const { event, data: frame } of frames) {
    if (event === 'error' || frame.error !== undefined) streamError = frame.error ?? frame;
    if (frame.usage !== undefined && frame.usage !== null) usage = frame.usage;
    const choices = Array.isArray(frame.choices) ? frame.choices : [];
    const first = (choices[0] ?? {}) as {
      finish_reason?: string | null;
      delta?: { content?: unknown; reasoning?: unknown; reasoning_content?: unknown };
    };
    if (typeof first.finish_reason === 'string') finishReason = first.finish_reason;
    if (typeof first.delta?.content === 'string') {
      contentText += first.delta.content;
    } else if (Array.isArray(first.delta?.content)) {
      for (const part of first.delta.content) {
        if (typeof part === 'string') {
          contentText += part;
        } else if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          contentText += (part as { text: string }).text;
        }
      }
    }
    if (typeof first.delta?.reasoning === 'string') reasoningText += first.delta.reasoning;
    if (typeof first.delta?.reasoning_content === 'string') reasoningText += first.delta.reasoning_content;
  }

  return {
    ...(streamError !== undefined ? { error: streamError } : {}),
    choices: [
      {
        finish_reason: finishReason,
        message: {
          content: contentText,
          ...(reasoningText ? { reasoning: reasoningText } : {}),
        },
      },
    ],
    ...(usage !== undefined ? { usage } : {}),
  };
}

export function formatUsagePill(usage: TurnUsageRecord): string {
  const totalIn = usage.freshInputTokens + usage.cachedReadTokens + usage.cacheWriteTokens;
  const inLabel = totalIn >= 1000 ? `${(totalIn / 1000).toFixed(1)}k` : `${totalIn}`;
  const costLabel = usage.costUsd > 0 ? ` · $${usage.costUsd.toFixed(4)}` : '';
  return `${inLabel} in (${usage.hitRatePct}% cached) · ${usage.outputTokens} out${costLabel}`;
}

function extractUsageTelemetry(
  json: Record<string, unknown>,
  profile: ApiProfile,
  task: LlmTaskKind,
  estInputTokens: number,
  hasExplicitCache: boolean,
  cacheableEstTokens = 0,
): TurnUsageRecord {
  const u = ((json.usage ?? json.usageMetadata ?? {}) as Record<string, unknown>);
  const promptDetails = (u.prompt_tokens_details ?? u.input_tokens_details ?? {}) as Record<string, unknown>;
  const completionDetails = (u.completion_tokens_details ?? u.output_tokens_details ?? {}) as Record<string, unknown>;

  const hasPromptTokens = u.prompt_tokens !== undefined || u.promptTokenCount !== undefined;
  const cachedReadTokens =
    Number(
      promptDetails.cached_tokens ??
        u.cache_read_input_tokens ??
        u.cached_tokens ??
        u.cachedContentTokenCount ??
        u.prompt_cache_hit_tokens ??
        0,
    ) || 0;
  const cacheWriteTokens =
    Number(
      promptDetails.cache_write_tokens ??
        u.cache_creation_input_tokens ??
        0,
    ) || 0;

  // OpenRouter/OpenAI Chat prompt_tokens, OpenAI Responses input_tokens, and Gemini usageMetadata.promptTokenCount
  // all include cached tokens; only Anthropic-direct Messages input_tokens excludes cache_read/cache_creation.
  const isAnthropicDirectUsage =
    !hasPromptTokens &&
    u.input_tokens !== undefined &&
    u.input_tokens_details === undefined &&
    (u.cache_read_input_tokens !== undefined || u.cache_creation_input_tokens !== undefined);
  const rawInputTokens =
    Number(u.prompt_tokens ?? u.input_tokens ?? u.promptTokenCount ?? estInputTokens) || 0;
  const freshInputTokens = isAnthropicDirectUsage
    ? Math.max(0, rawInputTokens)
    : Math.max(0, rawInputTokens - cachedReadTokens - cacheWriteTokens);
  const promptTokens = isAnthropicDirectUsage
    ? freshInputTokens + cachedReadTokens + cacheWriteTokens
    : rawInputTokens;

  const thoughtsTokens = Number(u.thoughtsTokenCount ?? 0) || 0;
  const candidatesTokens = Number(u.candidatesTokenCount ?? 0) || 0;
  const outputTokens =
    u.completion_tokens !== undefined || u.output_tokens !== undefined
      ? Number(u.completion_tokens ?? u.output_tokens ?? 0) || 0
      : candidatesTokens + thoughtsTokens;
  const reasoningTokens = Number(completionDetails.reasoning_tokens ?? thoughtsTokens) || 0;
  const totalTokens =
    Number(u.total_tokens ?? u.totalTokenCount ?? promptTokens + outputTokens) || 0;

  let costUsd = Number(u.cost ?? 0) || 0;
  const cacheDiscountUsd = Number(u.cache_discount ?? 0) || 0;

  // Estimate cost for Custom OAI-Compat profiles if user entered $/1M rates
  if (costUsd === 0 && profile.provider === 'custom_oai') {
    const r = profile.customOai;
    costUsd =
      (freshInputTokens / 1_000_000) * r.inputRatePer1M +
      (cachedReadTokens / 1_000_000) * r.cachedRatePer1M +
      (outputTokens / 1_000_000) * r.outputRatePer1M;
  }

  const denom = Math.max(1, freshInputTokens + cachedReadTokens + cacheWriteTokens);
  const hitRatePct = Math.round((cachedReadTokens / denom) * 100);

  let cacheFloorWarning: string | undefined;
  const measuredPrefixTokens = cacheableEstTokens > 0 ? cacheableEstTokens : promptTokens;
  if (hasExplicitCache && cachedReadTokens === 0 && cacheWriteTokens === 0 && measuredPrefixTokens < 1024) {
    cacheFloorWarning = `Cacheable prefix (~${measuredPrefixTokens} tok) is under provider cache floor (~1,024–4,096 tok) — 0 cached tokens expected until lore/history grows.`;
  }

  return {
    id: `use_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    task,
    profileName: profile.name,
    model: profile.model,
    freshInputTokens,
    cachedReadTokens,
    cacheWriteTokens,
    outputTokens,
    reasoningTokens,
    totalTokens,
    costUsd: Number(costUsd.toFixed(6)),
    cacheDiscountUsd: Number(cacheDiscountUsd.toFixed(6)),
    hitRatePct,
    cacheFloorWarning,
  };
}

function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'authorization') {
      out[k] = v ? 'Bearer ••••' : '';
    } else if (k.toLowerCase().includes('key') || k.toLowerCase().includes('token')) {
      out[k] = '••••';
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function callLlmChatCompletion(options: {
  profile: ApiProfile;
  task: LlmTaskKind;
  campaignId: string;
  messages: BuiltChatMessage[];
  blockBreakdown: BlockTelemetry[];
  prefixDiffs: PrefixHashDiff[];
  totalEstTokens: number;
  cacheableEstTokens?: number;
  hasExplicitCacheBreakpoints: boolean;
  useAutoCache?: boolean;
  strictIsolated?: boolean;
  minMaxTokens?: number;
}): Promise<LlmCallResult> {
  const {
    profile,
    task,
    campaignId,
    messages,
    blockBreakdown,
    prefixDiffs,
    totalEstTokens,
    cacheableEstTokens = 0,
    hasExplicitCacheBreakpoints,
    useAutoCache = false,
    strictIsolated,
    minMaxTokens,
  } = options;

  const extraBody = safeParseJsonObject(profile.extraBodyJson);
  const wantStream =
    (profile.provider === 'custom_oai' && Boolean(profile.customOai.stream)) ||
    extraBody.stream === true;

  const base = profile.baseUrl.replace(/\/+$/, '');
  const isGeminiNative =
    profile.provider === 'custom_oai' &&
    (profile.customOai.apiProtocol === 'gemini_native' ||
      base.endsWith(':generateContent') ||
      base.endsWith(':streamGenerateContent'));
  const isResponsesApi =
    !isGeminiNative &&
    profile.provider === 'custom_oai' &&
    (profile.customOai.apiProtocol === 'responses' || base.endsWith('/responses'));
  const activeProtocol: 'chat_completions' | 'responses' | 'gemini_native' = isGeminiNative
    ? 'gemini_native'
    : isResponsesApi
      ? 'responses'
      : 'chat_completions';
  const normalizedBase = base.endsWith('/chat/completions')
    ? base.slice(0, -'/chat/completions'.length)
    : base.endsWith('/responses')
      ? base.slice(0, -'/responses'.length)
      : base;
  const geminiRoot = normalizedBase.replace(/\/v1beta$/, '').replace(/\/v1$/, '');
  const url = isGeminiNative
    ? base.endsWith(':generateContent') || base.endsWith(':streamGenerateContent')
      ? wantStream && base.endsWith(':generateContent')
        ? `${base.slice(0, -':generateContent'.length)}:streamGenerateContent?alt=sse`
        : base
      : wantStream
        ? `${geminiRoot}/v1beta/models/${encodeURIComponent(profile.model.trim())}:streamGenerateContent?alt=sse`
        : `${geminiRoot}/v1beta/models/${encodeURIComponent(profile.model.trim())}:generateContent`
    : isResponsesApi
      ? `${normalizedBase}/responses`
      : `${normalizedBase}/chat/completions`;

  const customHeaders = safeParseJsonObject(profile.customHeadersJson);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...Object.fromEntries(Object.entries(customHeaders).map(([k, v]) => [k, String(v)])),
  };

  if (profile.apiKey.trim()) {
    if (isGeminiNative) {
      headers['x-goog-api-key'] = profile.apiKey.trim();
    } else {
      headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
    }
  }
  if (profile.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://maverick.local';
    headers['X-Title'] = 'Maverick RP';
    if (profile.openrouter.xOpenRouterCache) {
      headers['X-OpenRouter-Cache'] = 'true';
    }
  }

  const effectiveMaxTokens =
    typeof minMaxTokens === 'number' && minMaxTokens > 0
      ? Math.max(profile.maxTokens || 900, minMaxTokens)
      : profile.maxTokens;
  const isRpTurnTask = task === 'main_rp' || task === 'intent_parser';
  const rpEnvelopeSchema = {
    type: 'object',
    properties: {
      segments: { type: 'array' },
      engine_ops: { type: 'array' },
      codex_ops: { type: 'array' },
      roll_request: { type: ['object', 'null'] },
      turn_cost: { type: 'string', enum: ['free', 'action'] },
    },
    required: ['segments', 'turn_cost'],
  };
  const geminiRpEnvelopeSchema = {
    type: 'OBJECT',
    properties: {
      segments: { type: 'ARRAY', items: { type: 'OBJECT' } },
      engine_ops: { type: 'ARRAY', items: { type: 'OBJECT' } },
      codex_ops: { type: 'ARRAY', items: { type: 'OBJECT' } },
      roll_request: { type: 'OBJECT', nullable: true },
      turn_cost: { type: 'STRING', enum: ['free', 'action'] },
    },
    required: ['segments', 'turn_cost'],
  };

  const extractMsgText = (msg: BuiltChatMessage): string =>
    typeof msg.content === 'string'
      ? msg.content
      : msg.content.map((p) => p.text).join('\n');

  let payload: Record<string, unknown>;
  if (isGeminiNative) {
    const systemParts: string[] = [];
    const contents: { role: 'user' | 'model'; parts: { text: string }[] }[] = [];
    let passedLeadingSystem = false;
    for (const msg of messages) {
      const text = extractMsgText(msg);
      if (!text.trim()) continue;
      if (msg.role === 'system' && !passedLeadingSystem) {
        systemParts.push(text);
      } else {
        passedLeadingSystem = true;
        contents.push({
          role: (msg.role as string) === 'assistant' ? 'model' : 'user',
          parts: [{ text }],
        });
      }
    }

    const generationConfig: Record<string, unknown> = {
      temperature: profile.temperature,
      topP: profile.topP,
      maxOutputTokens: effectiveMaxTokens,
    };

    if (profile.structuredOutputMode === 'json_object') {
      generationConfig.responseMimeType = 'application/json';
    } else if (profile.structuredOutputMode === 'json_schema') {
      generationConfig.responseMimeType = 'application/json';
      if (isRpTurnTask) {
        generationConfig.responseSchema = geminiRpEnvelopeSchema;
      }
    }

    if (extraBody.reasoning_effort !== undefined) {
      generationConfig.thinkingConfig = {
        thinkingLevel: String(extraBody.reasoning_effort).toUpperCase(),
      };
    }
    if (extraBody.thinkingConfig && typeof extraBody.thinkingConfig === 'object' && !Array.isArray(extraBody.thinkingConfig)) {
      generationConfig.thinkingConfig = {
        ...((generationConfig.thinkingConfig as Record<string, unknown>) ?? {}),
        ...(extraBody.thinkingConfig as Record<string, unknown>),
      };
    }
    if (extraBody.generationConfig && typeof extraBody.generationConfig === 'object' && !Array.isArray(extraBody.generationConfig)) {
      Object.assign(generationConfig, extraBody.generationConfig as Record<string, unknown>);
    }

    const extraTopLevel: Record<string, unknown> = {};
    const disallowedGeminiKeys = new Set([
      'reasoning_effort',
      'thinkingConfig',
      'generationConfig',
      'cachedContent',
      'serviceTier',
      'store',
      'prompt_cache_key',
      'stream',
    ]);
    for (const [k, v] of Object.entries(extraBody)) {
      if (!disallowedGeminiKeys.has(k)) extraTopLevel[k] = v;
    }

    payload = {
      ...(systemParts.length > 0
        ? { systemInstruction: { parts: [{ text: systemParts.join('\n\n') }] } }
        : {}),
      contents,
      generationConfig,
      ...extraTopLevel,
    };
  } else if (isResponsesApi) {
    const instructionParts: string[] = [];
    const inputItems: { role: 'user' | 'assistant' | 'developer'; content: string }[] = [];
    let passedLeadingSystem = false;
    for (const msg of messages) {
      const text = extractMsgText(msg);
      if (!text.trim()) continue;
      if (msg.role === 'system' && !passedLeadingSystem) {
        instructionParts.push(text);
      } else {
        passedLeadingSystem = true;
        inputItems.push({
          role: msg.role === 'system' ? 'developer' : msg.role,
          content: text,
        });
      }
    }

    const mappedExtra = { ...extraBody };
    if (mappedExtra.reasoning_effort !== undefined && mappedExtra.reasoning === undefined) {
      mappedExtra.reasoning = { effort: String(mappedExtra.reasoning_effort) };
      delete mappedExtra.reasoning_effort;
    }

    payload = {
      model: profile.model,
      ...(instructionParts.length > 0 ? { instructions: instructionParts.join('\n\n') } : {}),
      input: inputItems,
      temperature: profile.temperature,
      top_p: profile.topP,
      max_output_tokens: effectiveMaxTokens,
      ...mappedExtra,
    };

    if (wantStream && payload.stream === undefined) {
      payload.stream = true;
    }

    if (profile.structuredOutputMode === 'json_object') {
      payload.text = { format: { type: 'json_object' } };
    } else if (profile.structuredOutputMode === 'json_schema') {
      payload.text = {
        format: isRpTurnTask
          ? {
              type: 'json_schema',
              name: 'tadv_turn_envelope',
              strict: false,
              schema: rpEnvelopeSchema,
            }
          : { type: 'json_object' },
      };
    }

    if (profile.customOai.promptCacheKey && campaignId.trim()) {
      payload.prompt_cache_key = `${campaignId}:${task}`;
    }
    const cacheOpts = safeParseJsonObject(profile.customOai.cacheOptionsJson);
    if (Object.keys(cacheOpts).length > 0) {
      Object.assign(payload, cacheOpts);
    }
  } else {
    payload = {
      model: profile.model,
      messages,
      temperature: profile.temperature,
      top_p: profile.topP,
      max_tokens: effectiveMaxTokens,
      ...extraBody,
    };

    if (profile.frequencyPenalty !== 0) payload.frequency_penalty = profile.frequencyPenalty;
    if (profile.presencePenalty !== 0) payload.presence_penalty = profile.presencePenalty;

    if (profile.structuredOutputMode === 'json_object') {
      payload.response_format = { type: 'json_object' };
    } else if (profile.structuredOutputMode === 'json_schema') {
      if (isRpTurnTask) {
        payload.response_format = {
          type: 'json_schema',
          json_schema: {
            name: 'tadv_turn_envelope',
            strict: false,
            schema: rpEnvelopeSchema,
          },
        };
      } else {
        // Non-RP tasks (World Builder, Director Beat, Sheet Gen, Compaction) use their own JSON schema,
        // never the RP turn envelope schema.
        payload.response_format = { type: 'json_object' };
      }
    }

    if (profile.provider === 'openrouter') {
      if (profile.openrouter.stickySessionId && campaignId.trim()) {
        payload.session_id = campaignId.trim().slice(0, 256);
      }
      // In Auto mode, Anthropic uses top-level cache_control (advances automatically each turn).
      // Gemini 2.5+, OpenAI, DeepSeek, Grok, Moonshot, Groq, and Z.AI use free implicit caching with no marker.
      if (useAutoCache && isAnthropicModel(profile.model) && !hasExplicitCacheBreakpoints) {
        payload.cache_control =
          profile.openrouter.ttl === '1h'
            ? { type: 'ephemeral', ttl: '1h' }
            : { type: 'ephemeral' };
      }
      const orderList = profile.openrouter.providerOrder
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (orderList.length > 0) {
        payload.provider = { order: orderList };
      }
    } else {
      if (wantStream && payload.stream === undefined) {
        payload.stream = true;
      }
      if (profile.customOai.promptCacheKey && campaignId.trim()) {
        payload.prompt_cache_key = `${campaignId}:${task}`;
      }
      // OpenAI-compatible servers reject stream_options on non-streaming requests.
      if (profile.customOai.includeUsage && payload.stream === true) {
        payload.stream_options = { include_usage: true };
      }
      const cacheOpts = safeParseJsonObject(profile.customOai.cacheOptionsJson);
      if (Object.keys(cacheOpts).length > 0) {
        Object.assign(payload, cacheOpts);
      }
    }
  }

  const inspectorId = `insp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const redactedHeaders = redactHeaders(headers);

  let status = 0;
  let responseJson: Record<string, unknown> = {};
  let rawBodyText = '';
  let contentType = '';
  let requestId: string | undefined;

  try {
    if (Capacitor.isNativePlatform()) {
      const nativeRes = await CapacitorHttp.request({
        url,
        method: 'POST',
        headers,
        data: payload,
      });
      status = nativeRes.status;
      if (nativeRes.headers && typeof nativeRes.headers === 'object') {
        const entry = Object.entries(nativeRes.headers).find(
          ([k]) => k.toLowerCase() === 'x-request-id' || k.toLowerCase() === 'request-id',
        );
        if (entry && entry[1]) requestId = String(entry[1]);
        const ctEntry = Object.entries(nativeRes.headers).find(
          ([k]) => k.toLowerCase() === 'content-type',
        );
        if (ctEntry && ctEntry[1]) contentType = String(ctEntry[1]);
      }
      if (typeof nativeRes.data === 'string') {
        rawBodyText = nativeRes.data;
      } else if (nativeRes.data && typeof nativeRes.data === 'object') {
        responseJson = nativeRes.data as Record<string, unknown>;
        rawBodyText = JSON.stringify(nativeRes.data);
      }
    } else {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      status = res.status;
      requestId = res.headers.get('x-request-id') ?? res.headers.get('request-id') ?? undefined;
      contentType = res.headers.get('content-type') ?? '';
      rawBodyText = await res.text();
    }
  } catch (err) {
    const errMsg =
      err instanceof Error
        ? err.message
        : 'Network error (check URL or CORS; Android APK uses Capacitor native HTTP).';
    const emptyUsage = extractUsageTelemetry(
      {},
      profile,
      task,
      totalEstTokens,
      hasExplicitCacheBreakpoints,
      cacheableEstTokens,
    );
    return {
      ok: false,
      rawText: rawBodyText,
      error: errMsg,
      usage: emptyUsage,
      inspector: {
        id: inspectorId,
        timestamp: Date.now(),
        campaignId,
        strictIsolated,
        task,
        profileName: profile.name,
        model: profile.model,
        url,
        headers: redactedHeaders,
        payload,
        blockBreakdown,
        prefixDiffs,
        rawResponse: rawBodyText || errMsg,
        parseError: errMsg,
        usage: emptyUsage,
      },
    };
  }

  if (Object.keys(responseJson).length === 0 && rawBodyText) {
    const isSseBody =
      contentType.toLowerCase().includes('text/event-stream') ||
      (!/^\s*[{[]/.test(rawBodyText) && /^\s*(?:event:|data:)/m.test(rawBodyText));
    responseJson = isSseBody
      ? parseSseResponseBody(rawBodyText, activeProtocol)
      : safeParseJsonObject(rawBodyText);
  }

  const rawUsageSource = responseJson.usage ?? responseJson.usageMetadata;
  const rawUsage =
    rawUsageSource && typeof rawUsageSource === 'object' && !Array.isArray(rawUsageSource)
      ? (rawUsageSource as Record<string, unknown>)
      : undefined;

  if (status < 200 || status >= 300 || (responseJson.error !== undefined && responseJson.error !== null)) {
    const errObj = responseJson.error as { message?: string } | string | undefined;
    const msg =
      typeof errObj === 'string'
        ? errObj
        : errObj?.message ?? `HTTP ${status}: ${rawBodyText.slice(0, 200)}`;
    const usage = extractUsageTelemetry(
      responseJson,
      profile,
      task,
      totalEstTokens,
      hasExplicitCacheBreakpoints,
      cacheableEstTokens,
    );
    return {
      ok: false,
      rawText: rawBodyText,
      error: msg,
      usage,
      inspector: {
        id: inspectorId,
        timestamp: Date.now(),
        campaignId,
        strictIsolated,
        requestId,
        task,
        profileName: profile.name,
        model: profile.model,
        url,
        headers: redactedHeaders,
        payload,
        blockBreakdown,
        prefixDiffs,
        rawUsage,
        rawResponse: rawBodyText,
        parseError: msg,
        usage,
      },
    };
  }

  let finishReason: string | undefined;
  let textContent = '';
  let reasoningOnly = false;

  if (isGeminiNative) {
    const candidates = Array.isArray(responseJson.candidates) ? responseJson.candidates : [];
    const firstCandidate = (candidates[0] ?? {}) as {
      finishReason?: string;
      content?: { parts?: Array<{ text?: unknown; thought?: unknown }> };
    };
    const rawFinish = typeof firstCandidate.finishReason === 'string' ? firstCandidate.finishReason : undefined;
    finishReason =
      rawFinish === 'MAX_TOKENS'
        ? 'length'
        : rawFinish === 'STOP'
          ? 'stop'
          : rawFinish;
    const parts = Array.isArray(firstCandidate.content?.parts) ? firstCandidate.content.parts : [];
    const textParts: string[] = [];
    let sawReasoning = false;
    for (const part of parts) {
      if (!part || typeof part !== 'object') continue;
      if (part.thought === true) {
        sawReasoning = true;
        continue;
      }
      if (typeof part.text === 'string') {
        textParts.push(part.text);
      }
    }
    textContent = textParts.join('\n');
    reasoningOnly = !textContent.trim() && sawReasoning;
  } else if (isResponsesApi) {
    const incompleteDetails = responseJson.incomplete_details as { reason?: string } | undefined;
    finishReason =
      typeof incompleteDetails?.reason === 'string'
        ? incompleteDetails.reason === 'max_output_tokens'
          ? 'length'
          : incompleteDetails.reason
        : typeof responseJson.status === 'string'
          ? responseJson.status
          : undefined;
    if (typeof responseJson.output_text === 'string' && responseJson.output_text.trim()) {
      textContent = responseJson.output_text;
    } else if (Array.isArray(responseJson.output)) {
      const textParts: string[] = [];
      let sawReasoning = false;
      for (const item of responseJson.output) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as { type?: string; content?: unknown[] };
        if (rec.type === 'reasoning') {
          sawReasoning = true;
          continue;
        }
        if (rec.type === 'message' && Array.isArray(rec.content)) {
          for (const part of rec.content) {
            if (!part || typeof part !== 'object') continue;
            const p = part as { type?: string; text?: unknown };
            if ((p.type === 'output_text' || p.type === 'text') && typeof p.text === 'string') {
              textParts.push(p.text);
            }
          }
        }
      }
      textContent = textParts.join('\n');
      reasoningOnly = !textContent.trim() && sawReasoning;
    }
  } else {
    const choices = Array.isArray(responseJson.choices) ? responseJson.choices : [];
    const firstChoice = (choices[0] ?? {}) as {
      finish_reason?: string;
      message?: {
        content?: string | unknown[] | null;
        reasoning?: string | null;
        reasoning_content?: string | null;
      };
    };
    finishReason = typeof firstChoice.finish_reason === 'string' ? firstChoice.finish_reason : undefined;
    const rawContent = firstChoice.message?.content;
    textContent =
      typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent
              .map((part) => (part && typeof part === 'object' && 'text' in part ? String((part as { text: unknown }).text) : ''))
              .join('\n')
          : '';

    reasoningOnly =
      !textContent.trim() &&
      Boolean(
        (typeof firstChoice.message?.reasoning === 'string' && firstChoice.message.reasoning.trim()) ||
        (typeof firstChoice.message?.reasoning_content === 'string' && firstChoice.message.reasoning_content.trim()),
      );
  }

  const usage = extractUsageTelemetry(
    responseJson,
    profile,
    task,
    totalEstTokens,
    hasExplicitCacheBreakpoints,
    cacheableEstTokens,
  );

  if (reasoningOnly) {
    const reasonErr =
      finishReason === 'length'
        ? `Model spent all ${effectiveMaxTokens} max_tokens on internal reasoning and returned empty content. Increase Max Tokens or use a non-thinking model.`
        : 'Model returned reasoning text only with empty JSON content. Try increasing Max Tokens or switching Structured Output mode.';
    return {
      ok: false,
      rawText: textContent,
      finishReason,
      error: reasonErr,
      usage,
      inspector: {
        id: inspectorId,
        timestamp: Date.now(),
        campaignId,
        strictIsolated,
        requestId,
        task,
        profileName: profile.name,
        model: profile.model,
        url,
        headers: redactedHeaders,
        payload,
        blockBreakdown,
        prefixDiffs,
        rawUsage,
        rawResponse: rawBodyText.slice(0, 2000),
        parseError: reasonErr,
        usage,
      },
    };
  }

  return {
    ok: true,
    rawText: textContent,
    finishReason,
    usage,
    inspector: {
      id: inspectorId,
      timestamp: Date.now(),
      campaignId,
      strictIsolated,
      requestId,
      task,
      profileName: profile.name,
      model: profile.model,
      url,
      headers: redactedHeaders,
      payload,
      blockBreakdown,
      prefixDiffs,
      rawUsage,
      rawResponse: textContent,
      usage,
    },
  };
}

/**
 * Fetches available models from an OpenRouter or OpenAI-compatible `/models` endpoint.
 * Uses CapacitorHttp on Android to bypass CORS and falls back cleanly on any endpoint error.
 */
export async function fetchAvailableModels(
  profile: Pick<ApiProfile, 'baseUrl' | 'apiKey' | 'provider' | 'customHeadersJson' | 'customOai'>,
): Promise<{ ok: true; models: ModelOption[] } | { ok: false; error: string }> {
  const base = profile.baseUrl.trim().replace(/\/+$/, '');
  if (!base) {
    return { ok: false, error: 'Enter a Base URL before loading models.' };
  }
  const isGeminiNative =
    profile.provider === 'custom_oai' && profile.customOai?.apiProtocol === 'gemini_native';
  const trimmedBase = isGeminiNative
    ? base
        .replace(/\/(v1beta|v1)\/models\/[^/]+:generateContent$/, '/$1')
        .replace(/\/models\/[^/]+$/, '')
    : base.endsWith('/chat/completions')
      ? base.slice(0, -'/chat/completions'.length)
      : base.endsWith('/responses')
        ? base.slice(0, -'/responses'.length)
        : base.endsWith(':generateContent')
          ? base.replace(/\/v1beta\/models\/[^/]+:generateContent$/, '/v1').replace(/\/v1\/models\/[^/]+:generateContent$/, '/v1')
          : base.endsWith('/v1beta')
            ? `${base.slice(0, -'/v1beta'.length)}/v1`
            : base;
  const url = trimmedBase.endsWith('/models')
    ? trimmedBase
    : isGeminiNative && !/\/(v1beta|v1)$/.test(trimmedBase)
      ? `${trimmedBase}/v1beta/models`
      : `${trimmedBase}/models`;

  const customHeaders = safeParseJsonObject(profile.customHeadersJson);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...Object.fromEntries(Object.entries(customHeaders).map(([k, v]) => [k, String(v)])),
  };
  if (profile.apiKey.trim()) {
    if (isGeminiNative) {
      headers['x-goog-api-key'] = profile.apiKey.trim();
    } else {
      headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
    }
  }
  if (profile.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://maverick.local';
    headers['X-Title'] = 'Maverick RP';
  }

  let status = 0;
  let dataObj: Record<string, unknown> = {};
  let rawText = '';

  try {
    if (Capacitor.isNativePlatform()) {
      const nativeRes = await CapacitorHttp.request({
        url,
        method: 'GET',
        headers,
      });
      status = nativeRes.status;
      if (typeof nativeRes.data === 'string') {
        rawText = nativeRes.data;
        dataObj = safeParseJsonObject(nativeRes.data);
      } else if (nativeRes.data && typeof nativeRes.data === 'object') {
        dataObj = nativeRes.data as Record<string, unknown>;
      }
    } else {
      const res = await fetch(url, { method: 'GET', headers });
      status = res.status;
      rawText = await res.text();
      dataObj = safeParseJsonObject(rawText);
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error loading model list.',
    };
  }

  if (status < 200 || status >= 300) {
    const errObj = dataObj.error as { message?: string } | string | undefined;
    const msg =
      typeof errObj === 'string'
        ? errObj
        : errObj?.message ?? `HTTP ${status}: ${rawText.slice(0, 160)}`;
    return { ok: false, error: msg };
  }

  const rawList = Array.isArray(dataObj.data)
    ? dataObj.data
    : Array.isArray(dataObj.models)
      ? dataObj.models
      : [];

  const models: ModelOption[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawId = typeof rec.id === 'string' ? rec.id : typeof rec.name === 'string' ? rec.name : '';
    const id = isGeminiNative ? rawId.replace(/^models\//, '') : rawId;
    if (!id) continue;
    const name =
      typeof rec.displayName === 'string' && rec.displayName.trim()
        ? rec.displayName.trim()
        : typeof rec.name === 'string' && rec.name.trim()
          ? rec.name.trim()
          : id;
    const ctxRaw = rec.context_length ?? rec.max_context_length ?? rec.inputTokenLimit;
    const contextLength = typeof ctxRaw === 'number' && Number.isFinite(ctxRaw) ? ctxRaw : undefined;

    let pricingHint: string | undefined;
    const pricing = rec.pricing as Record<string, unknown> | undefined;
    if (pricing && (pricing.prompt !== undefined || pricing.completion !== undefined)) {
      const promptPer1M = Number(pricing.prompt ?? 0) * 1_000_000;
      const compPer1M = Number(pricing.completion ?? 0) * 1_000_000;
      if (Number.isFinite(promptPer1M) && Number.isFinite(compPer1M)) {
        pricingHint = promptPer1M === 0 && compPer1M === 0
          ? 'Free'
          : `$${promptPer1M.toFixed(2)}/$${compPer1M.toFixed(2)} /1M`;
      }
    }

    models.push({ id, name, contextLength, pricingHint });
  }

  models.sort((a, b) => a.id.localeCompare(b.id));
  if (models.length === 0) {
    return { ok: false, error: 'Endpoint responded, but no models were listed.' };
  }
  return { ok: true, models };
}
