export function nowIso(): string {
  return new Date().toISOString();
}

export function addSecondsIso(seconds: number, from: Date = new Date()): string {
  return new Date(from.getTime() + seconds * 1000).toISOString();
}

export function addMinutesIso(minutes: number, from: Date = new Date()): string {
  return new Date(from.getTime() + minutes * 60_000).toISOString();
}

export function addHoursIso(hours: number, from: Date = new Date()): string {
  return new Date(from.getTime() + hours * 3_600_000).toISOString();
}

export function addDaysIso(days: number, from: Date = new Date()): string {
  return new Date(from.getTime() + days * 86_400_000).toISOString();
}

export function isExpired(isoDate: string | null | undefined, now: Date = new Date()): boolean {
  if (!isoDate) return false;
  return new Date(isoDate).getTime() <= now.getTime();
}

export function formatMinorCurrency(
  amountMinor: number,
  currency = 'USD',
  locale: 'ar' | 'en' = 'en'
): string {
  const major = amountMinor / 100;
  try {
    return new Intl.NumberFormat(locale === 'ar' ? 'ar-YE' : 'en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(major);
  } catch {
    return `${major.toFixed(2)} ${currency}`;
  }
}

export function toMinorUnits(majorAmount: number): number {
  return Math.round(majorAmount * 100);
}

export function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function computePercentageBps(amountMinor: number, bps: number): number {
  return Math.round((amountMinor * bps) / 10000);
}
