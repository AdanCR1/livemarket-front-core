import type { APIRoute } from 'astro';
import { apiError, isUuid, proxyCommerce, readJson, rejectCrossOrigin } from '../../../../lib/server/commerce-proxy';

export const prerender = false;

export const POST: APIRoute = async (ctx) => {
  const csrf = rejectCrossOrigin(ctx.request);
  if (csrf) return csrf;
  if (!ctx.locals.session || !ctx.locals.token) return apiError('Sesión requerida', 401);
  const id = ctx.params.id;
  if (!isUuid(id)) return apiError('ID de envío inválido', 400);

  const body = await readJson(ctx.request);
  if (typeof body?.reason !== 'string' || body.reason.trim().length < 10) {
    return apiError('Describe el motivo de la disputa (mínimo 10 caracteres)', 400);
  }

  return proxyCommerce(ctx, 'MS4', `/api/deliveries/${id}/disputes`, {
    method: 'POST',
    body: { reason: body.reason.trim() },
  });
};