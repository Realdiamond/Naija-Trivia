/** node --test scripts/cost-guard.test.mjs (run by `pnpm test`) */
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  addonsToRemove,
  assess,
  ecoHours,
  fixesFor,
  isOver,
  ISSUE_TITLE,
  main,
  monthlyCost,
  usedThisMonth,
  shouldPost,
} from './cost-guard.mjs';

const SIZES = [
  { id: 'size-eco', name: 'Eco', cost: null },
  { id: 'size-basic', name: 'Basic', cost: { cents: 700, unit: 'month' } },
  { id: 'size-std', name: 'Standard-1X', cost: { cents: 2500, unit: 'month' } },
];
const game = { id: 'app-game', name: 'sheyyousabi-staging' };
const formation = (type, size, quantity = 1, app = game) => ({
  app,
  type,
  quantity,
  dyno_size: { id: `size-${size}` },
});
const ADDONS = [
  { app: game, plan: { name: 'heroku-postgresql:essential-0' }, billed_price: { cents: 500, unit: 'month' } },
  { app: game, plan: { name: 'heroku-redis:mini' }, billed_price: { cents: 300, unit: 'month' } },
];
const HOUR = 3600;

describe('monthlyCost', () => {
  it('prices the planned setup at exactly US$13', () => {
    const cost = monthlyCost({
      formations: [formation('web', 'eco'), formation('worker', 'eco')],
      sizes: SIZES,
      addons: ADDONS,
      ecoPlan: true,
    });
    assert.equal(cost.totalCents, 1300);
    assert.deepEqual(cost.paidApps, []);
  });

  it('counts paid dynos by quantity, skips stopped ones, and names the app', () => {
    const cost = monthlyCost({
      formations: [formation('web', 'std', 2), formation('worker', 'basic', 0)],
      sizes: SIZES,
      addons: [],
      ecoPlan: false,
    });
    assert.equal(cost.totalCents, 5000);
    assert.deepEqual(cost.paidApps, ['sheyyousabi-staging']);
  });

  it('assumes at least a Basic price for a paid dyno Heroku gives no price for', () => {
    const cost = monthlyCost({
      formations: [{ app: game, type: 'web', quantity: 1, dyno_size: { id: 'size-new', name: 'Fancy-9X' } }],
      sizes: SIZES,
      addons: [],
      ecoPlan: false,
    });
    assert.equal(cost.totalCents, 700);
  });
});

describe('ecoHours', () => {
  it('is empty without an Eco plan', () => {
    assert.equal(ecoHours(null, new Date()), null);
    assert.equal(ecoHours({ account_quota: 0, quota_used: 0 }, new Date()), null);
  });

  it('projects when the hours run out, from day 3 on', () => {
    // 10 days in, 600 hours used: 60 a day, so the last 400 last about another 6.7 days.
    const now = new Date(Date.UTC(2026, 10, 11));
    const eco = ecoHours({ account_quota: 1000 * HOUR, quota_used: 600 * HOUR }, now);
    assert.equal(Math.round(eco.left), 400);
    assert.equal(eco.runsOutAt.getUTCDate(), 17);
    assert.equal(
      ecoHours({ account_quota: 1000 * HOUR, quota_used: 600 * HOUR }, new Date(Date.UTC(2026, 10, 2)))
        .runsOutAt,
      null,
    );
  });

  it('says nothing when the hours last the month', () => {
    const eco = ecoHours(
      { account_quota: 1000 * HOUR, quota_used: 100 * HOUR },
      new Date(Date.UTC(2026, 10, 11)),
    );
    assert.equal(eco.runsOutAt, null);
  });
});

describe('assess', () => {
  const base = { budgetCents: 1300, ecoWarningHours: 100, delinquency: null, account: {} };

  it('is quiet at the budget', () => {
    assert.deepEqual(
      assess({ ...base, cost: { totalCents: 1300 }, eco: { left: 900, total: 1000, runsOutAt: null } }),
      [],
    );
  });

  it('warns over the budget, on low Eco hours and on an unpaid bill', () => {
    const kinds = assess({
      ...base,
      cost: { totalCents: 2000 },
      eco: { left: 50, total: 1000, runsOutAt: null },
      delinquency: { scheduled_suspension_time: '2026-11-20T00:00:00Z' },
    }).map((a) => a.kind);
    assert.deepEqual(kinds, ['over-budget', 'eco-hours', 'unpaid']);
  });
});

describe('fixesFor', () => {
  it('moves every process type to Eco, and otherwise stops only the paid ones', () => {
    const { toEco, stop } = fixesFor([formation('web', 'basic', 2), formation('worker', 'eco', 0)], SIZES);
    assert.deepEqual(toEco, [
      { type: 'web', quantity: 1, dyno_size: { id: 'size-eco' } },
      { type: 'worker', quantity: 0, dyno_size: { id: 'size-eco' } },
    ]);
    assert.deepEqual(stop, [{ type: 'web', quantity: 0 }]);
  });
});

