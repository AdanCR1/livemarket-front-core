import type { APIRoute } from 'astro';
import { apiError, isUuid, proxyCommerce, readJson, rejectCrossOrigin } from '../../../../lib/server/commerce-proxy';

export const prerender = false;

export const POST: APIRoute = async (ctx) => {
  const csrf = rejectCrossOrigin(ctx.request);
  if (csrf) return csrf;
  if (!ctx.locals.session || !ctx.locals.token) return apiError('Sesión requerida', 401);
  if (!['B2C', 'B2B'].includes(ctx.locals.session.role)) return apiError('Rol no autorizado', 403);

  const orderId = ctx.params.id;
  if (!isUuid(orderId)) return apiError('ID de pedido inválido', 400);

  const body = await readJson(ctx.request);
  if (!body) return apiError('Cuerpo inválido', 400);

  if (body.action === 'confirm') {
    return proxyCommerce(ctx, 'MS4', `/api/orders/${orderId}/pickup-confirm`, {
      method: 'POST',
      body: {},
    });
  }

  if (body.action === 'dispute') {
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 5) return apiError('Describe el problema con al menos 5 caracteres', 400);
    return proxyCommerce(ctx, 'MS4', `/api/orders/${orderId}/pickup-dispute`, {
      method: 'POST',
      body: { reason },
    });
  }

  return apiError('Acción inválida', 400);
};