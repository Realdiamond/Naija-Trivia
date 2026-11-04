/**
 * Heroku cost guard (docs/deploy/heroku.md, "Cost guard"). GitHub Actions runs it every three
 * hours with a Heroku API key, so it keeps checking even while the Eco apps sleep:
 *
 *  - It adds up the monthly price of everything on the account: the Eco plan, every paid dyno and
 *    every add-on. Heroku bills none of these by use, so the total is the most the month can cost.
 *  - Over the budget, it switches paid dynos back to Eco (or stops them if that fails) so the bill
 *    stops growing. It never removes an add-on: that would delete the data in it.
 *  - It warns when the Eco hours are nearly used up (the apps then sleep until next month) and
 *    when Heroku has an unpaid bill and plans to suspend the account.
 *
 * A warning opens a GitHub issue that mentions the owner (or comments on the open one, at most
 * every 12 hours while nothing changes) and fails the run. The issue closes itself once all is well.
 *
 *   HEROKU_API_KEY=… node scripts/cost-guard.mjs
 *
 * Repository variables: HEROKU_MONTHLY_BUDGET (US$, default 13), ECO_HOURS_WARNING (hours,
 * default 100) and COST_GUARD_STOP (default true; false only warns).
 */
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ISSUE_TITLE = 'Heroku cost alert';
const ECO_PLAN_CENTS = 500;
/** What a paid dyno costs at least (Basic) when Heroku doesn't say. */
const UNKNOWN_DYNO_CENTS = 700;
const REMIND_EVERY_MS = 12 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const dollars = (cents) => `US$${(cents / 100).toFixed(2)}`;
const isEco = (name) => String(name ?? '').toLowerCase() === 'eco';

/**
 * The monthly price of what is on the account. `formations` are every owned app's process types
 * (with `app.name`), `sizes` Heroku's dyno sizes and `addons` the owned apps' add-ons.
 */
export function monthlyCost({ formations, sizes, addons, ecoPlan }) {
  const sizeById = new Map(sizes.map((s) => [s.id, s]));
  const lines = [];
  const paidApps = new Set();
  if (ecoPlan) lines.push({ what: 'Eco dyno plan (1,000 hours, all apps)', cents: ECO_PLAN_CENTS });
  for (const f of formations) {
    if (!f.quantity) continue;
    const size = sizeById.get(f.dyno_size?.id);
    const name = size?.name ?? f.dyno_size?.name ?? f.size;
    if (isEco(name)) continue;
    const each = size?.cost?.unit === 'month' && size.cost.cents > 0 ? size.cost.cents : UNKNOWN_DYNO_CENTS;
    lines.push({ what: `${f.app.name}: ${f.quantity} × ${name} ${f.type} dyno`, cents: each * f.quantity });
    paidApps.add(f.app.name);
  }
  for (const a of addons) {
    const price = a.billed_price;
    const cents = price && price.unit === 'month' ? price.cents : 0;
    lines.push({ what: `${a.app?.name ?? 'account'}: ${a.plan?.name ?? a.name}`, cents });
  }
  return { totalCents: lines.reduce((sum, l) => sum + l.cents, 0), lines, paidApps: [...paidApps] };
}

/** Eco hours left this month, and when they run out at the rate so far (from day 3 on). */
export function ecoHours(quota, now) {
  if (!quota || !quota.account_quota) return null;
  const left = Math.max(0, quota.account_quota - quota.quota_used) / 3600;
  const total = quota.account_quota / 3600;
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const monthEnd = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const elapsedHours = (now.getTime() - monthStart) / HOUR_MS;
  const used = quota.quota_used / 3600;
  let runsOutAt = null;
  if (elapsedHours >= 72 && used > 0) {
    const at = now.getTime() + (left / (used / elapsedHours)) * HOUR_MS;
    if (at < monthEnd) runsOutAt = new Date(at);
  }
  return { left, total, runsOutAt };
}

/** The warnings for this run, each with a kind (to tell a new problem from a repeat) and text. */
export function assess({ cost, budgetCents, eco, ecoWarningHours, delinquency, account }) {
  const alerts = [];
  if (cost.totalCents > budgetCents) {
    alerts.push({
      kind: 'over-budget',
      text: `Everything on Heroku now costs ${dollars(cost.totalCents)} a month, over the ${dollars(budgetCents)} budget.`,
    });
  }
  if (eco && eco.left < ecoWarningHours) {
    alerts.push({
      kind: 'eco-hours',
      text: `Only ${Math.floor(eco.left)} of ${Math.round(eco.total)} Eco hours are left this month. When they run out, the apps sleep until the 1st (nothing more is charged).`,
    });
  } else if (eco?.runsOutAt) {
    alerts.push({
      kind: 'eco-hours',
      text: `At this rate the Eco hours run out around ${eco.runsOutAt.toUTCString().slice(0, 16)}, and the apps then sleep until the 1st (nothing more is charged).`,
    });
  }
  const suspension = delinquency?.scheduled_suspension_time;
  if (suspension || account?.delinquent_at || account?.suspended_at) {
    alerts.push({
      kind: 'unpaid',
      text: `Heroku has an unpaid bill${suspension ? ` and will suspend the account on ${new Date(suspension).toUTCString().slice(0, 16)}` : ''}. Open Account settings → Billing on Heroku.`,
    });
  }
  return alerts;
}

