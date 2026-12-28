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

const ENGLISH_SAFE_WORDS = new Set([
  'you', 'your', 'yours', 'yourself', 'yourselves', 'our', 'ours', 'ourselves', 'out',
  'about', 'around', 'found', 'sound', 'sounds', 'ground', 'round', 'bound', 'pound',
  'wound', 'count', 'counts', 'mount', 'amount', 'cloud', 'clouds', 'loud', 'loudly',
  'proud', 'could', 'couldn', 'would', 'wouldn', 'should', 'shouldn', 'though',
  'thought', 'thoughts', 'thoughtful', 'through', 'throughout', 'enough', 'rough',
  'tough', 'touch', 'young', 'youth', 'country', 'couple', 'double', 'trouble',
  'course', 'court', 'source', 'resource', 'pour', 'four', 'hour', 'hours', 'tour',
  'flour', 'soup', 'group', 'groups', 'route', 'mouth', 'south', 'house', 'mouse',
  'shout', 'shoutout', 'without', 'outside', 'outdoor', 'outfit', 'output', 'account',
  'announce', 'background', 'checkout', 'discount', 'encourage', 'encounter', 'favour',
  'favourite', 'favorite', 'colour', 'neighbour', 'flavour', 'honour', 'humour', 'labour',
  'humorous', 'shoulder', 'soul', 'brought', 'bought', 'fought', 'caught', 'taught',
  'ought', 'cousin', 'journal', 'journey', 'courage', 'serious', 'curious', 'nervous',
  'famous', 'obvious', 'previous', 'various', 'delicious', 'dangerous', 'anxious',
  'jealous', 'generous', 'precious', 'conscious', 'gorgeous', 'ridiculous', 'enormous',
  'pronounce', 'routine', 'surround', 'youtube', 'good', 'goods', 'goodbye', 'book',
  'books', 'notebook', 'bookshelf', 'look', 'looks', 'looked', 'looking', 'took',
  'cook', 'cooked', 'cookie', 'cookies', 'hook', 'shook', 'room', 'rooms', 'bedroom',
  'bathroom', 'classroom', 'soon', 'moon', 'noon', 'afternoon', 'cool', 'pool', 'school',
  'food', 'mood', 'moody', 'wood', 'woods', 'door', 'doors', 'floor', 'floors', 'poor',
  'blood', 'flood', 'foot', 'choose', 'loose', 'too', 'bloom', 'roof', 'proof', 'smooth',
  'understood', 'tool', 'tools', 'toolbox', 'tooth', 'toothbrush', 'zoom', 'boom', 'boot',
  'boots', 'broom', 'coop', 'droop', 'fool', 'foolish', 'gloom', 'gloomy', 'goose',
  'groom', 'hoop', 'loop', 'moose', 'noodle', 'noodles', 'oops', 'root', 'roots', 'scoop',
  'shoot', 'shampoo', 'spoof', 'spoon', 'spoons', 'stoop', 'swoop', 'tattoo', 'troop',
  'woof', 'wool', 'woolen', 'vacuum', 'continuum', 'cooperate', 'coordinate', 'duo',
]);

function isSafeEnglishWord(word: string): boolean {
  const lower = word.toLowerCase();
  if (ENGLISH_SAFE_WORDS.has(lower)) return true;
  const stem = lower.replace(/(?:['’](?:s|re|ll|ve|d)|n['’]t)$/, '');
  return stem !== lower && ENGLISH_SAFE_WORDS.has(stem);
}

const MACRON_TO_OU: Record<string, [string, string, string]> = {
  ā: ['aa', 'Aa', 'AA'],
  ē: ['ei', 'Ei', 'EI'],
  ī: ['ii', 'Ii', 'II'],
  ō: ['ou', 'Ou', 'OU'],
  ū: ['uu', 'Uu', 'UU'],
};

const MACRON_TO_OH: Record<string, [string, string, string]> = {
  ā: ['aa', 'Aa', 'AA'],
  ē: ['ee', 'Ee', 'EE'],
  ī: ['ii', 'Ii', 'II'],
  ō: ['oh', 'Oh', 'OH'],
  ū: ['uu', 'Uu', 'UU'],
};

export function normalizeLongVowels(text: string, style: LongVowelStyle): string {
  if (style === 'macron') {
    return text.replace(/[A-Za-z'’]+/g, (word) => {
      if (isSafeEnglishWord(word)) return word;
      return word
        .replace(/OU/g, 'Ō')
        .replace(/Ou/g, 'Ō')
        .replace(/ou/g, 'ō')
        .replace(/OO/g, 'Ō')
        .replace(/Oo/g, 'Ō')
        .replace(/oo/g, 'ō')
        .replace(/UU/g, 'Ū')
        .replace(/Uu/g, 'Ū')
        .replace(/uu/g, 'ū');
    });
  }
  const table = style === 'ou' ? MACRON_TO_OU : MACRON_TO_OH;
  return text.replace(/[āēīōūĀĒĪŌŪ]/g, (ch, offset: number, source: string) => {
    const lower = ch.toLowerCase();
    const forms = table[lower];
    if (!forms) return ch;
    if (ch === lower) return forms[0];
    const prev = offset > 0 ? source[offset - 1] : '';
    const next = offset + 1 < source.length ? source[offset + 1] : '';
    const allCaps =
      (/[A-ZĀĒĪŌŪ]/.test(prev) || /[A-ZĀĒĪŌŪ]/.test(next)) &&
      !/[a-zāēīōū]/.test(next);
    return allCaps ? forms[2] : forms[1];
  });
}

export function normalizeHepburnRomaji(raw: string, longVowelStyle: LongVowelStyle = 'macron'): string {
  let out = raw.trim();
  for (const [pattern, replacement] of JP_PUNCT_MAP) {
    out = out.replace(pattern, replacement);
  }
  out = normalizeLongVowels(out, longVowelStyle);
  out = out
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/\s+(?=[”])/g, '')
    .replace(/"([^"]*)"/g, (_, inner: string) => `"${inner.trim()}"`)
    .trim();
  if (out.length > 0 && /^[a-zāīūēō]/.test(out)) {
    out = out.charAt(0).toUpperCase() + out.slice(1);
  }
  return out;
}

function splitSentences(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const parts: string[] = [];
  const boundaryRe = /(\.{3}|…|[.!?]+["”'’)]*)(\s+|$)/g;
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = boundaryRe.exec(trimmed)) !== null) {
    const punct = match[1];
    // Never split on ellipses (`...` or `…`).
    if (punct === '...' || punct === '…') continue;
    const end = match.index + punct.length;
    const chunk = trimmed.slice(start, end).trim();
    if (chunk) parts.push(chunk);
    start = match.index + match[0].length;
  }
  const tail = trimmed.slice(start).trim();
  if (tail) parts.push(tail);
  return parts.length > 0 ? parts : [trimmed];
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
