import { expect, test } from "@playwright/test";

test.describe("useBlocker", () => {
  test("retiene un enlace interno hasta que se descartan los cambios", async ({ page }) => {
    await page.goto("/bloqueo");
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

  test("deshace un salto atrás que cruza un ancla y lo rehace al descartar", async ({ page }) => {
    await page.goto("/bloqueo");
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
