import { expect, test, type Page } from "@playwright/test";
import { violations } from "./axe";
import { USERS, chooseNewDonor, ensureLedger, login, open, openDonationDialog } from "./helpers";

/**
 * Zuwendungsbestätigungen im Browser (Etappe 16): Eine Firma spendet eine Sache; die Seite „Bestätigungen“ zeigt sie unter
 * „Zu erstellen“; „Bestätigung erstellen“ führt zur Druckansicht des Doppels nach dem amtlichen Muster; beim Drucken bleibt
 * nur das Blatt; Stornieren (mit Grund) gibt die Spende wieder frei. Mitglieder ohne Finanzrecht sehen die Seite nicht.
 * Inhalt der Muster, Sammelbestätigung, Sperren und Nummern prüfen Unit- und Integrationstests
 * (tests/unit/receipt-document.test.ts, tests/integration/donation-receipts.test.ts).
 */

const YEAR = Number(
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric" }).format(
    new Date(),
  ),
);
const COMPANY = `Sporthaus Lange ${String(Date.now() % 100000)} GmbH`;

/** Finanzamt-Angaben wie im Bescheid – nur, wenn sie noch fehlen (frische Datenbank oder Lauf ohne spenden.spec.ts). */
async function ensureTaxSettings(page: Page) {
  await open(page, "/finanzen/einstellungen#finanzamt");
  const section = page.getByRole("region", { name: "Finanzamt", exact: true });
  await expect(section).toBeVisible();
  if ((await section.getByRole("textbox", { name: "Steuernummer" }).inputValue()) !== "") return;
  await section.getByRole("textbox", { name: "Finanzamt (nur der Ort)" }).fill("Musterstadt");
  await section.getByRole("textbox", { name: "Steuernummer" }).fill("12/345/67890");
  await section.getByRole("radio", { name: /^Freistellungsbescheid/ }).check();
  await section.getByLabel("Datum des Bescheids").fill(`${YEAR - 1}-03-14`);
  await section
    .getByRole("textbox", { name: "Letzter Veranlagungszeitraum" })
    .fill(String(YEAR - 3));
  await section.getByRole("textbox", { name: "Begünstigte Zwecke" }).fill("des Sports");
  await section.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByText("Finanzamt-Angaben gespeichert.")).toBeVisible();
}

test.describe.serial("Zuwendungsbestätigungen – Kassenwart", () => {
  test("Sachspende bestätigen, Doppel drucken, stornieren", async ({ page }) => {
    test.setTimeout(180_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    await ensureTaxSettings(page);

    // Sachspende einer Firma (neuer Spender mit Anschrift) – braucht immer eine Bestätigung.
    await open(page, "/finanzen/spenden");
    const dialog = await openDonationDialog(page);
    const inKind = page.getByRole("radio", { name: "Sachspende", exact: true });
    await dialog.locator("label").filter({ has: inKind }).click();
    await expect(inKind).toBeChecked();
    await chooseNewDonor(dialog);
    await dialog.getByRole("textbox", { name: "Name", exact: true }).fill(COMPANY);
    await dialog
      .getByRole("combobox", { name: "Art", exact: true })
      .selectOption({ label: "Firma" });
    await dialog.getByRole("textbox", { name: "Straße und Hausnummer" }).fill("Marktplatz 3");
    await dialog.getByRole("textbox", { name: "Ort", exact: true }).fill("Bielefeld");
    await dialog.getByRole("textbox", { name: "PLZ" }).fill("33602");
    await dialog
      .getByRole("textbox", { name: /^Was genau\?/ })
      .fill("10 Fußbälle Größe 5, neu, Kaufpreis 89,90 €");
    await dialog.getByRole("radio", { name: /^Betriebsvermögen/ }).check();
    await dialog.getByRole("textbox", { name: "Wert in €" }).fill("89,90");
    await dialog.getByRole("button", { name: "Spende speichern" }).click();
    await expect(page.getByText("Sachspende gespeichert.")).toBeVisible({ timeout: 20_000 });

    // Seite „Bestätigungen“: die Zeile der Firma
    await open(page, "/finanzen/spenden/bestaetigungen");
    const row = page.getByRole("row").filter({ hasText: COMPANY });
    await expect(row).toContainText("Sachspende");
    await expect(row).toContainText("89,90 €");
    expect(await violations(page), "Bestätigungen").toEqual([]);
    await row
      .getByRole("button", { name: `Bestätigung über die Sachspende für ${COMPANY} erstellen` })
      .click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Erstellen" }).click();
    await expect(page).toHaveURL(/\/finanzen\/spenden\/bestaetigungen\/[^/?#]+$/, {
      timeout: 30_000,
    });
    const heading = page.getByRole("heading", {
      level: 1,
      name: /^Zuwendungsbestätigung ZB-\d{4}-\d{4}$/,
    });
    await expect(heading).toBeVisible();
    const label = (await heading.textContent())!.replace("Zuwendungsbestätigung", "").trim();
    const sheet = page.getByRole("article", { name: `Zuwendungsbestätigung ${label}` });
    await expect(sheet).toContainText("Bestätigung über Sachzuwendungen");
    await expect(sheet).toContainText(COMPANY);
    await expect(sheet).toContainText("neunundachtzig Euro und neunzig Cent");
    await expect(sheet).toContainText("aus dem Betriebsvermögen");
    await expect(sheet).toContainText("Wir sind wegen Förderung des Sports");
    await expect(sheet).toContainText("(Ort, Datum und Unterschrift des Zuwendungsempfängers)");
    expect(await violations(page), "Bestätigung").toEqual([]);

    // Beim Drucken bleibt nur das Blatt.
    const print = page.getByRole("button", { name: "Drucken", exact: true });
    await expect(print).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(print).toBeHidden();
    await expect(sheet).toBeVisible();
    await page.emulateMedia({ media: "screen" });

    // Stornieren mit Grund – danach ohne Druckknöpfe, mit Vermerk.
    await page.getByRole("button", { name: "Stornieren" }).click();
    const voidDialog = page.getByRole("dialog", { name: `Bestätigung ${label} stornieren?` });
    await voidDialog.getByRole("button", { name: "Stornieren" }).click();
    await expect(voidDialog.getByText("Bitte gib kurz den Grund an.")).toBeVisible();
    await voidDialog.getByLabel("Grund").fill("E2E-Test");
    await voidDialog.getByRole("button", { name: "Stornieren" }).click();
    await expect(page.getByText(`Zuwendungsbestätigung ${label} storniert.`)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/^Storniert am /)).toBeVisible();
    await expect(print).toHaveCount(0);

    // Die Spende wartet wieder; die stornierte Bestätigung steht unter „Erstellt“.
    await open(page, "/finanzen/spenden/bestaetigungen");
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: COMPANY })
        .getByRole("button", { name: `Bestätigung über die Sachspende für ${COMPANY} erstellen` }),
    ).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: label })).toContainText("storniert");
  });
});

test.describe("Zuwendungsbestätigungen – ohne Finanzrecht", () => {
  test("Mitglied sieht die Seite nicht", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/finanzen/spenden/bestaetigungen");
    await expect(page.getByText("Kein Zugriff")).toBeVisible();
  });
});
