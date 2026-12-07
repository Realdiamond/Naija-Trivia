// Admin → Finance → Printed gift cards (studio owner only): make cards, print them (A6, four per A4 sheet),
// give a card to someone who bought "printed card — collect at the studio" online, hand cards over in person,
// activate (when the safety net is on) and cancel unused cards. Scanning a card's QR code opens it here.
import type { Hono } from 'hono';
import type { Env } from '../env';
import type { AdminUser } from '../lib/auth';
import { formatDate, money } from '../lib/format';
import { CARD_CSS, CardFace, cleanCode, giftConfig, giftWords, printedCode } from '../booking/printed';
import { audit } from './crud';
import { Box, Pill, Shell } from './shell';

type Ctx = { Bindings: Env; Variables: { admin: AdminUser } };
const html = (c: any, node: any, status = 200) => c.html('<!doctype html>' + node, status);
const BASE = '/admin/printed-cards'; // links
const R = '/printed-cards'; // routes (the admin app is mounted at /admin)
const MAX_MAKE = 48;
const site = (env: Env) => env.PUBLIC_URL || env.SITE_URL;
const now = () => new Date().toISOString();
const fd = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' }) : '');

type Card = {
  id: number; code: string; initial_cents: number; balance_cents: number; status: string; needs_activation: number;
  handed_at: string | null; handed_to: string | null; order_id: number | null; created_at: string; buyer: string | null; legacy_ref: string | null;
};
const CARD_SQL = `SELECT g.id, g.code, g.initial_cents, g.balance_cents, g.status, g.needs_activation, g.handed_at, g.handed_to, g.order_id, g.created_at, g.legacy_ref, cu.name buyer
  FROM gift_cards g LEFT JOIN customers cu ON cu.id = g.purchaser_customer_id`;
type Pickup = { id: number; public_id: string; subtotal_cents: number; paid_at: string | null; created_at: string; name: string; email: string; phone: string | null };

/** In stock = printed, never given, unused. */
const inStock = (g: Card) => g.status === 'active' && !g.handed_at && !g.order_id && g.balance_cents === g.initial_cents;
function state(g: Card): [string, 'green' | 'amber' | 'grey' | 'red' | 'blue'] {
  if (g.status === 'void') return ['Cancelled', 'red'];
  if (g.status === 'used') return ['Used up', 'grey'];
  if (g.needs_activation) return ['Not activated', 'amber'];
  if (g.balance_cents < g.initial_cents) return [`In use · ${money(g.balance_cents)} left`, 'blue'];
  if (g.handed_at || g.order_id) return ['Given', 'green'];
  return ['In stock', 'grey'];
}