describe('shouldPost', () => {
  const now = new Date('2026-11-05T12:00:00Z');
  it('posts the first time, on a change, and every 12 hours', () => {
    assert.equal(shouldPost({ kinds: 'eco-hours', lastPost: undefined, now }), true);
    assert.equal(
      shouldPost({ kinds: 'eco-hours', lastPost: { kinds: 'unpaid', at: '2026-11-05T11:00:00Z' }, now }),
      true,
    );
    assert.equal(
      shouldPost({ kinds: 'eco-hours', lastPost: { kinds: 'eco-hours', at: '2026-11-05T03:00:00Z' }, now }),
      false,
    );
    assert.equal(
      shouldPost({ kinds: 'eco-hours', lastPost: { kinds: 'eco-hours', at: '2026-11-04T23:00:00Z' }, now }),
      true,
    );
  });
});

describe('main', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  /** A fake Heroku and GitHub: `routes` maps "METHOD url-part" to a reply; calls are recorded. */
  function fake(routes) {
    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
      // The longest matching route wins, so /account doesn't answer for /accounts/…/get-quota.
      const key = Object.keys(routes)
        .filter((k) => {
          const [m, part] = k.split(' ');
          return m === method && String(url).includes(part);
        })
        .sort((a, b) => b.length - a.length)[0];
      const reply = key ? routes[key] : undefined;
      const value = typeof reply === 'function' ? reply() : reply;
      if (value === undefined) return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
      return new Response(JSON.stringify(value), { status: 200 });
    };
    return calls;
  }

  const env = {
    HEROKU_API_KEY: 'test-key',
    GITHUB_TOKEN: 'gh-token',
    GITHUB_REPOSITORY: 'owner/repo',
    GITHUB_REPOSITORY_OWNER: 'owner',
    GITHUB_RUN_ID: '1',
  };
  const now = new Date(Date.UTC(2026, 10, 5));
  const heroku = (formations) => ({
    'GET api.heroku.com/account/delinquency': {
      scheduled_suspension_time: null,
      scheduled_deletion_time: null,
    },
    'GET api.heroku.com/account': { id: 'me' },
    'GET api.heroku.com/apps/app-game/formation': formations,
    'GET api.heroku.com/apps': [
      { ...game, owner: { id: 'me' } },
      { id: 'other', name: 'friends-app', owner: { id: 'you' } },
    ],
    'GET api.heroku.com/addons': [
      ...ADDONS,
      { app: { id: 'other' }, plan: { name: 'x' }, billed_price: { cents: 9900, unit: 'month' } },
    ],
    'GET api.heroku.com/dyno-sizes': SIZES,
    'GET api.heroku.com/accounts/me/actions/get-quota': {
      account_quota: 1000 * HOUR,
      quota_used: 40 * HOUR,
      apps: [],
    },
  });

  it('does nothing without an API key', async () => {
    const calls = fake({});
    assert.equal(await main({}, now), 0);
    assert.equal(calls.length, 0);
  });

  it('passes at US$13 and leaves GitHub alone', async () => {
    const calls = fake({
      ...heroku([formation('web', 'eco'), formation('worker', 'eco')]),
      'GET api.github.com': [],
    });
    assert.equal(await main(env, now), 0);
    assert.equal(calls.filter((c) => c.method !== 'GET').length, 0);
  });

  it('puts a Basic app back on Eco, then opens an issue that mentions the owner', async () => {
    let switched = false;
    const calls = fake({
      ...heroku(() =>
        switched
          ? [formation('web', 'eco'), formation('worker', 'eco')]
          : [formation('web', 'basic'), formation('worker', 'basic')],
      ),
      'PATCH api.heroku.com/apps/app-game/formation': () => {
        switched = true;
        return [];
      },
      'GET api.github.com/repos/owner/repo/issues': [],
      'POST api.github.com/repos/owner/repo/issues': { number: 7 },
    });
    assert.equal(await main(env, now), 1);
    const patch = calls.find((c) => c.method === 'PATCH');
    assert.deepEqual(
      patch.body.updates.map((u) => u.dyno_size.id),
      ['size-eco', 'size-eco'],
    );
    const issue = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues'));
    assert.equal(issue.body.title, ISSUE_TITLE);
    assert.match(issue.body.body, /@owner/);
    assert.match(issue.body.body, /Switched sheyyousabi-staging back to Eco/);
  });

  it('stops paid dynos when Eco is not possible', async () => {
    const calls = fake({
      ...heroku([formation('web', 'std'), formation('worker', 'std')]),
      'PATCH api.heroku.com/apps/app-game/formation': (() => {
        let first = true;
        return () => {
          if (first) {
            first = false;
            return undefined; // 404: no Eco plan
          }
          return [];
        };
      })(),
      'GET api.github.com/repos/owner/repo/issues': [],
      'POST api.github.com/repos/owner/repo/issues': { number: 8 },
    });
    await main(env, now);
    const patches = calls.filter((c) => c.method === 'PATCH');
    assert.deepEqual(patches[1].body.updates, [
      { type: 'web', quantity: 0 },
      { type: 'worker', quantity: 0 },
    ]);
  });

  it('closes the open issue once all is well', async () => {
    const calls = fake({
      ...heroku([formation('web', 'eco'), formation('worker', 'eco')]),
      'GET api.github.com/repos/owner/repo/issues': [
        { number: 3, title: ISSUE_TITLE, body: '<!-- cost-guard:kinds=eco-hours -->' },
      ],
      'POST api.github.com/repos/owner/repo/issues/3/comments': {},
      'PATCH api.github.com/repos/owner/repo/issues/3': {},
    });
    assert.equal(await main(env, now), 0);
    assert.ok(
      calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/issues/3') && c.body.state === 'closed'),
    );
  });

  it("doesn't repeat itself on the open issue within 12 hours", async () => {
    const calls = fake({
      ...heroku([formation('web', 'eco'), formation('worker', 'eco')]),
      'GET api.heroku.com/accounts/me/actions/get-quota': {
        account_quota: 1000 * HOUR,
        quota_used: 950 * HOUR,
        apps: [],
      },
      'GET api.github.com/repos/owner/repo/issues/4/comments': [
        {
          body: '<!-- cost-guard:kinds=eco-hours -->',
          created_at: new Date(now.getTime() - 3 * 3600 * 1000).toISOString(),
        },
      ],
      'GET api.github.com/repos/owner/repo/issues': [
        {
          number: 4,
          title: ISSUE_TITLE,
          body: '<!-- cost-guard:kinds=eco-hours -->',
          created_at: '2026-11-01T00:00:00Z',
        },
      ],
    });
    assert.equal(await main(env, now), 1);
    assert.equal(calls.filter((c) => c.method === 'POST').length, 0);
  });
});

