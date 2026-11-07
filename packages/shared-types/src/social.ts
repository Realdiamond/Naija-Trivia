/**
 * Friends, blocks, player reports and contact discovery (doc 09 §2.3, TRD FR-SOC-1 and
 * FR-SOC-2, doc 10 §1). Friends and blocks need an account; guests play through links, and can
 * report a player.
 */
import { z } from 'zod';
import { ProfileCard, Username } from './profile';

export const FriendSource = z.enum(['contacts', 'username', 'opponent', 'link', 'qr']);
export type FriendSource = z.infer<typeof FriendSource>;

export const FriendRequest = z.union([
  z.object({ user_id: z.string().min(3).max(40), source: FriendSource.optional() }).strict(),
  z.object({ username: Username, source: FriendSource.optional() }).strict(),
]);
export type FriendRequest = z.infer<typeof FriendRequest>;

export const FriendRequestResult = z.object({
  /** `pending` until they accept; `accepted` straight away if they had already asked you. */
  status: z.enum(['pending', 'accepted']),
  user: ProfileCard,
});
export type FriendRequestResult = z.infer<typeof FriendRequestResult>;

export const FriendEntry = z.object({ user: ProfileCard, since: z.iso.datetime() });

export const FriendsResponse = z.object({
  friends: z.array(FriendEntry),
  /** Requests waiting for you. */
  incoming: z.array(FriendEntry),
  /** Requests you sent. */
  outgoing: z.array(FriendEntry),
  /** Recent opponents who aren't friends yet (FR-SOC-1). */
  suggested: z.array(ProfileCard),
  /** Players you blocked, newest first, so you can unblock them. */
  blocked: z.array(FriendEntry),
});
export type FriendsResponse = z.infer<typeof FriendsResponse>;

export const BlockRequest = z.object({ user_id: z.string().min(3).max(40) });
export type BlockRequest = z.infer<typeof BlockRequest>;

/** Why a player is reported: a rude or offensive name, cheating, bullying, or something else. */
export const PlayerReportReason = z.enum(['username', 'cheating', 'harassment', 'other']);
export type PlayerReportReason = z.infer<typeof PlayerReportReason>;

/** Where the report was made: their profile, a duel's result, or the friends list. */
export const PlayerReportPlace = z.enum(['profile', 'duel', 'friends']);
export type PlayerReportPlace = z.infer<typeof PlayerReportPlace>;

export const PlayerReportRequest = z
  .object({
    reason: PlayerReportReason,
    note: z.string().trim().max(300).optional(),
    place: PlayerReportPlace,
    /** The duel's id, for a report from a duel. */
    ref: z.string().min(1).max(64).optional(),
  })
  .strict();
export type PlayerReportRequest = z.infer<typeof PlayerReportRequest>;

/**
 * k-anonymity contact discovery (FR-SOC-2): the app hashes each contact's E.164 number with
 * SHA-256 and sends only the first 20 bits (5 hex characters). The server returns every
 * discoverable player whose hash starts that way; the app matches the full hashes itself.
 */
export const DiscoveryRequest = z.object({
  prefixes: z
    .array(z.string().regex(/^[0-9a-f]{5}$/))
    .min(1)
    .max(500),
});
export type DiscoveryRequest = z.infer<typeof DiscoveryRequest>;

export const DiscoveryResponse = z.object({
  matches: z.array(
    z.object({
      hash: z.string().regex(/^[0-9a-f]{64}$/),
      user_id: z.string(),
      username: z.string().nullable(),
      avatar_id: z.string().nullable(),
    }),
  ),
});
export type DiscoveryResponse = z.infer<typeof DiscoveryResponse>;
