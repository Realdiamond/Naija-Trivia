/**
 * Word cards (One phone, the owner's ask of 8 Nov 2026): the cards Yarn Am and Show Am play on a
 * single phone, a word and three words the explainer may not say. Phones download every live
 * card of the categories that are on and keep them for offline play, so a change here reaches
 * them the next time they load the cards. Editors and admins add, change and switch cards off.
 */
import Link from 'next/link';
import { routes, type AdminProfile, type AdminWordCardsResponse } from '@sheyyousabi/shared-types';
import { AdminApiError, adminApi } from '../../../lib/api';
import { categoryChoices, nameOf } from '../../../lib/categories';
import { AddForm, EditForm, SwitchForm } from './Forms';

export default async function WordCards({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  const search = await searchParams;
  const categories = await categoryChoices();
  const cat =
    search.cat && categories.some((c) => c.id === search.cat) ? search.cat : (categories[0]?.id ?? 'food');
  let me: AdminProfile;
  let page: AdminWordCardsResponse;
  try {
    [me, page] = await Promise.all([
      adminApi<AdminProfile>('/admin/me'),
      adminApi<AdminWordCardsResponse>(routes.admin.wordCards(cat)),
    ]);
  } catch (e) {
    return (
      <p className="error">{e instanceof AdminApiError ? e.message : 'Could not load the word cards.'}</p>
    );
  }
  const canEdit = me.permissions.includes('content.publish');
  const total = Object.values(page.live).reduce((a, b) => a + b, 0);
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1>Word cards</h1>
        <p className="small muted" data-testid="word-card-count">
          <b>{total.toLocaleString('en-NG')}</b> live cards in all
        </p>
      </div>
      <p className="small muted">
        For One phone&apos;s Yarn Am (explain it without saying the word or the three words under it) and Show
        Am (act it). Keep them family-safe and Naija: a word most people in the room would know. Only
        categories that are on reach the game.
      </p>
      <nav className="cat-chips" aria-label="Category">
        {categories.map((c) => (
          <Link
            key={c.id}
            href={`/word-cards?cat=${encodeURIComponent(c.id)}`}
            aria-current={c.id === cat ? 'page' : undefined}
            data-testid={`word-tab-${c.id}`}
          >
            {c.name} <small>{page.live[c.id] ?? 0}</small>
          </Link>
        ))}
      </nav>
      {canEdit ? (
        <section className="card">
          <h2>Add a card</h2>
          <AddForm categories={categories} category={cat} />
        </section>
      ) : null}
      <section className="card">
        <h2>
          {nameOf(categories, cat)} · {page.cards.length} cards
        </h2>
        {page.cards.length === 0 ? (
          <p className="muted">No cards in this category yet.</p>
        ) : (
          <table className="result-table" data-testid="word-cards">
            <thead>
              <tr>
                <th>Word</th>
                <th>Don&apos;t say</th>
                <th>Status</th>
                {canEdit ? <th /> : null}
              </tr>
            </thead>
            <tbody>
              {page.cards.map((card) => (
                <tr key={card.id} data-testid={`card-${card.id}`}>
                  <td>
                    <b>{card.word}</b>
                  </td>
                  <td>{card.banned.join(' · ')}</td>
                  <td className={card.status === 'live' ? 'ok' : 'muted'}>
                    {card.status === 'live' ? 'Live' : 'Off'}
                  </td>
                  {canEdit ? (
                    <td>
                      <div className="stack" style={{ gap: 6 }}>
                        <SwitchForm card={card} />
                        <EditForm card={card} />
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
