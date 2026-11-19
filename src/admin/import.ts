// Launch-day import helpers: read spreadsheets exported from the old site (CSV). Pure functions, unit-tested.

/** RFC 4180 CSV (quotes, embedded commas/new lines, CRLF, BOM). The delimiter is detected from the first line: , ; or tab. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const delim = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}

/** Lower-case letters and digits only, so "Customer E-mail" and "customer email" compare equal. */
export const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');

/** Finds each wanted column by any of its usual names. Missing columns are -1. */
export function mapHeaders<K extends string>(header: string[], aliases: Record<K, string[]>): Record<K, number> {
  const h = header.map(norm);
  const out = {} as Record<K, number>;
  for (const key of Object.keys(aliases) as K[]) {
    const names = aliases[key].map(norm);
    let idx = -1;
    for (const n of names) { idx = h.indexOf(n); if (idx >= 0) break; }
    out[key] = idx;
  }
  return out;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number) => {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null; // e.g. Feb 30
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Dates as people and plugins write them → "YYYY-MM-DD". Numbers-only dates are read as month/day/year (Canada/US) unless the first number is over 12. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/); // January 11, 2027
  if (m) { const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); return mo < 0 ? null : iso(+m[3], mo + 1, +m[2]); }
  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})/); // 11 January 2027
  if (m) { const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); return mo < 0 ? null : iso(+m[3], mo + 1, +m[1]); }
  m = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
  if (m) return +m[1] > 12 ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2]);
  return null;
}

/** "6:00 pm", "18:00", "6pm", also when it follows a date in the same cell → "HH:MM". */
export function parseTime(raw: string): string | null {
  const m = raw.match(/(?:^|[\sT,])(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*([ap])\.?m\.?/i) ?? raw.match(/(?:^|[\sT,])(\d{1,2}):(\d{2})(?::\d{2})?(?!\d)/);
  if (!m) return null;
  let h = +m[1];
  const min = +(m[2] ?? 0);
  const ap = m[3]?.toLowerCase();
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** "$1,250.50", "50", "50.5 CAD" → cents. */
export function parseMoney(raw: string): number | null {
  const s = raw.replace(/[^\d.,-]/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.');
  if (!s || !/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