describe('the strict US$13 rule', () => {
  const now = new Date('2026-11-05T12:00:00Z');
  const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000).toISOString();
  const other = { id: 'app-other', name: 'my-second-app' };
  const addon = (app, plan, cents, createdAt, service = plan.split(':')[0]) => ({
    id: `${app.name}-${plan}`,
    app,
    plan: { name: plan },
    addon_service: { name: service },
    billed_price: { cents, unit: 'month' },
    created_at: createdAt,
  });
  const planned = [
    addon(game, 'heroku-postgresql:essential-0', 500, hoursAgo(1)),
    addon(game, 'heroku-redis:mini', 300, hoursAgo(1)),
  ];
  const costOf = (addons) => monthlyCost({ formations: [], sizes: SIZES, addons, ecoPlan: true });

  it('counts a paid add-on from another company as over, whatever the total', () => {
    const cost = costOf([addon(game, 'papertrail:choklad', 700, hoursAgo(1), 'papertrail')]);
    assert.equal(cost.totalCents, 1200);
    assert.equal(isOver(cost, 1300), true);
    assert.deepEqual(
      assess({ cost, budgetCents: 1300, ecoWarningHours: 100, eco: null }).map((a) => a.kind),
      ['not-covered'],
    );
  });

  it("removes a second app's new database, never the game's planned ones", () => {
    const cost = costOf([...planned, addon(other, 'heroku-postgresql:essential-0', 500, hoursAgo(0.5))]);
    assert.equal(cost.totalCents, 1800);
    const picked = addonsToRemove(cost, { budgetCents: 1300, gameApp: 'sheyyousabi-staging', now });
    assert.deepEqual(
      picked.map((a) => `${a.appName} ${a.plan}`),
      ['my-second-app heroku-postgresql:essential-0'],
    );
  });

  it('leaves add-ons older than a day, whose data it would delete', () => {
    const cost = costOf([...planned, addon(other, 'heroku-postgresql:essential-0', 500, hoursAgo(30))]);
    assert.deepEqual(addonsToRemove(cost, { budgetCents: 1300, gameApp: 'sheyyousabi-staging', now }), []);
  });

  it('removes a new add-on the credit skips even when the total fits', () => {
    const cost = costOf([addon(game, 'papertrail:choklad', 700, hoursAgo(2), 'papertrail')]);
    assert.deepEqual(
      addonsToRemove(cost, { budgetCents: 1300, gameApp: 'sheyyousabi-staging', now }).map((a) => a.plan),
      ['papertrail:choklad'],
    );
  });
});