/** The formation updates that put an app back on Eco, and the ones that stop its paid dynos. */
export function fixesFor(appFormations, sizes) {
  const sizeById = new Map(sizes.map((s) => [s.id, s]));
  const eco = sizes.find((s) => isEco(s.name));
  const toEco = appFormations.map((f) => ({
    type: f.type,
    quantity: Math.min(f.quantity, 1),
    dyno_size: eco ? { id: eco.id } : { name: 'eco' },
  }));
  const stop = appFormations
    .filter(
      (f) => f.quantity > 0 && !isEco(sizeById.get(f.dyno_size?.id)?.name ?? f.dyno_size?.name ?? f.size),
    )
    .map((f) => ({ type: f.type, quantity: 0 }));
  return { toEco, stop };
}

/** Whether to post on the open issue: something changed, or the last post is 12 hours old. */
export function shouldPost({ kinds, lastPost, now }) {
  if (!lastPost) return true;
  if (lastPost.kinds !== kinds) return true;
  return now.getTime() - new Date(lastPost.at).getTime() >= REMIND_EVERY_MS;
}

const KINDS_MARK = /<!-- cost-guard:kinds=([^ ]*) -->/;

function report({ cost, budgetCents, eco, actions }) {
  const rows = cost.lines.map((l) => `| ${l.what} | ${dollars(l.cents)} |`);
  return [
    `| On the account | Per month |`,
    `|---|---|`,
    ...rows,
    `| **Total** (budget ${dollars(budgetCents)}) | **${dollars(cost.totalCents)}** |`,
    '',
    eco
      ? `Eco hours left this month: ${Math.floor(eco.left)} of ${Math.round(eco.total)}.`
      : 'Eco hours: not available.',
    ...(actions.length ? ['', '**What the guard did:**', ...actions.map((a) => `- ${a}`)] : []),
  ].join('\n');
}

