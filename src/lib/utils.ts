export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(' ');
}

export function percent(value: number, max: number): number {
  return Math.max(0, Math.min(100, Math.round((value / Math.max(1, max)) * 100)));
}

export function formatCompactNumber(value: number): string {
  return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}
