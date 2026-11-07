/**
 * The question categories for the console's pickers, from the API (the Categories page adds
 * them), so a new category is offered wherever one is chosen. The six built-in names stand in
 * if the API can't be read.
 */
import { routes, type AdminCategoriesResponse } from '@sheyyousabi/shared-types';
import { adminApi } from './api';
import type { CategoryChoice } from './categoryNames';
import { CATEGORY_NAME } from './content';

export { nameOf, type CategoryChoice } from './categoryNames';

export async function categoryChoices(): Promise<CategoryChoice[]> {
  try {
    const page = await adminApi<AdminCategoriesResponse>(routes.admin.categories());
    return page.categories.map((c) => ({ id: c.id, name: c.name_en, active: c.active }));
  } catch {
    return Object.entries(CATEGORY_NAME).map(([id, name]) => ({ id, name, active: true }));
  }
}
