import { expect, test, type Page } from "@playwright/test";
import { violations } from "./axe";
import { USERS, ensureLedger, login, open } from "./helpers";

/**
 * Zahlungen auf Beiträge im Browser (Etappe 8): Beitragslauf erstellen, in „Offene Beiträge“ über „⋯“ eine Zahlung erfassen
 * (Vorschau „ganz bezahlt“), der Beitrag ist bezahlt und zeigt seine Zahlung, das Kassenbuch die Einnahme „Zahlung auf
 * B-…“ (ohne „Korrigieren“). Das Storno im Kassenbuch öffnet den Beitrag wieder; zum Schluss wird der Lauf rückgängig
 * gemacht, damit die Seite für spätere Tests im Ausgangszustand bleibt.
 */

async function createFeeRun(page: Page): Promise<string> {
  await open(page, "/finanzen/beitraege/lauf");
  await page.getByRole("link", { name: "Weiter zur Vorschau" }).click();
  const create = page.getByRole("button", { name: /^\d+ Beiträge? erstellen$/ });
  const label = (await create.textContent())!.trim();
  await create.click();
  await page.getByRole("alertdialog").getByRole("button", { name: label }).click();
  await expect(page).toHaveURL(/\/finanzen\/beitraege\/laeufe\//, { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Beitragslauf rückgängig" })).toBeVisible();
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
  return page.url();
}

test.describe("Zahlungen – Kassenwart", () => {
  test("Zahlung erfassen, Beitrag bezahlt, Einnahme im Kassenbuch; Storno öffnet ihn wieder", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    const runUrl = await createFeeRun(page);

    // „Offene Beiträge“ → „⋯“ → „Zahlung erfassen“
    await open(page, "/finanzen/beitraege/offen");
    const row = page.getByRole("row").filter({ hasText: "Familie Krüger" });
    const number = (await row
      .getByText(/^B-\d{4}-\d{4}/)
      .first()
      .textContent())!.slice(0, 11);
    await row.getByRole("button", { name: /^Aktionen für Beitrag/ }).click();
    await page.getByRole("menuitem", { name: "Zahlung erfassen" }).click();
    const dialog = page.getByRole("dialog", { name: "Zahlung erfassen" });
    await expect(dialog.getByLabel("Betrag in €")).not.toHaveValue("", { timeout: 15_000 });
    await expect(dialog.getByRole("region", { name: "Vorschau" })).toContainText(number);
    await expect(dialog.getByRole("region", { name: "Vorschau" })).toContainText("ganz bezahlt");
    await expect(dialog.getByLabel("Konto")).toHaveValue(/.+/);
    expect(await violations(page), "Fenster Zahlung erfassen").toEqual([]);
    await dialog.getByRole("button", { name: "Zahlung buchen" }).click();
    await expect(page.getByText(/^Zahlung gebucht \(Nr\. \d{4}-\d{4}\)\.$/)).toBeVisible({
      timeout: 20_000,
    });
    await expect(dialog).toBeHidden();

    // Bezahlt: der Beitrag mit seiner Zahlung
    await open(page, "/finanzen/beitraege/offen?status=bezahlt");
    await page
      .getByRole("row")
      .filter({ hasText: number })
      .getByRole("link", { name: "Familie Krüger" })
      .click();
    await expect(page.getByRole("heading", { name: "Zahlungen" })).toBeVisible();
    const payments = page.getByRole("list", { name: `Zahlungen zu Beitrag ${number}` });
    await expect(payments).toContainText(/eingegangen am \d{2}\.\d{2}\.\d{4}/);
    await expect(page.getByRole("button", { name: "Zahlung erfassen" })).toHaveCount(0);
    expect(await violations(page), "Beitrag bezahlt").toEqual([]);

    // Kassenbuch: Einnahme mit Hinweis, ohne „Korrigieren“; Storno öffnet den Beitrag wieder
    await payments.getByRole("link", { name: /^Buchung \d{4}-\d{4}$/ }).click();
    await expect(page).toHaveURL(/\/finanzen\/kassenbuch\?q=/);
    const entryRow = page.getByRole("row").filter({ hasText: `Zahlung auf ${number}` });
    await expect(entryRow).toBeVisible();
    await expect(entryRow).toContainText("Sophie Krüger");
    await entryRow.getByRole("button", { name: /^Weitere Aktionen für Buchung/ }).click();
    await expect(page.getByRole("menuitem", { name: "Stornieren" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Korrigieren" })).toHaveCount(0);
    await page.getByRole("menuitem", { name: "Stornieren" }).click();
    const storno = page.getByRole("dialog", { name: /^Buchung \d{4}-\d{4} stornieren\?$/ });
    await expect(storno).toContainText("Die Beiträge sind danach wieder offen.");
    await storno.getByLabel("Grund").fill("E2E-Test");
    await storno.getByRole("button", { name: "Stornieren" }).click();
    await expect(storno).toBeHidden({ timeout: 20_000 });

    await open(page, `/finanzen/beitraege/offen?q=${encodeURIComponent(number)}`);
    await page.getByRole("row").filter({ hasText: number }).getByRole("link").first().click();
    await expect(page.getByText(/Gelöst am .*: Buchung \d{4}-\d{4} storniert/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Zahlung erfassen" })).toBeVisible();

    // Aufräumen: Lauf rückgängig (nichts mehr bezahlt).
    await page.goto(runUrl);
    await page.getByRole("button", { name: "Beitragslauf rückgängig" }).click();
    const revert = page.getByRole("dialog");
    await revert.getByLabel("Grund").fill("E2E-Test Zahlungen");
    await revert.getByRole("button", { name: "Rückgängig machen" }).click();
    await expect(page.getByText(/Rückgängig gemacht am .*: E2E-Test Zahlungen/)).toBeVisible();
  });
});

test.describe("Zahlungen – ohne Finanzrecht", () => {
  test("Mitglied sieht keine Beiträge und kann nichts erfassen", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/finanzen/beitraege/offen");
    await expect(page.getByText("Kein Zugriff")).toBeVisible();
  });
});
