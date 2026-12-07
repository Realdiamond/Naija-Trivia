// Printed gift cards: settings, the card's words (edited in the visual editor), codes and the printed card itself.
// The amount, the code and the QR code are filled in per card; everything else on the card is editable words.
import qrcode from 'qrcode-generator';
import type { Env } from '../env';
import { getPage } from '../db/content';

export type GiftConfig = {
  amounts: number[]; customMin: number; customMax: number;
  printedEnabled: boolean; printedAmounts: number[]; requireActivation: boolean;
};
const nums = (x: unknown, d: number[]) => (Array.isArray(x) ? x.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 10000) : d);

export async function giftConfig(env: Env): Promise<GiftConfig> {
  const row = await env.DB.prepare("SELECT value FROM settings WHERE key = 'gift_cards'").first<{ value: string }>();
  const g = row ? JSON.parse(row.value) : {};
  return {
    amounts: nums(g.amounts, [50, 75, 100, 150, 200]),
    customMin: Number(g.custom_min ?? 25), customMax: Number(g.custom_max ?? 1000),
    printedEnabled: g.printed_enabled !== false,
    printedAmounts: nums(g.printed_amounts, [50, 100, 200]),
    requireActivation: g.require_activation === true,
  };
}
export const printedOffered = (cfg: GiftConfig, dollars: number) => cfg.printedEnabled && cfg.printedAmounts.includes(dollars);

export type CardWords = {
  brand: string; place: string; kicker: string; title: string; never: string; desc: string; code_label: string; use_text: string;
  contact_title: string; lines: string[];
};
export type CheckoutWords = {
  heading: string; email_title: string; email_text: string; printed_title: string; printed_text: string; printed_note: string;
  ready_title: string; ready_text: string;
};
const CARD: CardWords = {
  brand: 'Pottery by Tolu', place: 'Studio · Winnipeg', kicker: 'A gift for you', title: 'Gift Card', never: 'never expires',
  desc: 'For pottery classes, workshops and studio time.', code_label: 'Gift card code',
  use_text: 'To use it, book at potterybytolu.com and enter this code at checkout.', contact_title: 'Any issue with your card? Contact us:',
  lines: ['tolu@potterybytolu.com · potterybytolu@gmail.com', '+1 (204) 506 0437', '1325 Markham Road, Unit 14, Winnipeg, MB'],
};
const CHECKOUT: CheckoutWords = {
  heading: 'How would you like your gift card?', email_title: 'E-gift card', email_text: 'Sent by email to you or the person you are gifting, on the date you choose.',
  printed_title: 'Printed gift card', printed_text: 'A printed card to collect at the studio: 1325 Markham Road, Unit 14, Winnipeg.',
  printed_note: 'Printed cards come in these amounts. Any other amount is sent as an e-gift card.',
  ready_title: 'Your printed gift card is ready to collect',
  ready_text: 'Collect it at the studio: 1325 Markham Road, Unit 14, Winnipeg. Please bring your order number or the email we just sent you.',
};
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);

/** The words on the card and at checkout (published version, or an admin's draft while previewing in the editor). */
export async function giftWords(env: Env): Promise<{ card: CardWords; checkout: CheckoutWords }> {
  const p = await getPage(env, 'gift-card-design').catch(() => null);
  const sec = (k: string) => p?.sections.find((s) => s.key === k)?.data ?? {};
  const c = sec('card'), k = sec('checkout');
  const card = Object.fromEntries(Object.entries(CARD).map(([key, d]) => [key, key === 'lines' ? (Array.isArray(c.lines) ? c.lines.filter((x: unknown) => typeof x === 'string') : d) : str(c[key], d as string)])) as CardWords;
  const checkout = Object.fromEntries(Object.entries(CHECKOUT).map(([key, d]) => [key, str(k[key], d)])) as CheckoutWords;
  return { card, checkout };
}

// Codes look like PBT-7K4Q-9XM2: no 0/O or 1/I, easy to read out over the phone.
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const printedCode = () => {
  const r = crypto.getRandomValues(new Uint8Array(8));
  const ch = Array.from(r, (b) => CHARS[b % CHARS.length]).join('');
  return `PBT-${ch.slice(0, 4)}-${ch.slice(4)}`;
};
export const cleanCode = (raw: unknown) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);

