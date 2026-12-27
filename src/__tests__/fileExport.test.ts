import { describe, expect, it } from 'vitest';
import {
  buildInspectorExportFilename,
  buildInspectorExportPayload,
  redactSensitiveHeaders,
} from '../platform/fileExport';
import type { RequestInspectorRecord } from '../types/llm';

const SAMPLE_RECORD: RequestInspectorRecord = {
  id: 'insp-1',
  timestamp: Date.UTC(2026, 11, 27, 23, 15, 42),
  campaignId: 'camp-1',
  requestId: 'gw_6ecfaa92-057b-4fda-a5fb-883226a7c3c6',
  task: 'main_rp',
  profileName: 'ModelGo',
  model: 'gemini-helium',
  url: 'https://api.modelgo.ai/v1/responses',
  headers: {
    'Content-Type': 'application/json',
    Authorization: 'Bearer sk-secret-value-1234',
    'X-Custom-Header': 'ok',
  },
  payload: {
    model: 'gemini-helium',
    instructions: 'You are a narrator.',
    input: [{ role: 'user', content: 'Hello' }],
    max_output_tokens: 2048,
  },
  blockBreakdown: [
    {
      id: 'sys',
      label: 'System Rules & JSON Contract',
      tier: 'static',
      cacheable: true,
      estTokens: 1957,
      hash: '902c5eda',
    },
  ],
  prefixDiffs: [
    {
      blockId: 'sys',
      label: 'System Rules & JSON Contract',
      tier: 'static',
      changed: false,
      prevHash: '902c5eda',
      nextHash: '902c5eda',
      estTokens: 1957,
    },
  ],
  rawUsage: {
    input_tokens: 8108,
    input_tokens_details: { cached_tokens: 0, cached_creation_tokens: 0 },
    output_tokens: 2087,
  },
  rawResponse: '{"segments":[]}',
};

describe('Inspector JSON export helpers', () => {
  it('builds a filesystem-safe filename with task, requestId, and UTC timestamp', () => {
    const filename = buildInspectorExportFilename(SAMPLE_RECORD);
    expect(filename).toBe('maverick-inspector-main_rp-gw_6ecfaa92-057b-4fda-a5fb-883226a7c3c6-20261227-231542.json');
    expect(filename).toMatch(/^[A-Za-z0-9._-]+\.json$/);
  });

  it('omits requestId segment cleanly when absent', () => {
    const filename = buildInspectorExportFilename({ ...SAMPLE_RECORD, requestId: undefined });
    expect(filename).toBe('maverick-inspector-main_rp-20261227-231542.json');
  });

  it('redacts unredacted sensitive headers while preserving already-redacted and safe headers', () => {
    const redacted = redactSensitiveHeaders({
      Authorization: 'Bearer sk-live-secret',
      'X-API-Key': 'raw-key',
      'X-Already-Redacted': 'Bearer sk-***1234',
      'Content-Type': 'application/json',
    });
    expect(redacted.Authorization).toBe('[redacted]');
    expect(redacted['X-API-Key']).toBe('[redacted]');
    expect(redacted['X-Already-Redacted']).toBe('Bearer sk-***1234');
    expect(redacted['Content-Type']).toBe('application/json');
  });

  it('wraps the full inspector record including payload, rawUsage, prefixDiffs, and rawResponse', () => {
    const exported = buildInspectorExportPayload(SAMPLE_RECORD);
    expect(exported.schemaVersion).toBe(1);
    expect(exported.app).toBe('Maverick');
    expect(exported.record.requestId).toBe(SAMPLE_RECORD.requestId);
    expect(exported.record.headers.Authorization).toBe('[redacted]');
    expect(exported.record.headers['Content-Type']).toBe('application/json');
    expect(exported.record.payload).toEqual(SAMPLE_RECORD.payload);
    expect(exported.record.rawUsage).toEqual(SAMPLE_RECORD.rawUsage);
    expect(exported.record.prefixDiffs).toEqual(SAMPLE_RECORD.prefixDiffs);
    expect(exported.record.rawResponse).toBe(SAMPLE_RECORD.rawResponse);
  });
});
