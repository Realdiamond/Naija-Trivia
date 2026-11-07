/**
 * Heroku cost guard (docs/deploy/heroku.md, "Cost guard"). GitHub Actions runs it every
 * hour with a Heroku API key, so it keeps checking even while the Eco apps sleep. It covers the
 * whole account, every app on it, not one app:
 *
 *  - It adds up the monthly price of everything on the account: the Eco plan, every paid dyno and
 *    every add-on. Heroku bills none of these by use, so the total is the most the month can cost.
 *    A paid add-on from a company other than Heroku counts as over budget whatever the total, since
 *    the Student credit doesn't pay for those.
 *  - Over the budget it acts, cheapest loss first: paid dynos go back to Eco (or stop if that
 *    fails); then add-ons added in the last 24 hours are removed, newest first, until it is within
 *    budget. Older add-ons, and the game app's own database and Redis, are never removed, because
 *    removing an add-on deletes its data: it alerts about those instead.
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
/** An add-on this new has had little time to gather data, so removing it loses little. */
const NEW_ADDON_MS = 24 * HOUR_MS;
/** The game app's planned add-ons, which the guard never removes. */
const PLANNED_PLANS = ['heroku-postgresql:essential-0', 'heroku-redis:mini'];

const dollars = (cents) => `US$${(cents / 100).toFixed(2)}`;
const isEco = (name) => String(name ?? '').toLowerCase() === 'eco';

/**
 * The monthly price of what is on the account. `formations` are every owned app's process types
 * (with `app.name`), `sizes` Heroku's dyno sizes and `addons` the owned apps' add-ons. Paid
 * add-ons from other companies are also listed in `notCovered`: the Student credit skips them.
 */
export function monthlyCost({ formations, sizes, addons, ecoPlan }) {
  const sizeById = new Map(sizes.map((s) => [s.id, s]));
  const lines = [];
  const paidApps = new Set();
  const paidAddons = [];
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
    const plan = a.plan?.name ?? a.name;
    const thirdParty = !String(a.addon_service?.name ?? plan).startsWith('heroku-');
    lines.push({
      what: `${a.app?.name ?? 'account'}: ${plan}${thirdParty && cents ? ' (not paid by the credit)' : ''}`,
      cents,
    });
    if (cents > 0) {
      paidAddons.push({
        id: a.id,
        appId: a.app?.id,
        appName: a.app?.name,
        plan,
        cents,
        thirdParty,
        createdAt: a.created_at,
      });
    }
  }
  return {
    totalCents: lines.reduce((sum, l) => sum + l.cents, 0),
    lines,
    paidApps: [...paidApps],
    paidAddons,
    notCovered: paidAddons.filter((a) => a.thirdParty),
  };
}

/** Over budget: more than the budget in all, or any paid add-on the credit doesn't cover. */
export const isOver = (cost, budgetCents) => cost.totalCents > budgetCents || cost.notCovered.length > 0;

/**
 * The add-ons to remove to get back within budget: only ones added in the last 24 hours, never the
 * game app's planned database and Redis. Paid add-ons the credit doesn't cover go first, then the
 * newest, until the total fits.
 */
