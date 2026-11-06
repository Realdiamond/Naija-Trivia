/** The database a one-off script works on: DATABASE_URL, or the Heroku app's (HEROKU_API_KEY and HEROKU_APP). */
export async function databaseUrl(): Promise<string> {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const key = process.env.HEROKU_API_KEY;
  const app = process.env.HEROKU_APP;
  if (!key || !app) throw new Error('Set DATABASE_URL, or HEROKU_API_KEY and HEROKU_APP.');
  const res = await fetch(`https://api.heroku.com/apps/${encodeURIComponent(app)}/config-vars`, {
    headers: { Accept: 'application/vnd.heroku+json; version=3', Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`Heroku answered ${res.status} for ${app}'s settings.`);
  const url = ((await res.json()) as Record<string, string>).DATABASE_URL;
  if (!url) throw new Error(`${app} has no DATABASE_URL.`);
  return url;
}
