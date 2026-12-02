import type { APIRoute } from 'astro';
import { apiError, isUuid, proxyCommerce } from '../../../lib/server/commerce-proxy';

export const prerender = false;

export const GET: APIRoute = async (ctx) => {
  if (!ctx.locals.session || !ctx.locals.token) return apiError('Sesión requerida', 401);
  const id = ctx.params.id;
  if (!isUuid(id)) return apiError('ID de envío inválido', 400);

  return proxyCommerce(ctx, 'MS4', `/api/deliveries/${id}`, { method: 'GET' });
};