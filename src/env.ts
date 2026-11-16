export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  SITE_URL: string;
  TIMEZONE: string;
  /** 'preview' adds noindex headers so search engines skip the preview site */
  ENVIRONMENT?: string;
  /** Public address used in ad links (defaults to the address the admin is opened on) */
  PUBLIC_URL?: string;
};
