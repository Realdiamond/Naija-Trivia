import { z } from 'zod';

/**
 * A category's id: a short name like 'slang' or 'sport'. Which categories exist, and which are
 * switched on, is the categories table's to say (staff add them on the console's Categories
 * page), so a new one needs no new code.
 */
export const CategoryId = z
  .string()
  .regex(
    /^[a-z][a-z0-9_]{1,23}$/,
    'A category id is 2 to 24 lowercase letters, digits or _, starting with a letter.',
  );
export type CategoryId = z.infer<typeof CategoryId>;

export const Category = z.object({
  id: z.string(),
  name_en: z.string(),
  name_pcm: z.string().nullable(),
  emoji: z.string().nullable(),
  color_hex: z.string().nullable(),
});
export type Category = z.infer<typeof Category>;

export const CategoriesResponse = z.object({ categories: z.array(Category) });
export type CategoriesResponse = z.infer<typeof CategoriesResponse>;

export const QuestionType = z.enum(['mcq4', 'true_false', 'image_mcq', 'audio_mcq', 'closest_number']);
export type QuestionType = z.infer<typeof QuestionType>;
