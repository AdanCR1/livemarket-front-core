import { expect, test } from "@playwright/test";

const origin = process.env.MARKETCLOUD_TEST_ORIGIN ?? "http://localhost:4321";
test.use({ channel: "msedge" });

test("registro B2B envía tecnología y Sucre por el contrato de MS1", async ({ page }) => {
  await page.route("**/api/auth/register/b2b", async route => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type" } });
      return;
    }
    const body = route.request().postDataJSON();
    expect(body).toMatchObject({ business_model: "tecnologia", city_id: 23, local_address: "Calle de prueba 12" });
    expect(body).not.toHaveProperty("department_id");
    await route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { success: false, error: "Registro interceptado" } });
  });
  await page.goto(origin + "/registro/negocio");
  await page.locator("astro-island:not([ssr]) #store_name").waitFor();
  await expect(page.locator("select")).toHaveCount(0);
  await page.locator("#store_name").fill("Tienda de prueba");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByText("Ubicación comercial: Sucre, Chuquisaca")).toBeVisible();
  await page.locator("#local_address").fill("Calle de prueba 12");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.locator('input[type="email"]').fill("test@example.invalid");
  for (const field of await page.locator('input[type="password"]').all()) await field.fill("Fixture123!");
  await page.getByRole("button", { name: "Registrar tienda" }).click();
  await expect(page.getByText("Registro interceptado")).toBeVisible();
});

test("dos sesiones comparten el indicador público y desaparece al actualizar", async ({ browser }) => {
  let live = true;
  for (const second of [false, true]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.route("**/api/stores?niche=tecnologia", route => route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { success: true, data: [
      { profile_id: "fixture", city_id: 23, business_model: "tecnologia", store_name: "Tienda tecnológica", local_address: "Zona Céntro", is_live: live },
      { profile_id: "other", business_model: "ropa", store_name: "Tienda ajena", is_live: true },
    ] } }));
    await page.goto(origin + "/tecnologia?zona=centro&vivo=1");
    await expect(page.getByRole("img", { name: "En vivo", exact: true })).toBeVisible();
    await expect(page.getByText("Tienda ajena")).toHaveCount(0);
    if (second) {
      live = false;
      await page.reload();
      await expect(page.getByText("No hay tiendas en vivo con estos filtros.")).toBeVisible();
      await expect(page.getByRole("img", { name: "En vivo", exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "Limpiar filtros" }).click();
      await expect(page.getByText("Tienda tecnológica")).toBeVisible();
    }
    await context.close();
  }
});


test("megamenú abre con mouse, foco y toque", async ({ page }) => {
  await page.goto(origin);
  const desktop = page.getByRole("navigation", { name: "Navegación principal" });
  const trigger = desktop.getByRole("button", { name: "Categorías" });
  const shortcut = desktop.getByRole("link", { name: "Celulares y smartphones" });
  await trigger.hover();
  await shortcut.hover();
  await expect(shortcut).toBeVisible();
  await page.locator("h1").first().hover();
  await trigger.focus();
  await page.keyboard.press("Tab");
  await expect(shortcut).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/buscar\?q=celulares$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("Menú", { exact: true }).click();
  const mobile = page.getByRole("navigation", { name: "Navegación móvil" });
  await mobile.getByText("Categorías", { exact: true }).click();
  await mobile.getByRole("link", { name: "Laptops y notebooks" }).click();
  await expect(page).toHaveURL(/\/buscar\?q=laptops$/);
  const response = await page.goto(origin + "/ruta-inexistente");
  expect(response?.status()).toBe(404);
});

