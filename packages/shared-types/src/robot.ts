/**
 * The question robot (the owner's ask of 7 Nov 2026): a daily routine that researches questions
 * and sends them to the Question bank, with a robot key that opens these routes only. What it
 * adds waits "to check"; nothing reaches the game until staff approve it.
 */
import { z } from 'zod';
import { RegionTag } from './adminContent';

/** One researched question, as the robot sends it. */
export const RobotQuestion = z
  .object({
    /** A category's id (GET /robot/bank/categories). */
    category: z.string().regex(/^[a-z][a-z0-9_]{1,23}$/),
    subcategory: z.string().max(40).optional(),
    type: z.enum(['mcq4', 'true_false', 'closest_number']),
    difficulty: z.number().int().min(1).max(5),
    question: z.string().min(1).max(300),
    /** Four for mcq4, two for true_false, none for closest_number. */
    options: z.array(z.string().max(100)).max(4),
    /** The right option's place (0 is the first), or the number for closest_number. */
    answer: z.number().finite(),
    fact: z.string().min(1).max(400),
    family_safe: z.boolean().default(true),
    valid_until: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .default(null),
    region_tag: RegionTag,
    /** The page that confirms it; slang may add a second after " | ". */
    source_url: z.string().min(8).max(500),
    source_title: z.string().max(200).optional(),
    /** Anything a fact-checker should know. */
    note: z.string().max(500).optional(),
  })
  .strict();
export type RobotQuestion = z.infer<typeof RobotQuestion>;

export const RobotAddRequest = z.object({ questions: z.array(RobotQuestion).min(1).max(50) }).strict();
export type RobotAddRequest = z.infer<typeof RobotAddRequest>;

export const RobotAddResponse = z.object({
  added: z.array(z.object({ ref: z.string(), question: z.string() })),
  refused: z.array(z.object({ index: z.number().int(), question: z.string(), reasons: z.array(z.string()) })),
  added_today: z.number().int(),
  daily_limit: z.number().int(),
});
export type RobotAddResponse = z.infer<typeof RobotAddResponse>;

export const RobotCategory = z.object({
  id: z.string(),
  name: z.string(),
  active: z.boolean(),
  live_questions: z.number().int(),
  /** In the Question bank, not decided yet. */
  waiting_in_bank: z.number().int(),
  /** Live questions it still needs before staff can switch it on (0 once there). */
  needed_to_switch_on: z.number().int(),
});
export type RobotCategory = z.infer<typeof RobotCategory>;

export const RobotCategoriesResponse = z.object({
  categories: z.array(RobotCategory),
  added_today: z.number().int(),
  daily_limit: z.number().int(),
  /** The Question Bible's limits the robot's questions must keep to. */
  limits: z.object({ question: z.number().int(), option: z.number().int(), fact: z.number().int() }),
});
export type RobotCategoriesResponse = z.infer<typeof RobotCategoriesResponse>;

/** Every question already in the game or the bank for one category, so the robot doesn't repeat one. */
export const RobotTextsResponse = z.object({ category: z.string(), questions: z.array(z.string()) });
export type RobotTextsResponse = z.infer<typeof RobotTextsResponse>;

// ----- The owner's side, on the console -----

export const AdminRobotKey = z.object({
  id: z.string(),
  name: z.string(),
  /** The key's first characters, to tell keys apart; the key itself is shown once. */
  prefix: z.string(),
  created_by: z.string(),
  created_at: z.string(),
  last_used_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
  added_today: z.number().int(),
  added_total: z.number().int(),
});
export type AdminRobotKey = z.infer<typeof AdminRobotKey>;

export const AdminRobotKeysResponse = z.object({
  keys: z.array(AdminRobotKey),
  daily_limit: z.number().int(),
});
export type AdminRobotKeysResponse = z.infer<typeof AdminRobotKeysResponse>;

export const AdminRobotKeyCreate = z
  .object({ name: z.string().trim().min(2).max(60), reason: z.string().trim().min(3).max(300) })
  .strict();
export type AdminRobotKeyCreate = z.infer<typeof AdminRobotKeyCreate>;

/** The new key, shown this once. */
export const AdminRobotKeyCreated = AdminRobotKey.extend({ key: z.string() });
export type AdminRobotKeyCreated = z.infer<typeof AdminRobotKeyCreated>;

export const AdminRobotKeyRevoke = z.object({ reason: z.string().trim().min(3).max(300) }).strict();
export type AdminRobotKeyRevoke = z.infer<typeof AdminRobotKeyRevoke>;
