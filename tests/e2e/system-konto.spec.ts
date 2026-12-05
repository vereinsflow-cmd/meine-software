import { expect, test, type Page } from "@playwright/test";
import { violations } from "./axe";
import {
  DEMO_PASSWORD,
  createPlatformAdmin,
  enableTwoFactor,
  login,
  open,
  waitForHydratedForm,
} from "./helpers";

/**
 * „Mein Konto“ der Systemadministration (05.12.2026): Ein Plattform-Administrator ohne Verein kam vorher nicht an sein Profil –
 * kein Passwort ändern, keine Zwei-Faktor-Anmeldung, keine Geräteliste. Jetzt hat er eine eigene Konto-Seite, und die
 * Zwei-Faktor-Anmeldung ist für ihn Pflicht: Bis sie eingeschaltet ist, führt jede Seite der Systemadministration dorthin.
 */

const PFLICHT = "Die Zwei-Faktor-Anmeldung ist für die Systemadministration Pflicht.";
const NEW_PASSWORD = "Ein neues Passwort für die Systemadministration";

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test("Plattform-Admin ohne Verein: erst Zwei-Faktor einrichten, dann Systemadministration – Passwort, Geräte und Name im Konto", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const admin = await createPlatformAdmin();
  await login(page, admin.email);

  // Ohne Zwei-Faktor-Anmeldung geht es nach der Anmeldung direkt zu „Mein Konto“ – mit dem Hinweis auf die Pflicht.
  await expect(page).toHaveURL(/\/system\/konto$/);
  await expect(page.getByRole("heading", { level: 1, name: "Mein Konto" })).toBeVisible();
  await expect(page.getByText(PFLICHT)).toBeVisible();
  const header = page.locator("header");
  await expect(header.getByRole("link", { name: "Mein Konto" })).toBeVisible();
  await expect(header.getByRole("link", { name: "Zum Verein" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Zur Systemadministration" })).toHaveCount(0);
  // Die Abschnitte des Kontos – ohne Vereine und Benachrichtigungen, die gehören in den Vereinsbereich.
  await expect(region(page, "Zwei-Faktor-Anmeldung").getByText("Nicht eingerichtet")).toBeVisible();
  await expect(region(page, "Passwort ändern")).toBeVisible();
  await expect(region(page, "Angemeldete Geräte").getByText("Dieses Gerät")).toBeVisible();
  await expect(region(page, "Persönliche Angaben")).toContainText(admin.email);
  await expect(region(page, "Meine Vereine")).toHaveCount(0);
  await expect(region(page, "Benachrichtigungen")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(await violations(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await violations(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: "light" });

  // Die Systemadministration selbst schickt zurück hierher, solange die Zwei-Faktor-Anmeldung fehlt.
  await open(page, "/system");
  await expect(page).toHaveURL(/\/system\/konto$/);
  await expect(page.getByRole("heading", { level: 1, name: "Mein Konto" })).toBeVisible();

  // Einrichten wie im Profil – danach steht die Systemadministration offen.
  const app = await enableTwoFactor(page);
  await expect(page.getByText(PFLICHT)).toHaveCount(0);
  await page.getByRole("link", { name: "Zur Systemadministration" }).click();
  await expect(page).toHaveURL(/\/system$/);
  await expect(page.getByRole("heading", { level: 1, name: "Vereine" })).toBeVisible();

  // Über die Kopfzeile zurück ins Konto: Name und Passwort ändern.
  await header.getByRole("link", { name: "Mein Konto" }).click();
  await expect(page).toHaveURL(/\/system\/konto$/);
  await expect(region(page, "Zwei-Faktor-Anmeldung").getByText("Eingeschaltet")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const lastName = admin.name.split(" ")[1]!;
  const personal = region(page, "Persönliche Angaben");
  await personal.getByLabel("Vorname").fill("Petra");
  await personal.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Dein Name wurde gespeichert.")).toBeVisible();
  await expect(header.getByText(`Petra ${lastName}`)).toBeVisible();

  const password = region(page, "Passwort ändern");
  await password.getByLabel("Aktuelles Passwort").fill(DEMO_PASSWORD);
  await password.getByLabel(/^Neues Passwort(?! wiederholen)/).fill(NEW_PASSWORD);
  await password.getByLabel("Neues Passwort wiederholen").fill(NEW_PASSWORD);
  await password.getByRole("button", { name: "Passwort ändern" }).click();
  await expect(
    page.getByText("Dein Passwort wurde geändert. Andere Geräte wurden abgemeldet."),
  ).toBeVisible();

  // Abmelden und wieder anmelden: neues Passwort, dann der Code aus der App – und gleich in die Systemadministration.
  await header.getByRole("button", { name: "Abmelden" }).click();
  await expect(page).toHaveURL(/\/anmelden/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await waitForHydratedForm(page);
  await page.getByLabel("E-Mail-Adresse").fill(admin.email);
  await page.getByLabel("Passwort").fill(NEW_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page).toHaveURL(/\/anmelden\/bestaetigen$/);
  await waitForHydratedForm(page);
  await page.getByLabel("Code aus der App").fill(await app.freshCode());
  await page.getByRole("button", { name: "Bestätigen" }).click();
  await expect(page).toHaveURL(/\/system$/);
  await expect(page.getByRole("heading", { level: 1, name: "Vereine" })).toBeVisible();
});

test("am Handy (375 px): Kopfzeile mit Symbolen statt Text, nichts läuft über, barrierefrei", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const admin = await createPlatformAdmin();
  await login(page, admin.email);
  await expect(page).toHaveURL(/\/system\/konto$/);
  await expect(page.getByRole("heading", { level: 1, name: "Mein Konto" })).toBeVisible();

  // Die Knöpfe behalten ihren Namen (für Screenreader), zeigen aber nur ein Symbol.
  const header = page.locator("header");
  const account = header.getByRole("link", { name: "Mein Konto" });
  const logout = header.getByRole("button", { name: "Abmelden" });
  for (const button of [account, logout]) {
    await expect(button).toBeVisible();
    expect((await button.boundingBox())!.width).toBeLessThanOrEqual(44);
  }
  const overflow = await page.evaluate(
    () => document.scrollingElement!.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.waitForLoadState("networkidle");
  expect(await violations(page)).toEqual([]);
});
