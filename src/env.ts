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
};
