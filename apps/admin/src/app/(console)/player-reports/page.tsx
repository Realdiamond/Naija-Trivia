/**
 * Player reports (doc 10 §1): what players reported about other players, a player at a time, the
 * one most people reported first. A moderator reads the reports, looks at the player (their
 * Safety tab has the actions: warn, take the username away, hide from the boards, ban) and
 * closes all their reports as acted on or as nothing in it. The reported player never sees who
 * reported them; a guest reporter shows as "Guest".
 */
import Link from 'next/link';
import { routes, type AdminPlayerReportsResponse } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';
import { watDateTime } from '../../../lib/format';
import { REPORT_PLACE, REPORT_REASON } from '../../../lib/playerReports';
import { Review } from './Review';

const STATUSES = [
  { key: 'open', label: 'Open' },
  { key: 'actioned', label: 'Acted on' },
  { key: 'dismissed', label: 'Nothing in it' },
] as const;

export default async function PlayerReports({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status: asked } = await searchParams;
  const status = STATUSES.find((s) => s.key === asked)?.key ?? 'open';
  let page: AdminPlayerReportsResponse;
  try {
    page = await adminApi<AdminPlayerReportsResponse>(routes.admin.playerReports(status));
  } catch (e) {
    return <p className="error">{e instanceof AdminApiError ? e.message : 'Could not load the reports.'}</p>;
  }
  return (
    <>
      <div>
        <h1>Player reports</h1>
        <p className="muted">
          What players reported about other players, the player most people reported first. Look at the player
          before deciding; take any action on their Safety tab, then close the reports here.
        </p>
      </div>
      <nav className="tabs" aria-label="Reports">
        {STATUSES.map((s) => (
          <Link
            key={s.key}
            href={`/player-reports?status=${s.key}`}
            aria-current={status === s.key ? 'page' : undefined}
          >
            {s.label}
          </Link>
        ))}
      </nav>
      {page.players.length === 0 ? (
        <section className="card">
          <p className="muted" data-testid="player-reports-empty">
            {status === 'open' ? 'Nothing waiting.' : 'Nothing here yet.'}
          </p>
        </section>
      ) : (
        page.players.map((p) => (
          <section className="card stack" key={p.user_id} data-testid={`reported-${p.user_id}`}>
            <h2>
              <Link href={`/players/${p.user_id}?tab=safety`}>{p.username ?? 'Guest'}</Link>{' '}
              <span className="muted small">
                {p.reporters === 1 ? '1 player reported them' : `${p.reporters} players reported them`}
                {p.status !== 'active' ? ` · ${p.status}` : ''}
              </span>
            </h2>
            <table>
              <thead>
                <tr>
                  <th>When (WAT)</th>
                  <th>Why</th>
                  <th>From</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {p.reports.map((r) => (
                  <tr key={r.id}>
                    <td title={r.created_at}>{watDateTime(r.created_at)}</td>
                    <td>
                      <b>{REPORT_REASON[r.reason]}</b>
                      {r.note ? <div className="small">“{r.note}”</div> : null}
                    </td>
                    <td>
                      {REPORT_PLACE[r.place]}
                      {r.ref ? <div className="mono small muted">{r.ref}</div> : null}
                    </td>
                    <td>
                      {r.reporter_id ? (
                        <Link href={`/players/${r.reporter_id}`}>{r.reporter ?? 'Guest'}</Link>
                      ) : (
                        <span className="muted">Deleted account</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {status === 'open' ? (
              <Review userId={p.user_id} />
            ) : (
              <p className="muted small">
                {p.reports[0]?.reviewed_by} · {watDateTime(p.reports[0]?.reviewed_at ?? null)}
                {p.reports[0]?.review_note ? ` · ${p.reports[0].review_note}` : ''}
              </p>
            )}
          </section>
        ))
      )}
    </>
  );
}
