import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { loginPlatformAdmin, open, outboxMailsTo } from "./helpers";

/**
 * Systemadministration am Handy (Pixel 7): Nichts läuft seitlich über, der Knopf unter „Das steht an“ rutscht unter den Satz
 * statt ihn zu quetschen, Kopfzeile nur mit Logo und Knöpfen. Läuft nur im Projekt „mobil“.
 */
test("Systemadministration am Handy: nichts läuft über, Knöpfe gut erreichbar, barrierefrei", async ({
  page,
}) => {
  const id = randomBytes(3).toString("hex");
  const name = `Handyverein mit einem recht langen Namen ${id} e.V.`;
  const adminEmail = `handy-${id}@e2e.test`;
  await loginPlatformAdmin(page);
  await open(page, "/system");

  await expect(page.getByRole("heading", { level: 1, name: "Vereine" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Abmelden" })).toBeVisible();
  await expect(page.locator("header").getByText("Systemadministration")).toBeHidden();

  await page.getByRole("button", { name: "Verein anlegen" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuen Verein anlegen" });
  await dialog.getByLabel("Vereinsname").fill(name);
  await dialog.getByLabel("E-Mail-Adresse des ersten Administrators").fill(adminEmail);
  await dialog.getByRole("button", { name: "Verein anlegen" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => outboxMailsTo(adminEmail).length, { timeout: 15_000 }).toBe(1);

  const task = page
    .getByRole("region", { name: "Das steht an" })
    .getByRole("listitem")
    .filter({ hasText: name });
  const text = await task.locator("p").boundingBox();
  const button = await task.getByRole("button", { name: `Erneut senden: ${name}` }).boundingBox();
  expect(text && button).toBeTruthy();
  expect(button!.y).toBeGreaterThanOrEqual(text!.y + text!.height - 1); // unter dem Satz, nicht daneben

  const overflow = await page.evaluate(
    () => document.scrollingElement!.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await violations(page)).toEqual([]);
});
