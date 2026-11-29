import { expect, test, type Page } from "@playwright/test";
import { violations } from "./axe";
import { berlinToday } from "./dates";
import { USERS, createFeeRun, ensureLedger, login, open, revertFeeRun } from "./helpers";

/**
 * Kontoauszug im Browser (Etappe 9–10): einen camt.053 mit einer Beitragszahlung, einem Kontoentgelt und einer Fehlbuchung
 * prüfen und einlesen, den sicheren Vorschlag auf einmal buchen, das Entgelt mit dem Kategorie-Vorschlag buchen, die
 * Fehlbuchung ignorieren. Zum Schluss werden die Buchungen storniert und der Beitragslauf zurückgenommen – die Seiten
 * bleiben für die folgenden Tests im Ausgangszustand.
 */

const SOPHIE_IBAN = "DE02120300000000202051";

function camt(
  day: string,
  rows: { cents: number; name: string; purpose: string; text: string; iban?: string }[],
) {
  const entries = rows
    .map(
      (row) => `<Ntry><Amt Ccy="EUR">${(Math.abs(row.cents) / 100).toFixed(2)}</Amt>
      <CdtDbtInd>${row.cents > 0 ? "CRDT" : "DBIT"}</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
      <BookgDt><Dt>${day}</Dt></BookgDt><ValDt><Dt>${day}</Dt></ValDt>
      <NtryDtls><TxDtls><RltdPties>${
        row.cents > 0
          ? `<Dbtr><Nm>${row.name}</Nm></Dbtr>${row.iban ? `<DbtrAcct><Id><IBAN>${row.iban}</IBAN></Id></DbtrAcct>` : ""}`
          : `<Cdtr><Nm>${row.name}</Nm></Cdtr>`
      }</RltdPties><RmtInf><Ustrd>${row.purpose}</Ustrd></RmtInf></TxDtls></NtryDtls>
      <AddtlNtryInf>${row.text}</AddtlNtryInf></Ntry>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt><Acct><Id><IBAN>DE89370400440532013000</IBAN></Id></Acct>${entries}</Stmt></BkToCstmrStmt></Document>`;
}

/** Eine Buchung im Kassenbuch über ihre Nummer stornieren. */
async function reverse(page: Page, label: string) {
  await open(page, `/finanzen/kassenbuch?q=${encodeURIComponent(label)}`);
  await page.getByRole("button", { name: `Weitere Aktionen für Buchung ${label}` }).click();
  await page.getByRole("menuitem", { name: "Stornieren" }).click();
  const dialog = page.getByRole("dialog", { name: `Buchung ${label} stornieren?` });
  await dialog.getByLabel("Grund").fill("E2E-Test Kontoauszug");
  await dialog.getByRole("button", { name: "Stornieren" }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
}

test.describe("Kontoauszug – Kassenwart", () => {
  test("einlesen, sicheren Vorschlag buchen, Vorschlag übernehmen, ignorieren", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await login(page, USERS.vorstand);
    await ensureLedger(page);
    const runUrl = await createFeeRun(page);

    await open(page, "/finanzen/beitraege/offen");
    const familyRow = page.getByRole("row").filter({ hasText: "Familie Krüger" });
    const number = (await familyRow
      .getByText(/^B-\d{4}-\d{4}/)
      .first()
      .textContent())!.slice(0, 11);
    // Betrag aus seiner Spalte (im Zeilentext klebt er an der Fälligkeit).
    const amountText = (await familyRow.getByRole("cell").nth(3).textContent())!;
    const [euros, centsPart] = /(\d+),(\d{2})/.exec(amountText.replace(/\./g, ""))!.slice(1);
    const cents = Number(euros) * 100 + Number(centsPart);

    await open(page, "/finanzen/bank");
    await expect(page.getByRole("heading", { name: "Kontoauszug einlesen" })).toBeVisible();
    expect(await violations(page), "Bank leer").toEqual([]);
    await page.getByLabel("Datei").setInputFiles({
      name: "auszug.xml",
      mimeType: "application/xml",
      buffer: Buffer.from(
        camt(berlinToday(), [
          {
            cents,
            name: "Sophie Krüger",
            purpose: `Mitgliedsbeitrag ${number}`,
            text: "GUTSCHRIFT",
            iban: SOPHIE_IBAN,
          },
          { cents: -490, name: "Sparkasse", purpose: "Kontoführung", text: "ENTGELTABSCHLUSS" },
          { cents: -2_500, name: "Privat", purpose: "Fehlbuchung", text: "UEBERWEISUNG" },
        ]),
      ),
    });
    await page.getByRole("button", { name: "Datei prüfen" }).click();
    await expect(page.getByText(/^3 neu/)).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "3 Umsätze einlesen" }).click();
    await expect(page.getByText("3 Umsätze eingelesen – jetzt prüfen und buchen.")).toBeVisible({
      timeout: 20_000,
    });

    const paymentRow = page.getByRole("row").filter({ hasText: "Sophie Krüger" });
    await expect(paymentRow).toContainText(`Beitrag ${number} von Sophie Krüger`);
    await expect(
      paymentRow.getByRole("button", { name: /wie vorgeschlagen buchen/ }),
    ).toBeVisible();
    expect(await violations(page), "Bank mit Umsätzen").toEqual([]);

    // Sicherer Vorschlag auf einmal.
    await page.getByRole("button", { name: "1 sicheren Vorschlag buchen" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Buchen" }).click();
    await expect(page.getByText("1 Umsatz gebucht.")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("row").filter({ hasText: "Sophie Krüger" })).toHaveCount(0);

    // Entgelt: Vorschlag „Bankgebühren“ im Fenster übernehmen.
    const feeRow = page.getByRole("row").filter({ hasText: "ENTGELTABSCHLUSS" });
    await expect(feeRow).toContainText("Bankgebühren");
    await feeRow.getByRole("button", { name: /buchen$/ }).click();
    const dialog = page.getByRole("dialog", { name: "Umsatz buchen" });
    await expect(dialog.getByRole("radio", { name: /Andere Ausgabe/ })).toBeChecked({
      timeout: 15_000,
    });
    await expect(dialog.getByRole("combobox", { name: /^Kategorie/ })).not.toHaveValue("");
    expect(await violations(page), "Fenster Umsatz buchen").toEqual([]);
    await dialog.getByRole("button", { name: "Buchen" }).click();
    await expect(page.getByText(/^Gebucht \(Nr\. \d{4}-\d{4}\)\.$/)).toBeVisible({
      timeout: 20_000,
    });

    // Fehlbuchung ignorieren.
    const wrongRow = page.getByRole("row").filter({ hasText: "Fehlbuchung" });
    await wrongRow.getByRole("button", { name: /^Weitere Aktionen für Umsatz/ }).click();
    await page.getByRole("menuitem", { name: "Ignorieren …" }).click();
    const ignore = page.getByRole("dialog", { name: /ignorieren\?$/ });
    await ignore.getByLabel("Grund").fill("Fehlbuchung der Bank");
    await ignore.getByRole("button", { name: "Ignorieren" }).click();
    await expect(page.getByRole("heading", { name: "Alles geprüft" })).toBeVisible({
      timeout: 20_000,
    });

    // Der Beitrag ist bezahlt; im Kassenbuch stehen beide Buchungen.
    await open(page, "/finanzen/bank?stand=gebucht");
    const labels = await page.getByRole("link", { name: /^Nr\. \d{4}-\d{4}$/ }).allTextContents();
    expect(labels).toHaveLength(2);
    await open(page, `/finanzen/beitraege/offen?status=bezahlt&q=${encodeURIComponent(number)}`);
    await expect(page.getByRole("row").filter({ hasText: number })).toContainText("bezahlt");

    // Aufräumen: Buchungen stornieren (die Umsätze sind dann wieder zu prüfen), Lauf zurücknehmen.
    for (const label of labels) await reverse(page, label.replace("Nr. ", ""));
    await revertFeeRun(page, runUrl, "E2E-Test Kontoauszug");
  });
});

test.describe("Kontoauszug – ohne Finanzrecht", () => {
  test("Mitglied sieht die Seite nicht", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/finanzen/bank");
    await expect(page.getByText("Kein Zugriff")).toBeVisible();
  });
});