/** Same address as the cards printed on the old website, so every card's QR code keeps working. */
export const cardUrl = (site: string, code: string) => `${site.replace(/\/$/, '')}/?pbt_card=${encodeURIComponent(code)}`;

export function qrSvg(text: string): string {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

/** One A6 card. `sample` = the editor preview (made-up code). */
export function CardFace({ w, cents, code, site, sample }: { w: CardWords; cents: number; code: string; site: string; sample?: boolean }) {
  return (
    <div class="gcp-card">
      <div class="gcp-in">
        <div class="gcp-top"><span class="gcp-brand">{w.brand}</span><span class="gcp-place">{w.place}</span></div>
        <div class="gcp-rule"></div>
        <div><p class="gcp-kicker">{w.kicker}</p><p class="gcp-title">{w.title}</p></div>
        <div class="gcp-amountrow"><span class="gcp-amount gc-fixed">{dollars(cents)}</span><span class="gcp-never">{w.never}</span></div>
        <p class="gcp-desc">{w.desc}</p>
        <div class="gcp-codebox">
          <div class="gcp-qr gc-fixed" role="img" aria-label={sample ? 'QR code (example)' : 'QR code'} dangerouslySetInnerHTML={{ __html: qrSvg(cardUrl(site, code)) }}></div>
          <div class="gcp-codetext"><p class="gcp-codelbl">{w.code_label}</p><p class="gcp-code gc-fixed">{code}</p></div>
        </div>
        <p class="gcp-use">{w.use_text}</p>
        <div class="gcp-foot"><p>{w.contact_title}</p>{w.lines.map((l) => <p>{l}</p>)}</div>
      </div>
    </div>
  );
}

/** Card styles: exact A6 sizes on paper (four per A4 sheet), scaled on screen. */
export const CARD_CSS = `
.gcp-card{width:105mm;height:148mm;box-sizing:border-box;padding:5.5mm;background:#fff;color:#2c2520;font-family:'Cormorant Garamond',Georgia,serif}
.gcp-in{height:100%;box-sizing:border-box;border:1px solid #c1714f;border-radius:2mm;background:#faf5ef;padding:5mm 5mm 3.5mm;display:flex;flex-direction:column;gap:2.8mm}
.gcp-in p{margin:0}
.gcp-top{display:flex;justify-content:space-between;align-items:center;gap:2mm}
.gcp-brand{font-family:Italiana,serif;font-size:14.5pt;letter-spacing:.04em}
.gcp-place{font-family:'DM Sans',Arial,sans-serif;font-size:7pt;letter-spacing:.18em;text-transform:uppercase;color:#8a4b30;text-align:right}
.gcp-rule{height:1px;background:#e3d3c5}
.gcp-kicker{font-family:'DM Sans',Arial,sans-serif;font-size:8pt;letter-spacing:.2em;text-transform:uppercase;color:#8a4b30}
.gcp-title{font-family:Italiana,serif;font-size:27pt;line-height:1.05}
.gcp-amountrow{display:flex;align-items:baseline;gap:3mm}
.gcp-amount{font-family:Italiana,serif;font-size:42pt;line-height:1;color:#a95f40}
.gcp-never{font-size:11pt;font-style:italic;color:#5c4d44}
.gcp-desc{font-size:10.5pt;line-height:1.4;color:#4a3d35}
.gcp-codebox{display:flex;gap:3.5mm;align-items:center;background:#fff;border:1px solid #e3d3c5;border-radius:1.2mm;padding:2.6mm}
.gcp-qr{width:23mm;height:23mm;flex-shrink:0}
.gcp-qr svg{width:100%;height:100%;display:block}
.gcp-codetext{min-width:0}
.gcp-codelbl{font-family:'DM Sans',Arial,sans-serif;font-size:7pt;letter-spacing:.16em;text-transform:uppercase;color:#6b5b52}
.gcp-code{font-family:'DM Mono',ui-monospace,Menlo,Consolas,monospace;font-size:12.5pt;font-weight:600;letter-spacing:.06em;margin-top:1mm!important;word-break:break-all}
.gcp-use{font-size:10pt;line-height:1.45;color:#4a3d35}
.gcp-foot{margin-top:auto;border-top:1px solid #e3d3c5;padding-top:2.2mm;font-family:'DM Sans',Arial,sans-serif;font-size:7.6pt;line-height:1.5;color:#5c4d44}
`;
