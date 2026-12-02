import { expect, test } from '@playwright/test';

const origin = process.env.MARKETCLOUD_TEST_ORIGIN || 'http://localhost:4321';
test.use({ channel: 'msedge' });

for (const { width, height } of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  test.describe(`vista ${width}px`, () => {
    test.use({ viewport: { width, height } });

    test('visitante llega al formulario de inicio de sesión', async ({ page }) => {
      await page.goto(`${origin}/mis-envios`);
      await expect(page).toHaveURL(/\/login\?next=%2Fmis-envios$/);
      await expect(page.getByRole('textbox', { name: 'Correo electrónico' })).toBeVisible();
    });

    test('conductor recupera su vista tras un fallo de conexión simulado', async ({ context, page }) => {
      const claims = Buffer.from(JSON.stringify({
        role: 'DRIVER', exp: Math.floor(Date.now() / 1000) + 120,
      })).toString('base64url');
      await context.addCookies([{ name: 'mc_session', value: `e30.${claims}.test`, url: origin, httpOnly: true }]);
      let requests = 0;
      await page.route('**/api/deliveries/assigned', async (route) => {
        if (++requests === 1) return route.abort();
        await route.fulfill({ json: {
          success: true,
          data: [{ id: 'fixture', order_id: 'fixture-order', status: 'DELIVERED', created_at: '2026-11-04T12:00:00Z' }],
        } });
      });
      await page.goto(`${origin}/mis-envios`);
      await expect(page.getByRole('heading', { name: 'Mis envíos' })).toBeVisible();
      await expect(page.getByRole('alert')).toBeVisible();
      const refresh = page.getByRole('button', { name: 'Actualizar' });
      await refresh.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByText('Llegada registrada')).toBeVisible();
      await expect(page.getByText('Recepción confirmada')).toHaveCount(0);
    });
  });
}