export function registerPrinted(admin: Hono<Ctx>) {
  // Only the studio owner (administrator) — never staff accounts.
  admin.use(`${R}/*`, async (c, next) => (c.get('admin').role === 'owner' ? next() : c.text('Only the studio owner can manage printed gift cards.', 403)));
  admin.use(R, async (c, next) => (c.get('admin').role === 'owner' ? next() : c.text('Only the studio owner can manage printed gift cards.', 403)));

  admin.get(R, async (c) => {
    const env = c.env;
    const cfg = await giftConfig(env);
    const code = cleanCode(c.req.query('card'));
    const show = c.req.query('show') === 'all' ? 'all' : 'stock';
    const made = (c.req.query('made') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, MAX_MAKE);
    const [one, pickups, cards, counts] = await Promise.all([
      code ? env.DB.prepare(`${CARD_SQL} WHERE g.code = ? AND g.printed = 1`).bind(code).first<Card>() : null,
      env.DB.prepare(`SELECT o.id, o.public_id, o.subtotal_cents, o.paid_at, o.created_at, cu.name, cu.email, cu.phone FROM orders o JOIN customers cu ON cu.id = o.customer_id
         WHERE o.kind = 'gift_card' AND json_extract(o.item, '$.delivery') = 'pickup' AND o.status IN ('paid','part_paid') AND o.collected_at IS NULL ORDER BY o.paid_at`).all<Pickup>().then((r) => r.results),
      env.DB.prepare(`${CARD_SQL} WHERE g.printed = 1 ${show === 'stock' ? "AND g.status = 'active' AND g.handed_at IS NULL AND g.order_id IS NULL AND g.balance_cents = g.initial_cents" : ''} ORDER BY g.id DESC LIMIT 500`).all<Card>().then((r) => r.results),
      env.DB.prepare(`SELECT initial_cents a, COUNT(*) n FROM gift_cards WHERE printed = 1 AND status = 'active' AND handed_at IS NULL AND order_id IS NULL AND balance_cents = initial_cents GROUP BY initial_cents ORDER BY initial_cents`).all<{ a: number; n: number }>().then((r) => r.results),
    ]);
    const stockOf = (cents: number) => cards.filter((g) => g.initial_cents === cents && inStock(g));
    const flash = ({ made: `Made ${made.length} card${made.length === 1 ? '' : 's'}. Print them below.`, given: 'Card given. The buyer’s order is marked as collected.', handed: 'Card handed over.', activated: 'Card activated — it works now.', cancelled: 'Card cancelled. It can’t be used.' } as Record<string, string>)[c.req.query('done') ?? ''];
    const err = ({ stock: 'No card of that amount is in stock. Make and print one first.', taken: 'That card was just given to someone else. Choose another.', order: 'That order was already collected.', amount: 'Choose one of the printed card amounts.', used: 'This card has been used, so it can’t be cancelled.' } as Record<string, string>)[c.req.query('err') ?? ''];
    return html(c, (
      <Shell title="Printed gift cards" user={c.get('admin')} active="printed-cards" flash={flash}>
        {err && <div class="wpa-notice is-error"><p>{err}</p></div>}
        <p class="wpa-intro">Print gift cards to sell at the studio or give to people who bought a printed card online. Each card is A6 (half of A5), four to an A4 sheet. Cards never expire.
          {' '}{cfg.requireActivation ? <strong>Activation safety net is ON: new cards only work after you activate them.</strong> : 'Cards work as soon as they are made.'}
          {' '}<a href="/admin/settings?tab=gift_cards">Gift card settings</a> · <a href="/admin/pages/gift-card-design/visual">Change the words on the card</a></p>

        <form method="get" action={BASE} class="wpa-search-box" style="margin:0 0 16px">
          <input type="search" name="card" value={code} placeholder="Find a card by code (or scan its QR code)" aria-label="Card code" />
          <button class="wpa-btn-secondary">Find</button>
        </form>
        {code && !one && <div class="wpa-notice is-error"><p>No printed card with the code {code}.</p></div>}
        {one && <OneCard g={one} />}

        <Box title={`To collect (${pickups.length})`}>
          {pickups.length === 0 ? <p class="wpa-muted">Nobody is waiting to collect a printed card.</p> : (
            <div class="wpa-table-wrap"><table class="wpa-table"><thead><tr><th>Bought by</th><th>Amount</th><th>Paid</th><th>Give a card</th></tr></thead><tbody>
              {pickups.map((p) => {
                const avail = stockOf(p.subtotal_cents);
                return (
                  <tr>
                    <td data-label="Bought by"><strong>{p.name}</strong><br /><small class="wpa-muted">{p.email}{p.phone ? ` · ${p.phone}` : ''} · order {p.public_id.slice(0, 8).toUpperCase()}</small></td>
                    <td data-label="Amount">{money(p.subtotal_cents)}</td>
                    <td data-label="Paid">{fd(p.paid_at ?? p.created_at)}</td>
                    <td data-label="Give a card">{avail.length === 0 ? <span class="wpa-muted">No {money(p.subtotal_cents)} card in stock — make one below.</span> : (
                      <form method="post" action={`${BASE}/give`} data-confirm={`Give this ${money(p.subtotal_cents)} card to ${p.name}?`}>
                        <input type="hidden" name="order" value={String(p.id)} />
                        <select name="card" aria-label="Card">{avail.map((g) => <option value={String(g.id)}>{g.code}</option>)}</select>{' '}
                        <button class="wpa-btn-primary">Give card</button>
                      </form>
                    )}</td>
                  </tr>
                );
              })}
            </tbody></table></div>
          )}
        </Box>

        <Box title="Make new cards">
          <form method="post" action={`${BASE}/make`} class="wpa-inline-form">
            <label>Amount <select name="amount">{cfg.printedAmounts.map((a) => <option value={String(a)}>${a}</option>)}</select></label>{' '}
            <label>How many <input type="number" name="qty" min="1" max={String(MAX_MAKE)} value="4" style="width:5em" /></label>{' '}
            <button class="wpa-btn-primary">Make cards</button>
          </form>
          <p class="wpa-muted">Four cards fill one A4 sheet. In stock now: {counts.length ? counts.map((x) => `${money(x.a)} × ${x.n}`).join(' · ') : 'none'}.</p>
          {made.length > 0 && <p><a class="wpa-btn-primary" href={`${BASE}/print?ids=${made.join(',')}`} target="_blank" rel="noopener">Print the new cards</a></p>}
        </Box>

        <Box title={show === 'all' ? 'All printed cards' : 'Cards in stock'}>
          <p><a href={`${BASE}?show=${show === 'all' ? 'stock' : 'all'}`}>{show === 'all' ? 'Show only cards in stock' : 'Show all printed cards (given, used, cancelled)'}</a></p>
          <form method="get" action={`${BASE}/print`} target="_blank">
            <div class="wpa-table-wrap"><table class="wpa-table"><thead><tr><th style="width:2em"><span class="screen-reader-text">Print</span></th><th>Code</th><th>Amount</th><th>Status</th><th>Made</th><th>Given to</th></tr></thead><tbody>
              {cards.length === 0 && <tr><td colspan={6} class="wpa-empty">No cards yet.</td></tr>}
              {cards.map((g) => {
                const [label, tone] = state(g);
                return (
                  <tr>
                    <td><input type="checkbox" name="id" value={String(g.id)} checked={made.includes(g.id)} aria-label={`Print ${g.code}`} /></td>
                    <td data-label="Code"><a href={`${BASE}?card=${encodeURIComponent(g.code)}`}><code>{g.code}</code></a></td>
                    <td data-label="Amount">{money(g.initial_cents)}</td>
                    <td data-label="Status"><Pill tone={tone}>{label}</Pill></td>
                    <td data-label="Made">{fd(g.created_at)}{g.legacy_ref ? ' · old website' : ''}</td>
                    <td data-label="Given to">{g.handed_to ?? g.buyer ?? '—'}{g.handed_at ? <><br /><small class="wpa-muted">{fd(g.handed_at)}</small></> : null}</td>
                  </tr>
                );
              })}
            </tbody></table></div>
            <p><button class="wpa-btn-secondary">Print ticked cards</button> <span class="wpa-muted">Opens the print sheet. Choose A4, scale 100%, no margins — or “Save as PDF”.</span></p>
          </form>
        </Box>
      </Shell>
    ));
  });

  function OneCard({ g }: { g: Card }) {
    const [label, tone] = state(g);
    return (
      <Box title={`Card ${g.code}`}>
        <table class="wpa-form-table"><tbody>
          <tr><th>Amount</th><td>{money(g.initial_cents)} · balance {money(g.balance_cents)}</td></tr>
          <tr><th>Status</th><td><Pill tone={tone}>{label}</Pill></td></tr>
          {(g.handed_to || g.buyer) && <tr><th>Given to</th><td>{g.handed_to ?? g.buyer}{g.handed_at ? ` on ${fd(g.handed_at)}` : ''}</td></tr>}
        </tbody></table>
        <div class="wpa-actions-row">
          {g.status === 'active' && g.needs_activation === 1 && (
            <form method="post" action={`${BASE}/${g.id}/activate`}><button class="wpa-btn-primary">Activate this card</button></form>
          )}
          {inStock(g) && (
            <form method="post" action={`${BASE}/${g.id}/hand`} class="wpa-inline-form">
              <label>Sold or given at the studio to <input name="to" maxlength={120} placeholder="Name (optional)" /></label>{' '}
              <button class="wpa-btn-primary">Hand over{g.needs_activation ? ' and activate' : ''}</button>
            </form>
          )}
          <a class="wpa-btn-secondary" href={`${BASE}/print?ids=${g.id}`} target="_blank" rel="noopener">Print this card</a>
          {g.status === 'active' && g.balance_cents === g.initial_cents && (
            <form method="post" action={`${BASE}/${g.id}/cancel`} data-confirm={`Cancel card ${g.code}? It will stop working and can’t be used again.`}><button class="wpa-btn-danger">Cancel card</button></form>
          )}
        </div>
      </Box>
    );
  }

  // ---------------------------------------------------------------- make cards
  admin.post(`${R}/make`, async (c) => {
    const env = c.env;
    const b = await c.req.parseBody();
    const cfg = await giftConfig(env);
    const amount = Number(b.amount);
    const qty = Math.min(MAX_MAKE, Math.max(1, Math.floor(Number(b.qty) || 0)));
    if (!cfg.printedAmounts.includes(amount)) return c.redirect(`${BASE}?err=amount`);
    const ids: number[] = [];
    const at = now();
    for (let tries = 0; ids.length < qty && tries < qty + 10; tries++) {
      const need = qty - ids.length;
      const res = await env.DB.batch(Array.from({ length: need }, () => env.DB.prepare(
        `INSERT INTO gift_cards (code, kind, initial_cents, balance_cents, printed, needs_activation, printed_at) VALUES (?, 'manual', ?, ?, 1, ?, ?)
         ON CONFLICT(code) DO NOTHING RETURNING id`,
      ).bind(printedCode(), amount * 100, amount * 100, cfg.requireActivation ? 1 : 0, at)));
      for (const r of res) { const id = (r.results?.[0] as { id?: number } | undefined)?.id; if (id) ids.push(id); }
    }
    await audit(c, 'create', 'printed_gift_cards', ids.join(','), { amount, qty: ids.length, needs_activation: cfg.requireActivation });
    return c.redirect(`${BASE}?done=made&made=${ids.join(',')}`);
  });

  // ---------------------------------------------------------------- give a card to an online "collect at the studio" buyer
  admin.post(`${R}/give`, async (c) => {
    const env = c.env;
    const b = await c.req.parseBody();
    const orderId = Number(b.order), cardId = Number(b.card);
    const o = await env.DB.prepare(`SELECT o.id, o.customer_id, o.subtotal_cents, cu.name FROM orders o JOIN customers cu ON cu.id = o.customer_id
      WHERE o.id = ? AND o.kind = 'gift_card' AND json_extract(o.item, '$.delivery') = 'pickup' AND o.status IN ('paid','part_paid') AND o.collected_at IS NULL`).bind(orderId).first<{ id: number; customer_id: number; subtotal_cents: number; name: string }>();
    if (!o) return c.redirect(`${BASE}?err=order`);
    // the card is taken only if it is still in stock and the right amount; then the order is closed
    const took = await env.DB.prepare(`UPDATE gift_cards SET order_id = ?, purchaser_customer_id = ?, handed_at = ?, handed_to = ?, needs_activation = 0
      WHERE id = ? AND printed = 1 AND status = 'active' AND handed_at IS NULL AND order_id IS NULL AND balance_cents = initial_cents AND initial_cents = ? RETURNING id`)
      .bind(o.id, o.customer_id, now(), o.name, cardId, o.subtotal_cents).first();
    if (!took) return c.redirect(`${BASE}?err=taken`);
    const closed = await env.DB.prepare('UPDATE orders SET collected_at = ?, collected_card_id = ? WHERE id = ? AND collected_at IS NULL RETURNING id').bind(now(), cardId, o.id).first();
    if (!closed) {
      await env.DB.prepare('UPDATE gift_cards SET order_id = NULL, purchaser_customer_id = NULL, handed_at = NULL, handed_to = NULL WHERE id = ?').bind(cardId).run();
      return c.redirect(`${BASE}?err=order`);
    }
    await audit(c, 'update', 'printed_gift_cards', cardId, { given_for_order: o.id });
    return c.redirect(`${BASE}?done=given`);
  });

  // ---------------------------------------------------------------- one card
  const id = (c: any) => Number(c.req.param('id'));
  const codeOf = async (env: Env, cardId: number) => (await env.DB.prepare('SELECT code FROM gift_cards WHERE id = ?').bind(cardId).first<{ code: string }>())?.code ?? '';
  admin.post(`${R}/:id{[0-9]+}/activate`, async (c) => {
    await c.env.DB.prepare("UPDATE gift_cards SET needs_activation = 0 WHERE id = ? AND printed = 1 AND status = 'active'").bind(id(c)).run();
    await audit(c, 'update', 'printed_gift_cards', id(c), { activated: true });
    return c.redirect(`${BASE}?done=activated&card=${encodeURIComponent(await codeOf(c.env, id(c)))}`);
  });
  admin.post(`${R}/:id{[0-9]+}/hand`, async (c) => {
    const b = await c.req.parseBody();
    const to = typeof b.to === 'string' ? b.to.trim().slice(0, 120) : '';
    await c.env.DB.prepare(`UPDATE gift_cards SET handed_at = ?, handed_to = ?, needs_activation = 0
      WHERE id = ? AND printed = 1 AND status = 'active' AND handed_at IS NULL AND order_id IS NULL`).bind(now(), to || 'At the studio', id(c)).run();
    await audit(c, 'update', 'printed_gift_cards', id(c), { handed_to: to });
    return c.redirect(`${BASE}?done=handed&card=${encodeURIComponent(await codeOf(c.env, id(c)))}`);
  });
  admin.post(`${R}/:id{[0-9]+}/cancel`, async (c) => {
    const r = await c.env.DB.prepare("UPDATE gift_cards SET status = 'void' WHERE id = ? AND printed = 1 AND status = 'active' AND balance_cents = initial_cents RETURNING id").bind(id(c)).first();
    if (!r) return c.redirect(`${BASE}?err=used&card=${encodeURIComponent(await codeOf(c.env, id(c)))}`);
    await audit(c, 'update', 'printed_gift_cards', id(c), { cancelled: true });
    return c.redirect(`${BASE}?done=cancelled&card=${encodeURIComponent(await codeOf(c.env, id(c)))}`);
  });

  // ---------------------------------------------------------------- the print sheet
  admin.get(`${R}/print`, async (c) => {
    const env = c.env;
    const raw = [...c.req.queries('id') ?? [], ...(c.req.query('ids') ?? '').split(',')];
    const ids = [...new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
    const cards = ids.length ? (await env.DB.prepare(`SELECT id, code, initial_cents FROM gift_cards WHERE printed = 1 AND status <> 'void' AND id IN (${ids.map(() => '?').join(',')}) ORDER BY initial_cents, id`)
      .bind(...ids).all<{ id: number; code: string; initial_cents: number }>()).results : [];
    const { card: words } = await giftWords(env);
    const sheets: (typeof cards)[] = [];
    for (let i = 0; i < cards.length; i += 4) sheets.push(cards.slice(i, i + 4));
    return html(c, (
      <html lang="en-CA">
        <head>
          <meta charset="utf-8" />
          <meta name="robots" content="noindex, nofollow" />
          <title>{`Printed gift cards (${cards.length})`}</title>
          <style dangerouslySetInnerHTML={{ __html: SHEET_CSS + CARD_CSS }} />
        </head>
        <body>
          <div class="bar">
            <a href={BASE}>← Printed gift cards</a>
            <span>{cards.length} card{cards.length === 1 ? '' : 's'} on {sheets.length} A4 sheet{sheets.length === 1 ? '' : 's'}. In the print window choose <b>A4</b>, scale <b>100%</b>, margins <b>None</b> (or “Save as PDF”).</span>
            <button type="button" data-print>Print / Save as PDF</button>
          </div>
          {cards.length === 0 && <p class="none">No cards chosen. Go back and tick the cards to print.</p>}
          {sheets.map((s) => (
            <div class="sheet">
              {s.map((g) => <div class="slot"><CardFace w={words} cents={g.initial_cents} code={g.code} site={site(env)} /></div>)}
            </div>
          ))}
          <script src="/js/admin.js" defer></script>
        </body>
      </html>
    ));
  });
}

const SHEET_CSS = `
@font-face{font-family:'Italiana';src:url('/fonts/italiana-latin-400-normal.woff2') format('woff2')}
@font-face{font-family:'Cormorant Garamond';src:url('/fonts/cormorant-garamond-latin-500-normal.woff2') format('woff2');font-weight:500}
@font-face{font-family:'Cormorant Garamond';src:url('/fonts/cormorant-garamond-latin-500-italic.woff2') format('woff2');font-weight:500;font-style:italic}
@font-face{font-family:'Cormorant Garamond';src:url('/fonts/cormorant-garamond-latin-600-normal.woff2') format('woff2');font-weight:600}
@font-face{font-family:'DM Sans';src:url('/fonts/dm-sans-latin-400-normal.woff2') format('woff2');font-weight:400}
@font-face{font-family:'DM Sans';src:url('/fonts/dm-sans-latin-600-normal.woff2') format('woff2');font-weight:600}
@page{size:A4;margin:0}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#ece6df;font-family:'DM Sans',Arial,sans-serif}
.bar{position:sticky;top:0;display:flex;flex-wrap:wrap;gap:12px;align-items:center;padding:12px 16px;background:#2c2520;color:#f7f1ea;font-size:14px;z-index:2}
.bar a{color:#f3d9c9}.bar span{flex:1;min-width:220px}
.bar button{background:#c1714f;color:#fff;border:0;border-radius:6px;padding:10px 16px;font:inherit;font-weight:600;cursor:pointer}
.none{padding:24px 16px}
.sheet{width:210mm;height:297mm;margin:10mm auto;background:#fff;box-shadow:0 2px 12px rgb(0 0 0/.15);display:grid;grid-template-columns:105mm 105mm;grid-template-rows:148.5mm 148.5mm;position:relative;overflow:hidden;break-after:page;page-break-after:always}
.sheet:last-child{break-after:auto;page-break-after:auto}
.sheet::before{content:'';position:absolute;left:105mm;top:0;bottom:0;border-left:.2mm dashed #b8aca3}
.sheet::after{content:'';position:absolute;top:148.5mm;left:0;right:0;border-top:.2mm dashed #b8aca3}
.slot{display:flex;align-items:center;justify-content:center}
@media print{body{background:#fff}.bar{display:none}.sheet{margin:0;box-shadow:none}}
@media screen and (max-width:820px){.sheet{zoom:.45}}
`;
