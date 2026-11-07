/**
 * Categories (the owner's ask of 7 Nov 2026): every question category, on or off, with its live
 * questions. Nothing in the apps or the game lists categories itself, so one added here shows
 * everywhere once it is switched on: duel picks, party packs, practice (its free pack is made
 * with it), the Daily, the boards, the share pictures and the console's own pickers. A category
 * switches on from its minimum of live questions; at least three stay on.
 */
import { routes, type AdminCategoriesResponse, type AdminProfile } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';
import { AddForm, EditForm, SwitchForm } from './Forms';

export default async function Categories() {
  let me: AdminProfile;
  let page: AdminCategoriesResponse;
  try {
    [me, page] = await Promise.all([
      adminApi<AdminProfile>('/admin/me'),
      adminApi<AdminCategoriesResponse>(routes.admin.categories()),
    ]);
  } catch (e) {
    return (
      <p className="error">{e instanceof AdminApiError ? e.message : 'Could not load the categories.'}</p>
    );
  }
  const canEdit = me.permissions.includes('content.publish');
  return (
    <>
      <div>
        <h1>Categories</h1>
        <p className="muted">
          A category shows in the game only while it is on: duels, party rooms, practice, the Daily and the
          boards all take their lists from here. It can be switched on once it has {page.min_live} live
          questions (approve and add them on the Question bank page).
        </p>
      </div>
      <div className="stack" data-testid="categories">
        {page.categories.map((c) => (
          <section className="card stack" key={c.id} data-testid={`category-${c.id}`}>
            <div className="cat-head">
              <span
                aria-hidden
                style={{
                  background: c.color_hex ?? '#5A6660',
                  display: 'inline-block',
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  marginRight: 8,
                }}
              />
              <b>
                {c.emoji} {c.name_en}
              </b>{' '}
              <span className={c.active ? 'ok' : 'muted'} data-testid={`active-${c.id}`}>
                {c.active ? 'On' : 'Off'}
              </span>
            </div>
            <p className="muted small">
              <span className="mono">{c.id}</span>
              {c.name_pcm && c.name_pcm !== c.name_en ? ` · Pidgin: ${c.name_pcm}` : ''} · {c.live_questions}{' '}
              live questions
              {!c.active && c.live_questions < page.min_live
                ? ` · ${page.min_live - c.live_questions} more to switch on`
                : ''}
            </p>
            {canEdit ? (
              <>
                <SwitchForm category={c} minLive={page.min_live} />
                <EditForm category={c} />
              </>
            ) : null}
          </section>
        ))}
      </div>
      {canEdit ? (
        <section className="card">
          <h2>Add a category</h2>
          <p className="muted small">
            It starts off, with its free practice pack made. Add its questions to the Question bank (the id
            goes in each question&apos;s category column), approve them, then switch it on here.
          </p>
          <AddForm />
        </section>
      ) : null}
    </>
  );
}
