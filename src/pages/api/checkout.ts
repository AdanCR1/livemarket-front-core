import type { APIRoute } from 'astro';
import { apiError, isUuid, proxyCommerce, readJson, rejectCrossOrigin } from '../../lib/server/commerce-proxy';
import { serviceUrl } from '../../lib/server/service-url';

export const prerender = false;

/** Consulta disponibilidad de delivery para la tienda */
export const GET: APIRoute = async (ctx) => {
  if (!ctx.locals.session || !ctx.locals.token) return apiError('Sesión requerida', 401);
  const storeId = ctx.url.searchParams.get('store_id');
  if (!isUuid(storeId)) return apiError('ID de tienda inválido', 400);

  try {
    const ms4Base = serviceUrl('MS4', ctx.url);
    const res = await fetch(`${ms4Base}/api/store-access/${storeId}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    const json = await res.json().catch(() => null);
    const canSell = res.ok && json?.success === true && json?.data?.can_accept_orders === true;

    return new Response(
      JSON.stringify({ success: true, data: { delivery_available: canSell } }),
      { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
    );
  } catch {
    return new Response(
      JSON.stringify({ success: true, data: { delivery_available: false } }),
      { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
    );
  }
};

/** Crea pedidos PICKUP o DELIVERY delegando precios y stock a MS4/MS2 */
export const POST: APIRoute = async (ctx) => {
  const csrf = rejectCrossOrigin(ctx.request);
  if (csrf) return csrf;
  if (!ctx.locals.session || !ctx.locals.token) return apiError('Sesión requerida', 401);
  if (!['B2C', 'B2B'].includes(ctx.locals.session?.role ?? '')) {
    return apiError('Debes iniciar sesión como comprador', 403);
  }

  const body = await readJson(ctx.request);
  if (!body || !isUuid(body.store_id) || !Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) {
    return apiError('Pedido inválido', 400);
  }

  const deliveryType = body.delivery_type === 'DELIVERY' ? 'DELIVERY' : 'PICKUP';

  const items = [] as { product_id: string; quantity: number; variant_id?: string }[];
  for (const it of body.items) {
    if (!it || typeof it !== 'object') return apiError('Artículo inválido', 400);
    const item = it as Record<string, unknown>;
    if (!isUuid(item.product_id) || !Number.isInteger(item.quantity) || (item.quantity as number) < 1 || (item.quantity as number) > 100) {
      return apiError('Producto o cantidad inválidos', 400);
    }
    if (item.variant_id !== undefined && item.variant_id !== null && !isUuid(item.variant_id)) {
      return apiError('Variante inválida', 400);
    }
    items.push({
      product_id: item.product_id,
      quantity: item.quantity as number,
      ...(item.variant_id ? { variant_id: item.variant_id as string } : {}),
    });
  }

  const key = ctx.request.headers.get('Idempotency-Key') || '';
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(key)) return apiError('Idempotency-Key inválida', 400);

  if (deliveryType === 'PICKUP') {
    const deadline = body.pickup_deadline;
    if (typeof deadline !== 'string' || !Number.isFinite(Date.parse(deadline))) {
      return apiError('Fecha de recogida inválida', 400);
    }
    const millis = Date.parse(deadline) - Date.now();
    if (millis < 86400000 || millis > 7 * 86400000) {
      return apiError('Fecha límite entre 1 y 7 días', 400);
    }

    return proxyCommerce(ctx, 'MS4', '/api/orders', {
      method: 'POST',
      idempotencyKey: key,
      body: {
        store_id: body.store_id,
        delivery_type: 'PICKUP',
        pickup_deadline: deadline,
        items,
        notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : undefined,
      },
    });
  }

  // Modalidad DELIVERY
  // Modalidad DELIVERY
  const address = typeof body.delivery_address === 'string' ? body.delivery_address.trim() : '';
  if (address.length < 5 || address.length > 500) {
    return apiError('Ingresa una referencia o dirección de entrega válida', 400);
  }
  const lat = Number(body.dropoff_lat);
  const lng = Number(body.dropoff_lng);
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
    return apiError('Debes fijar el destino exacto en el mapa', 400);
  }

  return proxyCommerce(ctx, 'MS4', '/api/orders', {
    method: 'POST',
    idempotencyKey: key,
    body: {
      store_id: body.store_id,
      delivery_type: 'DELIVERY',
      delivery_address: address,
      dropoff_lat: lat,
      dropoff_lng: lng,
      route_geojson: body.route_geojson ?? null,
      items,
      notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : undefined,
    },
  });
};