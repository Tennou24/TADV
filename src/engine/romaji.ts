import { LongVowelStyle } from '../types/lifeSim';
import { LlmSegment } from '../types/llm';

const JP_PUNCT_MAP: [RegExp, string][] = [
  [/、/g, ', '],
  [/。/g, '. '],
  [/！/g, '! '],
  [/？/g, '? '],
  [/「|『/g, '"'],
  [/」|』/g, '"'],
  [/・/g, ' '],
  [/〜|～/g, '...'],
  [/　/g, ' '],
];

export function normalizeLongVowels(text: string, style: LongVowelStyle): string {
  if (style === 'macron') {
    return text
      .replace(/ou/g, 'ō')
      .replace(/Ou/g, 'Ō')
      .replace(/oo/g, 'ō')
      .replace(/Oo/g, 'Ō')
      .replace(/uu/g, 'ū')
      .replace(/Uu/g, 'Ū');
  }
  if (style === 'ou') {
    return text
      .replace(/ō/g, 'ou')
      .replace(/Ō/g, 'Ou')
      .replace(/ū/g, 'uu')
      .replace(/Ū/g, 'Uu');
  }
  // 'oh'
  return text
    .replace(/ō/g, 'oh')
    .replace(/Ō/g, 'Oh')
    .replace(/ū/g, 'uu')
    .replace(/Ū/g, 'Uu');
}

export function normalizeHepburnRomaji(raw: string, longVowelStyle: LongVowelStyle = 'macron'): string {
  let out = raw.trim();
  for (const [pattern, replacement] of JP_PUNCT_MAP) {
    out = out.replace(pattern, replacement);
  }
  out = normalizeLongVowels(out, longVowelStyle);
  out = out.replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').trim();
  if (out.length > 0 && /^[a-z]/.test(out)) {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }
  return out;
}

function splitSentences(text: string): string[] {
  const parts = text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : text.trim() ? [text.trim()] : [];
}

/**
 * Validates and normalizes `romaji_en` speech segments:
 * - Missing/empty `romaji` falls back cleanly to English `text`.
 * - Multi-sentence lines split into 1-sentence notes when `romaji` and `text` sentence counts match.
 * - Mismatched counts stay intact with a non-destructive warning (never drops prose).
 */
export function normalizeRomajiSegments(
  segments: LlmSegment[],
  options: { speechLanguage: 'english' | 'romaji_en'; longVowelStyle: LongVowelStyle },
): { segments: LlmSegment[]; warnings: string[] } {
  const out: LlmSegment[] = [];
  const warnings: string[] = [];

  for (const seg of segments) {
    if (seg.type !== 'speech' || options.speechLanguage !== 'romaji_en' || !seg.romaji?.trim()) {
      out.push(seg.romaji ? { ...seg, romaji: undefined } : seg);
      continue;
    }
    const cleanRomaji = normalizeHepburnRomaji(seg.romaji, options.longVowelStyle);
    const cleanText = seg.text.trim();
    const enParts = splitSentences(cleanText);
    const roParts = splitSentences(cleanRomaji);

    if (enParts.length > 1 && roParts.length > 1 && enParts.length === roParts.length) {
      for (let i = 0; i < enParts.length; i += 1) {
        out.push({
          ...seg,
          romaji: roParts[i],
          text: enParts[i],
        });
      }
      continue;
    }

    if (enParts.length > 1 || roParts.length > 1) {
      warnings.push(`⚠ long line (${seg.speaker ?? 'NPC'}): kept intact (sentence count mismatch)`);
    }
    out.push({
      ...seg,
      romaji: cleanRomaji,
      text: cleanText,
    });
  }

  return { segments: out, warnings };
}
