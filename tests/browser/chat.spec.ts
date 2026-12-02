import { expect, test } from '@playwright/test';

const origin = process.env.MARKETCLOUD_CHAT_TEST_ORIGIN || 'http://localhost:4322';
const order = '10000000-0000-4000-8000-000000000001';
const chat = '10000000-0000-4000-8000-000000000002';
const payload = '<img src=x onerror=alert(1)>';
test.use({ channel: 'msedge' });

for (const width of [390, 1440]) {
  test(`chat simulado a ${width}px conserva texto y reintento`, async ({ context, page }) => {
    await page.setViewportSize({ width, height: 850 });
    const claims = Buffer.from(JSON.stringify({ role: 'B2C', exp: Math.floor(Date.now() / 1000) + 120 })).toString('base64url');
    await context.addCookies([{ name: 'mc_session', value: `e30.${claims}.test`, url: origin, httpOnly: true }]);
    await page.route('**/api/orders?scope=purchases', route => route.fulfill({ json: { success: true, data: [{
      id: order, total: 12, status: 'CONFIRMED', payment_status: 'PAID', delivery_type: 'PICKUP', created_at: '2026-11-04T12:00:00Z',
    }] } }));
    await page.route('**/api/chat/conversations', route => route.fulfill({ json: { success: true, data: { id: chat } } }));
    await page.route('**/api/chat/conversations/*/events', route => route.fulfill({
      contentType: 'text/event-stream', body: 'event: refresh\ndata: {}\n\n',
    }));
    const notice = '10000000-0000-4000-8000-000000000003';
    let read = false;
    await page.route('**/api/chat/notifications?conversation_id=*', route => route.fulfill({
      json: { success: true, data: [{ id: notice, read_at: read ? '2026-11-04T12:00:00Z' : null }] },
    }));
    await page.route(`**/api/chat/notifications/${notice}/read`, route => {
      read = true;
      return route.fulfill({ json: { success: true, data: { id: notice } } });
    });
    await page.route('**/api/chat/disputes?order_id=*', route => route.fulfill({
      json: { success: true, data: [{ id: order, status: 'PENDING_ESCROW_SYNC', escrow_sync_confirmed_at: null }] },
    }));
    let attempt: string | undefined;
    let retries = 0;
    await page.route('**/api/chat/conversations/*/messages', route => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        if (++retries === 1) {
          attempt = body.client_message_id;
          return route.fulfill({ status: 503, json: { success: false, error: 'Fallo simulado' } });
        }
        expect(body.client_message_id).toBe(attempt);
        return route.fulfill({ json: { success: true, data: { id: 'sent' } } });
      }
      return route.fulfill({ json: { success: true, data: {
        viewer_id: order, next_cursor: null, messages: [{ id: 'fixture', sender_id: order, body: payload }],
      } } });
    });
    await page.goto(`${origin}/mis-pedidos`);
    await page.getByRole('button', { name: 'Abrir chat del pedido' }).click();
    await expect(page.getByRole('list', { name: 'Mensajes' })).toContainText(payload);
    await expect(page.getByRole('list', { name: 'Mensajes' }).locator('img')).toHaveCount(0);
    await expect(page.getByText('La retención de fondos aún no está confirmada.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: /Avisos sin leer/ }).click();
    await expect(page.getByRole('button', { name: /Avisos sin leer/ })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Mensaje', exact: true }).fill('Consulta de prueba');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Fallo simulado');
    await page.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Mensaje', exact: true })).toHaveValue('');
    expect(retries).toBe(2);
  });
}
