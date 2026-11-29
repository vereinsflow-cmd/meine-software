import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { violations } from "./axe";
import { USERS, createFeeRun, ensureLedger, login, open, revertFeeRun } from "./helpers";

/**
 * Lastschrift im Browser (Etappe 11–13): Einstellungen, Mandat beim Zahler, Einzug nach Plan, SEPA-Datei herunterladen,
 * eingereicht, Gutschrift buchen, Rücklastschrift erfassen. Zum Schluss werden die Buchungen storniert und der
 * Beitragslauf zurückgenommen – Mandat und Einstellungen bleiben (sie stören die folgenden Tests nicht).
 */

const SOPHIE_IBAN = "DE02120300000000202051";

/** Die jüngste geltende Buchung mit diesem Text im Kassenbuch stornieren. */
async function reverseNewest(page: Page, text: string) {
  await open(page, `/finanzen/kassenbuch?q=${encodeURIComponent(text)}`);
  const row = page
    .getByRole("row")
    .filter({ hasText: text })
    .filter({ hasNot: page.getByText(/storniert durch/) })
    .first();
  await row.getByRole("button", { name: /^Weitere Aktionen für Buchung/ }).click();
  await page.getByRole("menuitem", { name: "Stornieren" }).click();
  const dialog = page.getByRole("dialog", { name: /stornieren\?$/ });
  await dialog.getByLabel("Grund").fill("E2E-Test Lastschrift");
  await dialog.getByRole("button", { name: "Stornieren" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

test.describe("Lastschrift – Kassenwart", () => {
  test("einrichten, Mandat, Einzug, SEPA-Datei, Gutschrift, Rücklastschrift", async ({ page }) => {
    test.setTimeout(240_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    const runUrl = await createFeeRun(page);

    // Einstellungen
    await open(page, "/finanzen/einstellungen#lastschrift");
    const settings = page.locator("#lastschrift");
    await settings.getByLabel("Gläubiger-ID").fill("DE98ZZZ09999999999");
    await settings.getByLabel("IBAN dieses Kontos").fill("DE89 3704 0044 0532 0130 00");
    await settings.getByRole("button", { name: "Speichern" }).click();
    await expect(page.getByText("Lastschrift-Einstellungen gespeichert.")).toBeVisible({
      timeout: 20_000,
    });

    // Mandat beim Zahler der Familie Krüger
    await open(page, "/finanzen/beitraege/offen");
    await page
      .getByRole("row")
      .filter({ hasText: "Familie Krüger" })
      .getByRole("link", { name: "Familie Krüger" })
      .click();
    await page.getByRole("link", { name: "Sophie Krüger" }).click();
    await page.getByRole("button", { name: "Mandat anlegen" }).click();
    const mandate = page.getByRole("dialog", { name: "Lastschriftmandat anlegen" });
    await mandate.getByLabel("IBAN").fill(SOPHIE_IBAN);
    await mandate.getByRole("button", { name: "Mandat anlegen" }).click();
    await expect(page.getByText(/^Mandat M-\d{4}-\d{4} angelegt\.$/)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/DE02 •••• 2051/)).toBeVisible();

    // Plan und Einzug
    await open(page, "/finanzen/lastschrift");
    await expect(page.getByRole("heading", { name: "Neuer Einzug" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "Sophie Krüger" })).toBeVisible();
    expect(await violations(page), "Lastschrift").toEqual([]);
    await page
      .getByRole("button", { name: /^Einzug über \d+ Lastschrift(en)? erstellen$/ })
      .click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Erstellen" }).click();
    await expect(page).toHaveURL(/\/finanzen\/lastschrift\/[^/]+$/, { timeout: 30_000 });
    await expect(page.getByRole("heading", { name: /^Einzug am / })).toBeVisible();
    expect(await violations(page), "Einzug").toEqual([]);

    // SEPA-Datei
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: /SEPA-Datei/ }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^Lastschrift-L-\d{4}-\d{4}\.xml$/);
    const xml = readFileSync((await download.path())!, "utf8");
    expect(xml).toContain("urn:iso:std:iso:20022:tech:xsd:pain.008.001.08");
    expect(xml).toContain(SOPHIE_IBAN);
    expect(xml).toContain("<SeqTp>FRST</SeqTp>");

    // Eingereicht, Gutschrift
    await page.getByRole("button", { name: "Bei der Bank eingereicht" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Ja, eingereicht" }).click();
    await expect(page.getByText("Als eingereicht vermerkt.")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Gutschrift buchen" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Buchen" }).click();
    await expect(page.getByText(/^Gutschrift gebucht \(Nr\. \d{4}-\d{4}\)\.$/)).toBeVisible({
      timeout: 20_000,
    });
    const row = page.getByRole("row").filter({ hasText: "Sophie Krüger" });
    await expect(row).toContainText("eingegangen");

    // Rücklastschrift
    await row.getByRole("button", { name: /Rücklastschrift zu B-/ }).click();
    const back = page.getByRole("dialog", { name: /^Rücklastschrift zu B-/ });
    await back.getByRole("button", { name: "Buchen" }).click();
    await expect(page.getByText(/^Rücklastschrift gebucht \(Nr\. \d{4}-\d{4}\)\.$/)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByRole("row").filter({ hasText: "Sophie Krüger" })).toContainText(
      "zurückgegeben",
    );

    // Aufräumen: erst die Rücklastschrift, dann die Gutschrift stornieren; Lauf zurücknehmen.
    await reverseNewest(page, "Rücklastschrift");
    await reverseNewest(page, "Lastschrift-Einzug");
    await revertFeeRun(page, runUrl, "E2E-Test Lastschrift");
  });
});
