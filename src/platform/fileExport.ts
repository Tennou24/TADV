import { Capacitor, registerPlugin } from '@capacitor/core';
import type { RequestInspectorRecord } from '../types/llm';

interface FileExportPluginInterface {
  saveFile(options: {
    filename: string;
    mimeType?: string;
    content: string;
  }): Promise<{ uri: string; filename: string; displayPath: string }>;
  shareFile(options: {
    filename: string;
    mimeType?: string;
    content: string;
  }): Promise<{ shared: boolean; filename: string }>;
}

const FileExport = registerPlugin<FileExportPluginInterface>('FileExport');

export interface ExportJsonResult {
  method: 'android_downloads' | 'android_share' | 'web_share' | 'web_download';
  label: string;
  cancelled?: boolean;
}

function sanitizeSegment(raw: string, maxLen = 40): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.slice(0, maxLen);
}

function formatUtcTimestamp(ts: number): string {
  const d = new Date(Number.isFinite(ts) ? ts : Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    d.getUTCFullYear(),
    pad(d.getUTCMonth() + 1),
    pad(d.getUTCDate()),
    '-',
    pad(d.getUTCHours()),
    pad(d.getUTCMinutes()),
    pad(d.getUTCSeconds()),
  ].join('');
}

export function buildInspectorExportFilename(record: RequestInspectorRecord): string {
  const taskPart = sanitizeSegment(record.task || 'request', 24) || 'request';
  const reqPart = record.requestId ? sanitizeSegment(record.requestId, 48) : '';
  const tsPart = formatUtcTimestamp(record.timestamp);
  const parts = ['maverick-inspector', taskPart, reqPart, tsPart].filter(Boolean);
  return `${parts.join('-')}.json`;
}

export function redactSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers ?? {})) {
    const lower = key.toLowerCase();
    const isSensitive =
      lower === 'authorization' ||
      lower === 'proxy-authorization' ||
      lower === 'cookie' ||
      lower.includes('api-key') ||
      lower.includes('apikey');
    if (isSensitive && typeof value === 'string' && !value.includes('***') && !value.includes('[redacted]') && !value.includes('…')) {
      out[key] = '[redacted]';
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function buildInspectorExportPayload(record: RequestInspectorRecord) {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    app: 'Maverick',
    record: {
      ...record,
      headers: redactSensitiveHeaders(record.headers),
    },
  };
}

function triggerWebJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportJsonFile(filename: string, data: unknown): Promise<ExportJsonResult> {
  const content = JSON.stringify(data, null, 2);
  if (Capacitor.isNativePlatform()) {
    const res = await FileExport.saveFile({
      filename,
      mimeType: 'application/json',
      content,
    });
    return {
      method: 'android_downloads',
      label: res.displayPath || res.filename || filename,
    };
  }
  triggerWebJsonDownload(filename, content);
  return {
    method: 'web_download',
    label: filename,
  };
}

export async function shareJsonFile(filename: string, data: unknown): Promise<ExportJsonResult> {
  const content = JSON.stringify(data, null, 2);
  if (Capacitor.isNativePlatform()) {
    const res = await FileExport.shareFile({
      filename,
      mimeType: 'application/json',
      content,
    });
    return {
      method: 'android_share',
      label: res.filename || filename,
    };
  }

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  ) {
    const file = new File([content], filename, { type: 'application/json' });
    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return { method: 'web_share', label: filename };
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return { method: 'web_share', label: filename, cancelled: true };
        }
        // Fall through to standard browser download if share fails
      }
    }
  }

  triggerWebJsonDownload(filename, content);
  return {
    method: 'web_download',
    label: filename,
  };
}