function heroku(key) {
  return async function request(path, { method = 'GET', body, variant } = {}) {
    const res = await fetch(`https://api.heroku.com${path}`, {
      method,
      headers: {
        Accept: `application/vnd.heroku+json; version=3${variant ? `.${variant}` : ''}`,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'User-Agent': 'sheyyousabi-cost-guard',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => ({}));
      throw new Error(`Heroku ${method} ${path}: ${res.status} ${detail.message ?? ''}`.trim());
    }
    return res.json();
  };
}

function github(env) {
  const base = `${env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${env.GITHUB_REPOSITORY}`;
  return async function request(path, { method = 'GET', body } = {}) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        'User-Agent': 'sheyyousabi-cost-guard',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path}: ${res.status}`);
    return res.json();
  };
}

/** Everything the guard looks at, read fresh from Heroku. */
async function snapshot(api) {
  const account = await api('/account');
  const [apps, addons, sizes, delinquency, quota] = await Promise.all([
    api('/apps'),
    api('/addons'),
    api('/dyno-sizes'),
    api('/account/delinquency').catch(() => null),
    // The Heroku CLI's own call for `heroku ps`; null before the Eco plan is subscribed.
    api(`/accounts/${account.id}/actions/get-quota`, { variant: 'account-quotas' }).catch(() => null),
  ]);
  const owned = apps.filter((a) => a.owner?.id === account.id);
  const ownedIds = new Set(owned.map((a) => a.id));
  const formations = (await Promise.all(owned.map((a) => api(`/apps/${a.id}/formation`)))).flat();
  return {
    account,
    owned,
    sizes,
    delinquency,
    quota,
    formations,
    addons: addons.filter((a) => ownedIds.has(a.app?.id)),
  };
}

export async function main(env = process.env, now = new Date()) {
  const summary = (text) => env.GITHUB_STEP_SUMMARY && appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
  if (!env.HEROKU_API_KEY) {
    const text =
      'HEROKU_API_KEY is not set, so there is nothing to check yet. Add it under Settings → Secrets and variables → Actions.';
    console.log(text);
    summary(text);
    return 0;
  }
  const budgetCents = Math.round(Number(env.HEROKU_MONTHLY_BUDGET || 13) * 100);
  const ecoWarningHours = Number(env.ECO_HOURS_WARNING || 100);
  const stopOverBudget = (env.COST_GUARD_STOP || 'true') !== 'false';
  const api = heroku(env.HEROKU_API_KEY);

  let alerts;
  let body;
  try {
    let snap = await snapshot(api);
    const ecoPlan =
      Boolean(snap.quota?.account_quota) || snap.formations.some((f) => isEco(f.dyno_size?.name ?? f.size));
    let cost = monthlyCost({ ...snap, ecoPlan });
    const actions = [];
    if (cost.totalCents > budgetCents && stopOverBudget) {
      for (const appName of cost.paidApps) {
        const app = snap.owned.find((a) => a.name === appName);
        const { toEco, stop } = fixesFor(
          snap.formations.filter((f) => f.app.id === app.id),
          snap.sizes,
        );
        try {
          await api(`/apps/${app.id}/formation`, { method: 'PATCH', body: { updates: toEco } });
          actions.push(`Switched ${appName} back to Eco dynos.`);
        } catch (error) {
          await api(`/apps/${app.id}/formation`, { method: 'PATCH', body: { updates: stop } });
          actions.push(
            `Couldn't switch ${appName} to Eco (${error.message}), so its paid dynos are stopped.`,
          );
        }
      }
      if (actions.length) {
        snap = await snapshot(api);
        cost = monthlyCost({ ...snap, ecoPlan });
      }
    }
    const eco = ecoHours(snap.quota, now);
    alerts = assess({
      cost,
      budgetCents,
      eco,
      ecoWarningHours,
      delinquency: snap.delinquency,
      account: snap.account,
    });
    if (actions.length && cost.totalCents <= budgetCents) {
      alerts.unshift({
        kind: 'fixed',
        text: 'The account went over budget, and the guard brought it back under.',
      });
    }
    if (cost.totalCents > budgetCents) {
      const raise =
        'If the extra is on purpose, raise HEROKU_MONTHLY_BUDGET (repository Settings → Secrets and variables → Actions → Variables).';
      alerts.push(
        stopOverBudget
          ? {
              kind: 'still-over',
              text: `What keeps it over budget is add-ons, which the guard won't remove (that would delete their data): change or remove them on Heroku. ${raise}`,
            }
          : { kind: 'still-over', text: `COST_GUARD_STOP is false, so the guard only warns. ${raise}` },
      );
    }
    body = report({ cost, budgetCents, eco, actions });
  } catch (error) {
    alerts = [
      {
        kind: 'error',
        text: `The guard couldn't check Heroku: ${error.message.replace(/\.+$/, '')}. Is HEROKU_API_KEY still valid?`,
      },
    ];
    body = '';
  }

  const kinds = alerts.map((a) => a.kind).join(',');
  console.log(alerts.length ? alerts.map((a) => `ALERT: ${a.text}`).join('\n') : 'All within budget.');
  console.log(body);
  summary(`${alerts.map((a) => `- **${a.text}**`).join('\n')}\n\n${body}`);
  if (env.GITHUB_TOKEN && env.GITHUB_REPOSITORY) await notify(github(env), { env, alerts, kinds, body, now });
  return alerts.length ? 1 : 0;
}

async function notify(gh, { env, alerts, kinds, body, now }) {
  const open = (await gh('/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100')).find(
    (i) => i.title === ISSUE_TITLE,
  );
  const run = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`;
  if (!alerts.length) {
    if (open) {
      await gh(`/issues/${open.number}/comments`, {
        method: 'POST',
        body: { body: `All clear: everything is back within budget.\n\n${body}\n\n[This check](${run})` },
      });
      await gh(`/issues/${open.number}`, {
        method: 'PATCH',
        body: { state: 'closed', state_reason: 'completed' },
      });
    }
    return;
  }
  const text = [
    `@${env.GITHUB_REPOSITORY_OWNER}, the Heroku cost guard found something:`,
    '',
    ...alerts.map((a) => `- ${a.text}`),
    '',
    body,
    '',
    `[This check](${run}). It runs every three hours and closes this issue when all is well again.`,
    `<!-- cost-guard:kinds=${kinds} -->`,
  ].join('\n');
  if (!open) {
    await gh('/issues', { method: 'POST', body: { title: ISSUE_TITLE, body: text } });
    return;
  }
  // Only the last day's comments matter, and asking for those stays right however long the issue gets.
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const comments = await gh(`/issues/${open.number}/comments?since=${since}&per_page=100`);
  const posts = [{ body: open.body, created_at: open.created_at }, ...comments].filter((c) =>
    KINDS_MARK.test(c.body ?? ''),
  );
  const last = posts.at(-1);
  const lastPost = last && { kinds: KINDS_MARK.exec(last.body)[1], at: last.created_at };
  if (shouldPost({ kinds, lastPost, now })) {
    await gh(`/issues/${open.number}/comments`, { method: 'POST', body: { body: text } });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error);
      process.exit(1);
    },
  );
}
