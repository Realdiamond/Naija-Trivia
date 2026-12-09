// Small static files bundled into the Worker (stylesheets, fonts, logo).
// Bundling avoids a separate asset upload step and keeps the site to a single deployable unit.
import siteCss from '../public/styles.css';
import adminCss from '../public/admin.css';
import editorCss from '../public/editor.css';
import editorJs from '../public/js/editor.js';
import siteJs from '../public/js/site.js';
import adminJs from '../public/js/admin.js';
import adminThemeJs from '../public/js/admin-theme.js';
import notifyJs from '../public/js/notify.js';
import bookJs from '../public/js/book.js';
import checkoutJs from '../public/js/checkout.js';
import phoneJs from '../public/js/phone.js';
import phoneFieldJs from '../public/js/phone-field.js';
import phoneUtilsJs from '../public/js/phone-utils.js';
import phoneCss from '../public/phone.css';
import flags from '../public/brand/flags.webp';
import flags2x from '../public/brand/flags@2x.webp';
import logo from '../public/brand/logo.webp';
import fraunces from '../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2';
import frauncesItalic from '../node_modules/@fontsource-variable/fraunces/files/fraunces-latin-full-italic.woff2';
import italiana from '../node_modules/@fontsource/italiana/files/italiana-latin-400-normal.woff2';
import cormorant500 from '../node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-normal.woff2';
import cormorant500i from '../node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-500-italic.woff2';
import cormorant600 from '../node_modules/@fontsource/cormorant-garamond/files/cormorant-garamond-latin-600-normal.woff2';
import dmSans400 from '../node_modules/@fontsource/dm-sans/files/dm-sans-latin-400-normal.woff2';
import dmSans500 from '../node_modules/@fontsource/dm-sans/files/dm-sans-latin-500-normal.woff2';
import dmSans600 from '../node_modules/@fontsource/dm-sans/files/dm-sans-latin-600-normal.woff2';
import bricolage from '../node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2';

type File = { body: string | ArrayBuffer; type: string; immutable: boolean };

export const STATIC: Record<string, File> = {
  // CSS changes with each deploy, so browsers revalidate it (ETag) instead of caching for a year.
  '/styles.css': { body: siteCss, type: 'text/css; charset=utf-8', immutable: false },
  '/admin.css': { body: adminCss, type: 'text/css; charset=utf-8', immutable: false },
  '/editor.css': { body: editorCss, type: 'text/css; charset=utf-8', immutable: false },
  '/js/editor.js': { body: editorJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/js/site.js': { body: siteJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/js/book.js': { body: bookJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/js/checkout.js': { body: checkoutJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/js/admin.js': { body: adminJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/js/notify.js': { body: notifyJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/js/admin-theme.js': { body: adminThemeJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/brand/logo.webp': { body: logo, type: 'image/webp', immutable: false },
  // the phone number box on the checkout (intl-tel-input, served from this site, never from another server)
  '/js/phone.js': { body: phoneJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  // the same phone box on the site's other forms (Contact, Glaze Lab, waiting list, admin)
  '/js/phone-field.js': { body: phoneFieldJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/js/phone-utils.js': { body: phoneUtilsJs as unknown as string, type: 'text/javascript; charset=utf-8', immutable: false },
  '/phone.css': { body: phoneCss, type: 'text/css; charset=utf-8', immutable: false },
  '/brand/flags.webp': { body: flags, type: 'image/webp', immutable: false },
  '/brand/flags@2x.webp': { body: flags2x, type: 'image/webp', immutable: false },
  '/fonts/fraunces-latin-full-normal.woff2': { body: fraunces, type: 'font/woff2', immutable: true },
  '/fonts/fraunces-latin-full-italic.woff2': { body: frauncesItalic, type: 'font/woff2', immutable: true },
  '/fonts/italiana-latin-400-normal.woff2': { body: italiana, type: 'font/woff2', immutable: true },
  '/fonts/cormorant-garamond-latin-500-normal.woff2': { body: cormorant500, type: 'font/woff2', immutable: true },
  '/fonts/cormorant-garamond-latin-500-italic.woff2': { body: cormorant500i, type: 'font/woff2', immutable: true },
  '/fonts/cormorant-garamond-latin-600-normal.woff2': { body: cormorant600, type: 'font/woff2', immutable: true },
  '/fonts/dm-sans-latin-400-normal.woff2': { body: dmSans400, type: 'font/woff2', immutable: true },
  '/fonts/dm-sans-latin-500-normal.woff2': { body: dmSans500, type: 'font/woff2', immutable: true },
  '/fonts/dm-sans-latin-600-normal.woff2': { body: dmSans600, type: 'font/woff2', immutable: true },
  '/fonts/bricolage-grotesque-latin-wght-normal.woff2': { body: bricolage, type: 'font/woff2', immutable: true },
};

const etags = new Map<string, string>();
async function etagFor(path: string, body: string | ArrayBuffer) {
  let tag = etags.get(path);
  if (!tag) {
    const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
    const d = await crypto.subtle.digest('SHA-1', bytes);
    tag = `"${[...new Uint8Array(d)].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('')}"`;
    etags.set(path, tag);
  }
  return tag;
}

export async function serveStatic(path: string, req: Request): Promise<Response | null> {
  const f = STATIC[path];
  if (!f) return null;
  const etag = await etagFor(path, f.body);
  const headers = {
    'Content-Type': f.type,
    ETag: etag,
    'Cache-Control': f.immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
  };
  if (req.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
  return new Response(f.body, { headers });
}