describe('main, strict rule', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("removes a second app's new database and says so on GitHub", async () => {
    const now = new Date('2026-11-05T12:00:00Z');
    const other = { id: 'app-other', name: 'my-second-app' };
    const keep = [
      {
        id: 'pg',
        app: game,
        plan: { name: 'heroku-postgresql:essential-0' },
        addon_service: { name: 'heroku-postgresql' },
        billed_price: { cents: 500, unit: 'month' },
        created_at: '2026-11-05T11:00:00Z',
      },
      {
        id: 'kv',
        app: game,
        plan: { name: 'heroku-redis:mini' },
        addon_service: { name: 'heroku-redis' },
        billed_price: { cents: 300, unit: 'month' },
        created_at: '2026-11-05T11:00:00Z',
      },
    ];
    const extra = {
      id: 'pg2',
      app: other,
      plan: { name: 'heroku-postgresql:essential-0' },
      addon_service: { name: 'heroku-postgresql' },
      billed_price: { cents: 500, unit: 'month' },
      created_at: '2026-11-05T11:40:00Z',
    };
    let removed = false;
    const calls = [];
    const routes = {
      'GET api.heroku.com/account/delinquency': { scheduled_suspension_time: null },
      'GET api.heroku.com/account': { id: 'me' },
      'GET api.heroku.com/accounts/me/actions/get-quota': {
        account_quota: 1000 * HOUR,
        quota_used: 10 * HOUR,
      },
      'GET api.heroku.com/apps/app-game/formation': [],
      'GET api.heroku.com/apps/app-other/formation': [],
      'GET api.heroku.com/apps': [
        { ...game, owner: { id: 'me' } },
        { ...other, owner: { id: 'me' } },
      ],
      'GET api.heroku.com/addons': () => (removed ? keep : [...keep, extra]),
      'GET api.heroku.com/dyno-sizes': SIZES,
      'DELETE api.heroku.com/apps/app-other/addons/pg2': () => {
        removed = true;
        return {};
      },
      'GET api.github.com/repos/owner/repo/issues': [],
      'POST api.github.com/repos/owner/repo/issues': { number: 9 },
    };
    globalThis.fetch = async (url, init = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url: String(url), body: init.body ? JSON.parse(init.body) : undefined });
      const key = Object.keys(routes)
        .filter((k) => k.split(' ')[0] === method && String(url).includes(k.split(' ')[1]))
        .sort((a, b) => b.length - a.length)[0];
      const reply = key ? routes[key] : undefined;
      const value = typeof reply === 'function' ? reply() : reply;
      if (value === undefined) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(value), { status: 200 });
    };
    const code = await main(
      {
        HEROKU_API_KEY: 'k',
        GITHUB_TOKEN: 't',
        GITHUB_REPOSITORY: 'owner/repo',
        GITHUB_REPOSITORY_OWNER: 'owner',
        GITHUB_RUN_ID: '1',
      },
      now,
    );
    assert.equal(code, 1);
    const deletes = calls.filter((c) => c.method === 'DELETE');
    assert.deepEqual(
      deletes.map((c) => c.url.split('api.heroku.com')[1]),
      ['/apps/app-other/addons/pg2'],
    );
    const issue = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues'));
    assert.match(issue.body.body, /Removed heroku-postgresql:essential-0 from my-second-app/);
    assert.match(issue.body.body, /brought it back under/);
  });
});

describe('used so far this month', () => {
  it('counts the Eco plan in full and each add-on for its hours this month', () => {
    const cost = {
      totalCents: 1300,
      paidAddons: [
        // On the account since before the month: 163 hours of November so far.
        { cents: 500, createdAt: '2026-10-20T00:00:00Z' },
        // Added on the 3rd: 115 hours.
        { cents: 300, createdAt: '2026-11-03T00:00:00Z' },
      ],
    };
    // 500 + 500 × 163/720 + 300 × 115/720 = 500 + 113.2 + 47.9
    assert.equal(usedThisMonth({ cost, ecoPlan: true, now: new Date('2026-11-07T19:00:00Z') }), 661);
    // At the month's end: the older add-on in full, the one added on the 3rd for 28 days (672 hours).
    assert.equal(usedThisMonth({ cost, ecoPlan: true, now: new Date('2026-11-30T23:59:59Z') }), 1280);
    // Never more than an add-on's monthly price, however late.
    const addonsOnly = { ...cost, totalCents: 800 };
    assert.equal(
      usedThisMonth({ cost: addonsOnly, ecoPlan: false, now: new Date('2026-12-31T23:00:00Z') }),
      800,
    );
  });
});