export function addonsToRemove(cost, { budgetCents, gameApp, now }) {
  const removable = cost.paidAddons
    .filter((a) => now.getTime() - new Date(a.createdAt).getTime() < NEW_ADDON_MS)
    .filter((a) => !(a.appName === gameApp && PLANNED_PLANS.includes(a.plan)))
    .sort(
      (a, b) => Number(b.thirdParty) - Number(a.thirdParty) || new Date(b.createdAt) - new Date(a.createdAt),
    );
  const picked = [];
  let total = cost.totalCents;
  let notCovered = cost.notCovered.length;
  for (const a of removable) {
    if (total <= budgetCents && notCovered === 0) break;
    if (total <= budgetCents && !a.thirdParty) continue;
    picked.push(a);
    total -= a.cents;
    if (a.thirdParty) notCovered -= 1;
  }
  return picked;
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
  if (cost.notCovered?.length) {
    alerts.push({
      kind: 'not-covered',
      text: `${cost.notCovered.map((a) => `${a.plan} on ${a.appName}`).join(', ')} is from another company, so the Student credit doesn't pay for it: it is charged to your card.`,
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

const HOUR = 3_600_000;
/** Heroku prorates a monthly price to the second, over a 720-hour month, up to the full price. */
const MONTH_HOURS = 720;

/**
 * About how much this month has used so far (the owner's ask of 7 Nov 2026): the Eco plan in full,
 * and each paid add-on for the hours it has been on the account this month. Dynos other than Eco
 * are counted for the whole month to date, since Heroku doesn't say when they were scaled up.
 */
export function usedThisMonth({ cost, ecoPlan, now }) {
  const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const hoursSince = (from) => Math.max(0, (now.getTime() - Math.max(monthStart, from)) / HOUR);
  let cents = ecoPlan ? ECO_PLAN_CENTS : 0;
  for (const a of cost.paidAddons) {
    const created = a.createdAt ? Date.parse(a.createdAt) : monthStart;
    cents += Math.min(a.cents, (a.cents * hoursSince(created)) / MONTH_HOURS);
  }
  const addonCents = cost.paidAddons.reduce((sum, a) => sum + a.cents, 0);
  const dynoCents = cost.totalCents - addonCents - (ecoPlan ? ECO_PLAN_CENTS : 0);
  cents += Math.min(dynoCents, (dynoCents * hoursSince(monthStart)) / MONTH_HOURS);
  return Math.round(cents);
}

/** Heroku's own figures: credits (what is left of each) and the last invoice. */
function billing({ credits, invoices }) {
  const lines = [];
  for (const c of Array.isArray(credits) ? credits : []) {
    const when = c.expires_at ? `, until ${c.expires_at.slice(0, 10)}` : '';
    lines.push(
      `- Credit "${c.title ?? 'credit'}": ${dollars(c.balance ?? 0)} left of ${dollars(c.amount ?? 0)}${when}.`,
    );
  }
  const last = [...(Array.isArray(invoices) ? invoices : [])].sort((a, b) =>
    String(b.period_start).localeCompare(String(a.period_start)),
  )[0];
  if (last) {
    lines.push(
      `- Last invoice: ${String(last.period_start).slice(0, 10)} to ${String(last.period_end).slice(0, 10)}, ${dollars(Math.round(Number(last.total ?? last.charges_total ?? 0)))} (${last.state === 1 ? 'paid' : `state ${last.state}`}).`,
    );
  }
  return lines;
}

function report({ cost, budgetCents, eco, actions, used, account }) {
  const rows = cost.lines.map((l) => `| ${l.what} | ${dollars(l.cents)} |`);
  return [
    ...(used !== undefined
      ? [
          `**Used so far this month: about ${dollars(used)} of ${dollars(budgetCents)}** (worked out from the account).`,
          '',
        ]
      : []),
    ...(account?.length ? ['From Heroku:', ...account, ''] : []),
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
  const gameApp = env.HEROKU_APP || 'sheyyousabi-staging';
  const api = heroku(env.HEROKU_API_KEY);

  let alerts;
  let body;
  try {
    let snap = await snapshot(api);
    const ecoPlan =
      Boolean(snap.quota?.account_quota) || snap.formations.some((f) => isEco(f.dyno_size?.name ?? f.size));
    let cost = monthlyCost({ ...snap, ecoPlan });
    const actions = [];
    if (isOver(cost, budgetCents) && stopOverBudget) {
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
      const removals = isOver(cost, budgetCents) ? addonsToRemove(cost, { budgetCents, gameApp, now }) : [];
      for (const a of removals) {
        await api(`/apps/${a.appId}/addons/${a.id}`, { method: 'DELETE' });
        actions.push(
          `Removed ${a.plan} from ${a.appName} (${dollars(a.cents)} a month, added in the last day).`,
        );
      }
      if (removals.length) {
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
    if (actions.length && !isOver(cost, budgetCents)) {
      alerts.unshift({
        kind: 'fixed',
        text: 'The account went over budget, and the guard brought it back under.',
      });
    }
    if (isOver(cost, budgetCents)) {
      const raise =
        'If the extra is on purpose, raise HEROKU_MONTHLY_BUDGET (repository Settings → Secrets and variables → Actions → Variables).';
      alerts.push(
        stopOverBudget
          ? {
              kind: 'still-over',
              text: `What keeps it over budget is add-ons older than a day or the game's own database and Redis, which the guard won't remove because that would delete their data: change or remove them on Heroku. ${raise}`,
            }
          : { kind: 'still-over', text: `COST_GUARD_STOP is false, so the guard only warns. ${raise}` },
      );
    }
    const used = usedThisMonth({ cost, ecoPlan, now });
    const [credits, invoices] = await Promise.all([
      api('/account/credits').catch(() => null),
      api('/account/invoices').catch(() => null),
    ]);
    body = report({ cost, budgetCents, eco, actions, used, account: billing({ credits, invoices }) });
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
    `[This check](${run}). It runs every hour and closes this issue when all is well again.`,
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
