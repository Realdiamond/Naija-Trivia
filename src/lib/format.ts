// Money and date helpers. Money is integer cents (CAD); dates are studio-local "YYYY-MM-DD".

export function money(cents: number): string {
  const dollars = cents / 100;
  const text = Number.isInteger(dollars)
    ? dollars.toLocaleString('en-CA')
    : dollars.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `CA$${text}`;
}

/** GST is added on top of the listed price, rounded to the nearest cent. */
export function taxCents(subtotalCents: number, percent: number): number {
  return Math.round((subtotalCents * percent) / 100);
}

export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const asUtcNoon = (ymd: string) => new Date(`${ymd}T12:00:00Z`);

export function addDays(ymd: string, days: number): string {
  const d = asUtcNoon(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function formatDate(ymd: string, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', ...opts }).format(asUtcNoon(ymd));
}

export function formatTime(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const t = h * 60 + m + minutes;
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** Every class date of a multi-week class: [{ week: 1, date: '2027-01-11' }, …]. */
export function classWeeks(startYmd: string, weeks: number): { week: number; date: string }[] {
  return Array.from({ length: Math.max(1, weeks) }, (_, i) => ({ week: i + 1, date: addDays(startYmd, 7 * i) }));
}

/**
 * A phone number in one standard form: "+12045550101". The checkout's phone box already sends this form; this also
 * tidies numbers typed without it (no JavaScript, or the admin): 10 digits are a Canadian/US number, 11 digits
 * starting with 1 too, and anything else must start with + and its country code.
 * Returns '' for an empty box and null for something that is not a phone number.
 */
export function normPhone(raw: string): string | null {
  const s = raw.trim();
  if (!s) return '';
  if (!/^[+\d(][\d\s().\-/]*$/.test(s)) return null;
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+')) {
    if (digits.startsWith('1')) return digits.length === 11 && /^1[2-9]\d{2}[2-9]\d{6}$/.test(digits) ? `+${digits}` : null;
    return digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0') ? `+${digits}` : null;
  }
  if (digits.length === 10 && /^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return `+1${digits}`;
  if (digits.length === 11 && /^1[2-9]\d{2}[2-9]\d{6}$/.test(digits)) return `+${digits}`;
  return null;
}

/** "+12045550101" → "+1 (204) 555-0101"; other countries and old free-typed numbers are shown as they are. */
export function prettyPhone(p: string | null | undefined): string {
  if (!p) return '';
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(p);
  return m ? `+1 (${m[1]}) ${m[2]}-${m[3]}` : p;
}

/** A full name from the two boxes, or split from one box (older forms): "Ama Kofi Mensah" → Ama / Kofi Mensah. */
export function joinName(first: string, last: string): string {
  return `${first.trim()} ${last.trim()}`.replace(/\s+/g, ' ').trim();
}
export function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? '', last: parts.slice(1).join(' ') };
}
