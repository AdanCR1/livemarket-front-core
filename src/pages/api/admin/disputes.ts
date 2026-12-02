import type { APIRoute } from 'astro';
import { apiError, isUuid, proxyCommerce, readJson, rejectCrossOrigin } from '../../../lib/server/commerce-proxy';

export const prerender = false;

export const GET: APIRoute = async (ctx) => {
  if (!ctx.locals.session || !ctx.locals.token || ctx.locals.session.role !== 'ADMIN') {
    return apiError('No encontrado', 404);
  }
  return proxyCommerce(ctx, 'MS4', '/api/admin/disputes');
};

export const POST: APIRoute = async (ctx) => {
  const csrf = rejectCrossOrigin(ctx.request);
  if (csrf) return csrf;
  if (!ctx.locals.session || !ctx.locals.token || ctx.locals.session.role !== 'ADMIN') {
    return apiError('No encontrado', 404);
  }

  const body = await readJson(ctx.request);
  if (!body || !isUuid(body.dispute_id)) return apiError('ID de disputa inválido', 400);
  if (!['REFUND_TO_BUYER', 'RELEASE_TO_SELLER'].includes(String(body.decision))) {
    return apiError('Decisión inválida', 400);
  }
  if (typeof body.notes !== 'string' || body.notes.trim().length < 5) {
    return apiError('Ingresa una justificación de al menos 5 caracteres', 400);
  }
  const source = body.source === 'PICKUP' ? 'PICKUP' : 'DELIVERY';

  return proxyCommerce(ctx, 'MS4', `/api/admin/disputes/${body.dispute_id}/resolve`, {
    method: 'POST',
    body: {
      decision: body.decision,
      notes: body.notes.trim(),
      source,
    },
  });
};