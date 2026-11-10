/**
 * The link at the bottom of every welcome and reminder email (the owner's ask of 10 Nov 2026):
 * the website's /emails/stop page stops the player's reminder emails, and can turn them back
 * on; mail apps' own "Unsubscribe" button posts to /v1/emails/unsubscribe. Both carry the
 * player's id and the code only this server makes, so no sign-in is needed. Sign-in codes are
 * never stopped: the player asks for those.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { ReminderEmailsResponse } from '@sheyyousabi/shared-types';
import { ErrorCode, ReminderEmailsRequest } from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { ApiError, parse } from '../errors';
import { maskAddress, stopCodeOk } from './emails';

const linkError = () =>
  new ApiError(404, ErrorCode.notFound, 'This link does not work', 'Use the link in your latest email.');

export function reminderEmailRoutes(
  app: FastifyInstance,
  deps: Pick<AppDeps, 'pool' | 'config' | 'clock'>,
): void {
  const secret = deps.config.otpSecret;
  const limit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };

  async function setReminders(userId: string, code: string, on: boolean): Promise<ReminderEmailsResponse> {
    if (!stopCodeOk(secret, userId, code)) throw linkError();
    const row = (
      await deps.pool.query<{ email: string | null }>(
        `UPDATE users SET email_reminders = $2, updated_at = $3
          WHERE id = $1 AND deleted_at IS NULL RETURNING email`,
        [userId, on, new Date(deps.clock.now())],
      )
    ).rows[0];
    if (!row) throw linkError();
    return { reminders: on, email: row.email ? maskAddress(row.email) : null };
  }

  app.post('/v1/emails/stop', limit, async (request): Promise<ReminderEmailsResponse> => {
    const body = parse(ReminderEmailsRequest, request.body);
    return setReminders(body.u, body.t, false);
  });

  app.post('/v1/emails/start', limit, async (request): Promise<ReminderEmailsResponse> => {
    const body = parse(ReminderEmailsRequest, request.body);
    return setReminders(body.u, body.t, true);
  });

  // Mail apps' one-click unsubscribe (RFC 8058): a form post to the address in List-Unsubscribe.
  void app.register(async (scoped) => {
    scoped.addContentTypeParser(
      ['application/x-www-form-urlencoded', 'multipart/form-data'],
      { parseAs: 'string' },
      (_request, body, done) => done(null, body),
    );
    scoped.post('/v1/emails/unsubscribe', limit, async (request) => {
      const query = parse(
        z.object({ u: z.string().min(1).max(64), t: z.string().min(1).max(64) }),
        request.query,
      );
      await setReminders(query.u, query.t, false);
      return { ok: true };
    });
  });
}
