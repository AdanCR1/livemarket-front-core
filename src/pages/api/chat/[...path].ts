import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { apiError, isUuid, rejectCrossOrigin } from '../../../lib/server/commerce-proxy';

export const prerender = false;
export const ALL: APIRoute = async (ctx) => {
  if (!ctx.locals.token || !ctx.locals.session) return apiError('Sesión requerida', 401);
  const role = ctx.locals.session.role;
  if (!['B2C', 'B2B', 'ADMIN'].includes(role)) return apiError('Rol no habilitado para chat', 403);

  const method = ctx.request.method;
  const segments = (ctx.params.path ?? '').split('/').filter(Boolean);
  const [resource, id, action, extra] = segments;

  const adminAudit =
    method === 'GET' &&
    segments.length === 4 &&
    resource === 'admin' &&
    id === 'orders' &&
    isUuid(action) &&
    extra === 'messages';

  if (role === 'ADMIN') {
    if (!adminAudit) return apiError('Ruta de auditoría no disponible', 404);
  } else if (resource === 'admin') {
    return apiError('Ruta de chat no disponible', 404);
  }

  const open = method === 'POST' && segments.length === 1 && resource === 'conversations';
  const list = method === 'GET' && segments.length === 1 && resource === 'conversations';
  const message =
    segments.length === 3 &&
    resource === 'conversations' &&
    isUuid(id) &&
    action === 'messages' &&
    (method === 'GET' || method === 'POST');
  const events =
    segments.length === 3 &&
    resource === 'conversations' &&
    isUuid(id) &&
    action === 'events' &&
    method === 'GET';
  const notices = method === 'GET' && segments.length === 1 && resource === 'notifications';
  const read =
    method === 'PATCH' &&
    segments.length === 3 &&
    resource === 'notifications' &&
    isUuid(id) &&
    action === 'read';
  const disputes = method === 'GET' && segments.length === 1 && resource === 'disputes';

  if (!adminAudit && !open && !list && !message && !events && !notices && !read && !disputes) {
    return apiError('Ruta de chat no disponible', 404);
  }

  if (method === 'POST' || method === 'PATCH') {
    const blocked = rejectCrossOrigin(ctx.request);
    if (blocked) return blocked;
    if (method === 'POST' && !ctx.request.headers.get('content-type')?.startsWith('application/json')) {
      return apiError('Se requiere JSON', 415);
    }
  }

  const base = env.MS5_URL ?? import.meta.env.MS5_URL;
  if ((env.MS5_CHAT_ENABLED ?? import.meta.env.MS5_CHAT_ENABLED) !== 'true' || typeof base !== 'string' || !base) {
    return apiError('Chat no habilitado en este entorno', 503);
  }

  try {
    const parsed = new URL(base);
    if (
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash ||
      parsed.pathname !== '/' ||
      (parsed.protocol !== 'https:' &&
        !(parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname)))
    ) {
      throw new Error();
    }
    if (!['localhost', '127.0.0.1'].includes(ctx.url.hostname) && ['localhost', '127.0.0.1'].includes(parsed.hostname)) {
      throw new Error();
    }
  } catch {
    return apiError('Configuración de chat inválida', 503);
  }

  try {
    const target = new URL('/api/' + segments.join('/'), base);
    const cursor = ctx.url.searchParams.get('cursor');
    if ((list || (message && method === 'GET')) && cursor) target.searchParams.set('cursor', cursor);
    if (notices) target.searchParams.set('conversation_id', ctx.url.searchParams.get('conversation_id') ?? '');
    if (disputes) target.searchParams.set('order_id', ctx.url.searchParams.get('order_id') ?? '');

    const response = await fetch(target, {
      method,
      headers: { Authorization: `Bearer ${ctx.locals.token}`, 'Content-Type': 'application/json' },
      body: method === 'POST' ? ctx.request.body : undefined,
      redirect: 'manual',
      signal: AbortSignal.any([ctx.request.signal, AbortSignal.timeout(events ? 40000 : 12000)]),
    });

    if (response.status >= 300 && response.status < 400) {
      return apiError('Redirección inesperada desde MS5', 502);
    }

    return new Response(response.body, {
      status: response.status,
      headers: {
        'Content-Type': response.headers.get('Content-Type') ?? 'application/json',
        'Cache-Control': 'no-store',
        ...(events ? { 'X-Accel-Buffering': 'no' } : {}),
      },
    });
  } catch {
    return apiError('No se pudo conectar con mensajería', 503);
  }
};