import { expect, test, type Page } from "@playwright/test";

// La casilla se habilita al hidratar: antes, ni el router ni React estan listos
const open = async (page: Page) => {
  await page.goto("/bloqueo");
  await expect(page.getByLabel("Cambios sin guardar")).toBeEnabled();
};

test.describe("useBlocker", () => {
  test("retiene un enlace interno hasta que se descartan los cambios", async ({ page }) => {
    await open(page);
    await page.getByLabel("Cambios sin guardar").check();

    await page.getByRole("link", { name: "Ir a Counter" }).click();
    await expect(page.getByRole("dialog")).toContainText("Salir a /counter");
    await expect(page).toHaveURL(/\/bloqueo$/);

    await page.getByRole("button", { name: "Seguir editando" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("Cambios sin guardar")).toBeChecked();

    await page.getByRole("link", { name: "Ir a Counter" }).click();
    await page.getByRole("button", { name: "Descartar" }).click();
    await expect(page.locator("h1")).toContainText("Counter");
  });

  test("retiene el botón Atrás aunque un ancla haya reemplazado la entrada", async ({ page }) => {
    await open(page);
    await page.getByRole("link", { name: "Paso 2" }).click();
    await expect(page).toHaveURL(/\?paso=2$/);
    await page.evaluate(() => window.location.replace("#seccion"));
    await page.getByLabel("Cambios sin guardar").check();

    await page.goBack();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(/\?paso=2#seccion$/);

    await page.getByRole("button", { name: "Descartar" }).click();
    await expect(page).toHaveURL(/\/bloqueo$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("sin Navigation API retiene los enlaces y deja pasar el botón Atrás", async ({ page }) => {
    await page.addInitScript(() => {
      delete (window as { navigation?: unknown }).navigation;
    });
    await open(page);
    await page.getByRole("link", { name: "Paso 2" }).click();
    await expect(page).toHaveURL(/\?paso=2$/);
    await page.getByLabel("Cambios sin guardar").check();

    await page.getByRole("link", { name: "Ir a Counter" }).click();
    await expect(page.getByRole("dialog")).toContainText("Salir a /counter");
    await page.getByRole("button", { name: "Seguir editando" }).click();

    // Sin la posicion real un `history.go()` podria sacar de la aplicacion
    await page.goBack();
    await expect(page).toHaveURL(/\/bloqueo$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("deshace un salto atrás que cruza un ancla y lo rehace al descartar", async ({ page }) => {
    await open(page);
    await page.getByRole("link", { name: "Seccion" }).click();
    await expect(page).toHaveURL(/#seccion$/);
    await page.getByRole("link", { name: "Paso 2" }).click();
    await expect(page).toHaveURL(/\?paso=2$/);
    await page.getByLabel("Cambios sin guardar").check();

    await page.evaluate(() => window.history.go(-2));
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(/\?paso=2$/);

    await page.getByRole("button", { name: "Descartar" }).click();
    await expect(page).toHaveURL(/\/bloqueo$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
