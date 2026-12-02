import type { APIRoute } from 'astro';
import { apiError, isUuid, proxyCommerce, readJson, rejectCrossOrigin } from '../../../lib/server/commerce-proxy';

export const prerender = false;

export const POST: APIRoute = async (ctx) => {
  const csrf = rejectCrossOrigin(ctx.request);
  if (csrf) return csrf;
  if (!ctx.locals.session || !ctx.locals.token) return apiError('Sesión requerida', 401);
  if (ctx.locals.session.role !== 'B2B') return apiError('Solo comercios pueden crear entregas', 403);

  const body = await readJson(ctx.request);
  if (!body || !isUuid(body.order_id)) return apiError('ID de pedido inválido', 400);

  return proxyCommerce(ctx, 'MS4', '/api/deliveries', {
    method: 'POST',
    body: {
      order_id: body.order_id,
      ...(typeof body.driver_name === 'string' ? { driver_name: body.driver_name } : {}),
      ...(typeof body.driver_phone === 'string' ? { driver_phone: body.driver_phone } : {}),
      ...(body.force_reassign === true ? { force_reassign: true } : {}),
    },
  });
};