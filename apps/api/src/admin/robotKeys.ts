/**
 * Robot keys on the console (the owner's ask of 7 Nov 2026): owners (staff.manage) make a key for
 * the question robot, see it once, and revoke it. Each step is in the audit log with its reason.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AdminRobotKeyCreate,
  AdminRobotKeyRevoke,
  ErrorCode,
  type AdminRobotKey,
  type AdminRobotKeyCreated,
  type AdminRobotKeysResponse,
} from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import type { Pool } from '../db';
import { conflict, notFound, parse } from '../errors';
import { newId } from '../ids';
import { lagosDayStart, newRobotKey, ROBOT_DAILY_LIMIT } from '../robot/keys';
import { writeAudit } from './audit';
import { requireAdmin, type AdminDeps } from './context';

const Params = z.object({ id: z.string().regex(/^rk_[0-9A-Z]{26}$/) });

async function listKeys(pool: Pool, now: number, id?: string): Promise<AdminRobotKey[]> {
  const rows = await pool.query<{
    id: string;
    name: string;
    prefix: string;
    created_by: string;
    created_at: Date;
    last_used_at: Date | null;
    revoked_at: Date | null;
    added_today: number;
    added_total: number;
  }>(
    `SELECT k.id, k.name, k.prefix, a.name AS created_by, k.created_at, k.last_used_at, k.revoked_at,
            (SELECT count(*)::int FROM bank_questions b WHERE b.robot_key_id = k.id AND b.first_seen_at >= $1) AS added_today,
            (SELECT count(*)::int FROM bank_questions b WHERE b.robot_key_id = k.id) AS added_total
       FROM robot_keys k JOIN admin_users a ON a.id = k.created_by
      WHERE $2::text IS NULL OR k.id = $2
      ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC`,
    [lagosDayStart(now), id ?? null],
  );
  return rows.rows.map((k) => ({
    ...k,
    created_at: k.created_at.toISOString(),
    last_used_at: k.last_used_at?.toISOString() ?? null,
    revoked_at: k.revoked_at?.toISOString() ?? null,
  }));
}

export function adminRobotKeyRoutes(app: FastifyInstance, deps: AppDeps, ctx: AdminDeps): void {
  const { pool, clock } = deps;

  app.get('/admin/robot-keys', async (request): Promise<AdminRobotKeysResponse> => {
    await requireAdmin(request, ctx, 'staff.manage');
    return { keys: await listKeys(pool, clock.now()), daily_limit: ROBOT_DAILY_LIMIT };
  });

  app.post('/admin/robot-keys', async (request, reply): Promise<AdminRobotKeyCreated> => {
    const admin = await requireAdmin(request, ctx, 'staff.manage');
    const body = parse(AdminRobotKeyCreate, request.body);
    const now = clock.now();
    const id = newId('rk', now);
    const { key, hash, prefix } = newRobotKey();
    await pool.query(
      `INSERT INTO robot_keys (id, name, key_hash, prefix, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, body.name, hash, prefix, admin.id, new Date(now)],
    );
    await writeAudit(pool, {
      actor: admin.id,
      action: 'create_robot_key',
      entity: 'robot_key',
      entityId: id,
      reason: body.reason,
      after: { name: body.name, prefix },
      ip: request.ip,
    });
    void reply.code(201);
    return { ...(await listKeys(pool, now, id))[0]!, key };
  });

  app.post('/admin/robot-keys/:id/revoke', async (request): Promise<AdminRobotKey> => {
    const admin = await requireAdmin(request, ctx, 'staff.manage');
    const { id } = parse(Params, request.params);
    const { reason } = parse(AdminRobotKeyRevoke, request.body);
    const now = clock.now();
    const done = await pool.query(
      'UPDATE robot_keys SET revoked_at = $2, revoked_by = $3 WHERE id = $1 AND revoked_at IS NULL',
      [id, new Date(now), admin.id],
    );
    if (done.rowCount === 0) {
      const exists = await pool.query('SELECT 1 FROM robot_keys WHERE id = $1', [id]);
      if (exists.rowCount === 0) throw notFound('There is no such robot key.');
      throw conflict(ErrorCode.conflict, 'Already revoked', 'This key was revoked already.');
    }
    await writeAudit(pool, {
      actor: admin.id,
      action: 'revoke_robot_key',
      entity: 'robot_key',
      entityId: id,
      reason,
      ip: request.ip,
    });
    return (await listKeys(pool, now, id))[0]!;
  });
}
