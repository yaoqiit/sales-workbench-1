import type { FastifyInstance } from 'fastify';
import { ok, type ContactDeleteData } from '../../shared/api';
import { requireAuth } from '../auth/guard';
import {
  checkContactPhoneDuplicates,
  deleteContact,
  updateContact,
  type ContactUpdateInput,
} from '../services/contacts';
import type { ServiceContext } from '../services/context';
import { asObjectBody, parseIdParam } from './params';

export interface ContactRouteOptions {
  ctx: ServiceContext;
}

function getContactIdParam(params: unknown): number {
  return parseIdParam('contactId', asObjectBody(params).id, '联系人 ID');
}

export function registerContactRoutes(app: FastifyInstance, options: ContactRouteOptions): void {
  const ctx = options.ctx;

  app.post('/api/contacts/duplicate-check', async (request, reply) => {
    const session = requireAuth(ctx, request);
    const body = asObjectBody(request.body);
    const data = checkContactPhoneDuplicates(ctx, session.account.id, {
      customerId: body.customerId as number,
      phone:
        typeof body.phone === 'string' || body.phone === null
          ? (body.phone as string | null)
          : undefined,
      excludeContactId:
        typeof body.excludeContactId === 'number' ? body.excludeContactId : undefined,
    });
    reply.header('cache-control', 'no-store');
    return ok(data);
  });

  app.patch('/api/contacts/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const contactId = getContactIdParam(request.params);
    const body = asObjectBody(request.body);
    const contact = updateContact(
      ctx,
      session.account.id,
      contactId,
      body as unknown as ContactUpdateInput,
    );
    return ok(contact);
  });

  app.delete('/api/contacts/:id', async (request) => {
    const session = requireAuth(ctx, request);
    const contactId = getContactIdParam(request.params);
    deleteContact(ctx, session.account.id, contactId);
    const data: ContactDeleteData = { deleted: true };
    return ok(data);
  });
}
