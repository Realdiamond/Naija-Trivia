/**
 * The admin API for the console's Question bank page (content/bankReview.ts): the waiting
 * questions with their shared decisions, a decision or edit on one, and "Add to the game".
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  AdminBankListQuery,
  AdminBankReviewRequest,
  AdminBankSendRequest,
  type AdminBankItem,
  type AdminBankListResponse,
  type AdminBankSendResponse,
} from '@sheyyousabi/shared-types';
import type { AppDeps } from '../app';
import { BankReviews } from '../content/bankReview';
import { parse } from '../errors';
import { requireAdmin, type AdminDeps } from './context';

const RefParams = z.object({ ref: z.string().regex(/^[A-Za-z0-9-]{3,40}$/) });

export function adminBankRoutes(app: FastifyInstance, deps: AppDeps, ctx: AdminDeps): void {
  const bank = new BankReviews({ pool: deps.pool, now: deps.clock.now });

  app.get('/admin/bank', async (request): Promise<AdminBankListResponse> => {
    const admin = await requireAdmin(request, ctx, 'content.view');
    return bank.list(parse(AdminBankListQuery, request.query), admin);
  });

  app.put('/admin/bank/:ref/review', async (request): Promise<AdminBankItem> => {
    const admin = await requireAdmin(request, ctx, 'content.write');
    const { ref } = parse(RefParams, request.params);
    return bank.review(ref, parse(AdminBankReviewRequest, request.body), admin, request.ip);
  });

  app.delete('/admin/bank/:ref/review', async (request): Promise<AdminBankItem> => {
    const admin = await requireAdmin(request, ctx, 'content.write');
    const { ref } = parse(RefParams, request.params);
    return bank.review(ref, { decision: null, edits: {}, note: '' }, admin, request.ip);
  });

  app.post('/admin/bank/send', async (request): Promise<AdminBankSendResponse> => {
    const admin = await requireAdmin(request, ctx, 'content.publish');
    const { dry_run } = parse(AdminBankSendRequest, request.body ?? {});
    return bank.send(admin, request.ip, dry_run);
  });
}
