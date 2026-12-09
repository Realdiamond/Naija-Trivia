// Cleans the HTML of an email text written in the admin (Settings → Notifications) before it is saved.
// Only simple formatting is kept: paragraphs, bold/italic, lists, headings, links, images and plain inline styles.
// Scripts, forms, frames, event handlers (onclick…), javascript: links and anything else are removed, so a
// stolen staff login can't turn the studio's emails into a trap. Placeholders like %customer_name% are untouched.

const TAGS = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'hr', 'div', 'span', 'img',
  'table', 'thead', 'tbody', 'tr', 'td', 'th', 'small', 'sup', 'sub', 'center']);
const VOID = new Set(['br', 'hr', 'img']);
/** whole elements dropped together with what is inside them */
const DROP = /<(script|style|iframe|object|embed|noscript|template|textarea|select|svg|math|head|title)\b[\s\S]*?<\/\1\s*>/gi;
const ATTRS: Record<string, Set<string>> = {
  a: new Set(['href', 'target', 'rel', 'title']),
  img: new Set(['src', 'alt', 'width', 'height']),
  td: new Set(['colspan', 'rowspan', 'align', 'valign', 'width']), th: new Set(['colspan', 'rowspan', 'align', 'valign', 'width']),
  table: new Set(['width', 'cellpadding', 'cellspacing', 'border', 'align']),
};
const STYLE_PROPS = new Set(['color', 'background-color', 'background', 'font-weight', 'font-style', 'font-size', 'font-family', 'text-align', 'text-decoration',
  'line-height', 'margin', 'margin-top', 'margin-bottom', 'margin-left', 'margin-right', 'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'border', 'border-top', 'border-bottom', 'border-left', 'border-radius', 'width', 'max-width', 'height', 'display', 'letter-spacing', 'text-transform', 'vertical-align']);

const attrEsc = (s: string) => s.replace(/&(?![a-zA-Z]+;|#\d+;|#x[0-9a-fA-F]+;)/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decode = (s: string) => s.replace(/&#x([0-9a-f]+);?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16) || 32)).replace(/&#(\d+);?/g, (_, d) => String.fromCodePoint(Number(d) || 32))
  .replace(/&colon;/gi, ':').replace(/&tab;/gi, '').replace(/&newline;/gi, '').replace(/&amp;/gi, '&');

/** Links: web, email, phone, a page of this site, an anchor, or a placeholder that becomes a link (%booking_link%). */
function safeUrl(v: string, img = false): string | null {
  const s = decode(v).replace(/[\u0000- \u007f-\u009f]/g, '');
  if (/^%[a-z_]+%$/.test(s)) return s;
  if (/^https:\/\//i.test(s) || (!img && /^(http:\/\/|mailto:|tel:)/i.test(s))) return v.trim();
  if (/^\/(?!\/)/.test(s) || (!img && s.startsWith('#'))) return v.trim();
  return null;
}
function safeStyle(v: string): string {
  return decode(v).split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(':');
    if (i < 1) return '';
    const prop = d.slice(0, i).trim().toLowerCase(), val = d.slice(i + 1).trim();
    if (!STYLE_PROPS.has(prop) || /url\s*\(|expression|javascript:|@import|[<>\\]|behavior/i.test(val) || val.length > 120) return '';
    return `${prop}: ${val}`;
  }).filter(Boolean).join('; ');
}

function cleanTag(tag: string): string {
  const m = /^<\s*(\/)?\s*([a-zA-Z][a-zA-Z0-9]*)([\s\S]*?)\/?\s*>$/.exec(tag);
  if (!m) return '';
  const [, close, rawName, rest] = m;
  const name = rawName.toLowerCase();
  if (!TAGS.has(name)) return '';
  if (close) return VOID.has(name) ? '' : `</${name}>`;
  const out: string[] = [];
  const allowed = ATTRS[name];
  for (const a of rest.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g)) {
    const key = a[1].toLowerCase();
    const raw = (a[2] ?? '').replace(/^["']|["']$/g, '');
    if (key === 'style') { const st = safeStyle(raw); if (st) out.push(`style="${attrEsc(st)}"`); continue; }
    if (!allowed?.has(key)) continue;
    if (key === 'href' || key === 'src') { const u = safeUrl(raw, key === 'src'); if (u) out.push(`${key}="${attrEsc(u)}"`); continue; }
    if (key === 'target') { if (raw === '_blank') out.push('target="_blank"'); continue; }
    if (key === 'rel') { const r = raw.split(/\s+/).filter((x) => /^(noopener|noreferrer|nofollow)$/i.test(x)).join(' '); if (r) out.push(`rel="${r}"`); continue; }
    if (/^(width|height|colspan|rowspan|cellpadding|cellspacing|border)$/.test(key)) { if (/^\d{1,4}%?$/.test(raw)) out.push(`${key}="${raw}"`); continue; }
    if (/^(align|valign)$/.test(key)) { if (/^(left|right|center|top|middle|bottom)$/i.test(raw)) out.push(`${key}="${raw.toLowerCase()}"`); continue; }
    out.push(`${key}="${attrEsc(raw.slice(0, 200))}"`);
  }
  if (name === 'a' && out.some((x) => x === 'target="_blank"') && !out.some((x) => x.startsWith('rel='))) out.push('rel="noopener noreferrer"');
  if (name === 'img' && !out.some((x) => x.startsWith('src='))) return '';
  return `<${name}${out.length ? ' ' + out.join(' ') : ''}>`;
}

/** Returns safe email HTML. Text keeps its entities; a stray "<" that isn't a tag becomes "&lt;". */
export function cleanEmailHtml(input: string): string {
  let s = String(input ?? '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<![^>]*>/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  let prev;
  do { prev = s; s = s.replace(DROP, ''); } while (s !== prev);
  // an unclosed <script… to the end of the text is removed too
  s = s.replace(/<(script|style|iframe|object|embed|noscript|template|textarea|select|svg|math)\b[\s\S]*$/i, '');
  let out = '';
  let i = 0;
  const re = /<\/?[a-zA-Z][^<>]*>/g;
  for (let m; (m = re.exec(s)); ) {
    out += s.slice(i, m.index).replace(/</g, '&lt;').replace(/>/g, '&gt;');
    out += cleanTag(m[0]);
    i = m.index + m[0].length;
  }
  out += s.slice(i).replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return out.trim();
}
