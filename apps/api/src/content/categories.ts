/**
 * Question categories (doc 04 §1), from the categories table only: nothing in the code lists
 * them. Staff add one on the console's Categories page (admin/categories.ts); it starts switched
 * off with its free practice pack made, and once switched on it is in every list the game
 * shows: duel picks, party packs, practice, the Daily, the boards and the share pictures.
 */
import { ErrorCode } from '@sheyyousabi/shared-types';
import type { Pool, PoolClient } from '../db';
import { ApiError } from '../errors';

/** Live questions a category needs before it is switched on: duels draw three a round from it. */
export const CATEGORY_MIN_LIVE = 30;
/** Duels offer three categories for each pick, so at least three stay switched on. */
export const MIN_ACTIVE_CATEGORIES = 3;

type Db = Pool | PoolClient;

/** The id of a category's own free practice pack. */
export const corePackId = (categoryId: string) => `pk_core_${categoryId}`;

/** Every category's id, switched on or not, in the order the game lists them. */
export async function categoryIds(db: Db): Promise<string[]> {
  return (await db.query<{ id: string }>('SELECT id FROM categories ORDER BY sort_order, id')).rows.map(
    (r) => r.id,
  );
}

/** Refuses an id no category has, before it reaches a question, a pack or a staff member. */
export async function requireCategories(db: Db, ids: readonly string[]): Promise<void> {
  const known = new Set(await categoryIds(db));
  const missing = [...new Set(ids)].filter((id) => !known.has(id));
  if (missing.length > 0) {
    throw new ApiError(
      400,
      ErrorCode.validation,
      'The request is not valid',
      `There is no category ${missing.map((m) => `"${m}"`).join(', ')}. Add it on the Categories page first.`,
    );
  }
}
