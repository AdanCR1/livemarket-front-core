import type { APIRoute } from 'astro';
import { apiError, isUuid, proxyCommerce, readJson, rejectCrossOrigin } from '../../../../lib/server/commerce-proxy';

export const prerender = false;

export const PATCH: APIRoute = async (ctx) => {
  const csrf = rejectCrossOrigin(ctx.request);
  if (csrf) return csrf;
  if (!ctx.locals.session || !ctx.locals.token) return apiError('Sesión requerida', 401);

  const id = ctx.params.id;
  if (!isUuid(id)) return apiError('ID de pedido inválido', 400);

  const body = await readJson(ctx.request);
  const status = typeof body?.status === 'string' ? body.status : '';
  const role = ctx.locals.session.role;

  if (status === 'CANCELLED') {
    if (!['B2C', 'B2B'].includes(role)) {
      return apiError('Solo el comprador puede cancelar el pedido', 403);
    }
    return proxyCommerce(ctx, 'MS4', `/api/orders/${id}/status`, {
      method: 'PATCH',
      body: { status: 'CANCELLED' },
    });
  }

  if (role !== 'B2B' || !['PREPARING', 'READY'].includes(status)) {
    return apiError('Transición de estado no permitida', 403);
  }

  return proxyCommerce(ctx, 'MS4', `/api/orders/${id}/status`, {
    method: 'PATCH',
    body: { status },
  });
};