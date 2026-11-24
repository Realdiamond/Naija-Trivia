export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  SITE_URL: string;
  TIMEZONE: string;
  /** 'preview' adds noindex headers so search engines skip the preview site */
  ENVIRONMENT?: string;
  /** Public address used in ad links (defaults to the address the admin is opened on) */
  PUBLIC_URL?: string;
  /** 'sandbox' (default) or 'production' */
  SQUARE_ENV?: string;
  /** Public Square ids (safe to show in the page) */
  SQUARE_APP_ID?: string;
  SQUARE_LOCATION_ID?: string;
  /** Secrets — set with `wrangler secret put`, never in code or wrangler.jsonc */
  SQUARE_ACCESS_TOKEN?: string;
  SQUARE_WEBHOOK_SIGNATURE_KEY?: string;
  /** Email via the studio's Hostinger mailbox. SMTP_PASSWORD is a secret; SMTP_USER defaults to the studio address. */
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  /** Google Calendar service account. GOOGLE_SA_KEY (private key PEM) is a secret. */
  GOOGLE_SA_EMAIL?: string;
  GOOGLE_SA_KEY?: string;
  GCAL_ID?: string;
  /** Cloudflare Turnstile on booking forms (optional). The secret is a Worker secret. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  /** "off" holds back reminders, follow-ups and waiting-list emails (used on production until launch day). */
  AUTO_EMAILS?: string;
  /** Set per request only while a signed-in admin previews unpublished changes from the visual editor. */
  VE?: { slug: string; page: import('./lib/pagedraft').PageDraft | null; site: import('./lib/pagedraft').SiteText | null };
};
