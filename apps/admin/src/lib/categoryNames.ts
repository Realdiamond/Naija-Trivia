/** Category names for display, safe in the browser (lib/categories.ts loads the list on the server). */
import { CATEGORY_NAME } from './content';

export interface CategoryChoice {
  id: string;
  name: string;
  active: boolean;
}

/** A category's name: the API's, the built-in one, or its id. */
export const nameOf = (categories: CategoryChoice[], id: string) =>
  categories.find((c) => c.id === id)?.name ?? CATEGORY_NAME[id] ?? id;
