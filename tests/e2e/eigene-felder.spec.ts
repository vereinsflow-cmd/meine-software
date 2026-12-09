import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { USERS, login, open } from "./helpers";

/**
 * Geschlecht, eigene Mitgliederfelder und Bestandsmeldung (ADR-0028) im Browser. Die Demo-Daten tragen die Felder
 * „Trikotgröße“ und „Schlüssel Vereinsheim“ (Ja bei Anna Admin und Bernd Vorstand), das Geschlecht bei allen außer „Elias“
 * und die Sportart „Freizeitsport“ an der Jugendabteilung; „Gerd Altmann“ (Fußball) ist archiviert ohne Austrittsdatum und
 * zählt nicht. Die Abteilungsleiterin leitet Fußball und exportiert nur diese Abteilung. Zählregeln und Rechte prüft
 * tests/integration/member-fields.test.ts.
 */
test.describe("Eigene Felder und Bestandsmeldung", () => {
  test("Feld anlegen, Bestandsmeldung ansehen, fehlende Angaben nachtragen, Liste filtern", async ({
    page,
  }) => {
    await login(page, USERS.admin);

    // Feld anlegen
    await open(page, "/einstellungen");
    const card = page
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole("heading", { level: 2, name: "Mitglieder: eigene Felder" }) });
    await expect(card.getByText("Trikotgröße", { exact: true })).toBeVisible();
    await card.getByRole("button", { name: "Feld anlegen" }).click();
    const dialog = page.getByRole("dialog", { name: "Eigenes Feld anlegen" });
    await dialog.getByLabel("Name des Felds").fill("Lieblingsposition");
    await dialog.getByLabel("Art").selectOption({ label: "Auswahl" });
    await dialog.getByRole("button", { name: "Feld anlegen" }).click();
    await expect(dialog.getByText(/mindestens eine Auswahlmöglichkeit/)).toBeVisible();
    await dialog.getByLabel("Auswahlmöglichkeiten").fill("Tor\nAbwehr\nSturm");
    await dialog.getByRole("button", { name: "Feld anlegen" }).click();
    await expect(page.getByText("Feld angelegt.")).toBeVisible();
    await expect(card.getByText("Lieblingsposition", { exact: true })).toBeVisible();

    // Bestandsmeldung
    await open(page, "/mitglieder/statistik");
    await page.getByRole("link", { name: "Bestandsmeldung" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Bestandsmeldung" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Verein gesamt: \d+ Mitglieder$/ }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Freizeitsport: \d+$/ })).toBeVisible();
    await expect(
      page.getByText("Wer in mehreren Abteilungen ist, zählt hier mehrfach"),
    ).toBeVisible();
    await expect(
      page.getByText(/^\d+ archivierte(s Mitglied| Mitglieder) nicht gezählt$/),
    ).toBeVisible();
    expect(await violations(page), "Bestandsmeldung").toEqual([]);

    const csvHref = await page.getByRole("link", { name: "CSV" }).getAttribute("href");
    expect(csvHref).toMatch(/stichtag=\d{4}-01-01$/);
    const csv = await page.request.get(csvHref!);
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("Altersgruppe");

    // Fehlende Angabe nachtragen: Elias hat kein Geschlecht
    await page
      .getByRole("link", { name: /, Elias$/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/mitglieder\/[^/]+\/bearbeiten$/);
    await page.getByLabel("Geschlecht").selectOption({ label: "männlich" });
    await page.getByLabel("Lieblingsposition").selectOption("Sturm");
    await page.getByRole("button", { name: "Änderungen speichern" }).click();
    const more = page
      .locator('[data-slot="card"]')
      .filter({ has: page.getByRole("heading", { level: 2, name: "Weitere Angaben" }) });
    await expect(more.getByText("Sturm")).toBeVisible();
    await expect(page.getByText("männlich")).toBeVisible();

    // Liste nach eigenem Feld filtern
    await open(page, "/mitglieder");
    await page.waitForLoadState("networkidle");
    await page.locator("label", { hasText: /^Filter/ }).click();
    await page
      .getByLabel("Nach eigenem Feld filtern")
      .selectOption({ label: "Schlüssel Vereinsheim: Ja" });
    await page.getByRole("button", { name: "Filtern" }).click();
    await expect(page).toHaveURL(/feld=/);
    const list = page.getByRole("region", { name: "Mitgliederliste" });
    await expect(list.getByRole("link", { name: /Anna Admin/ })).toBeVisible();
    await expect(list.getByRole("link", { name: /Maria Mitglied/ })).toHaveCount(0);
  });

  test("Abteilungsleiterin sieht die Bestandsmeldung nur für ihre Abteilung", async ({ page }) => {
    await login(page, USERS.abteilung);
    await open(page, "/mitglieder/statistik");
    await page.getByRole("link", { name: "Bestandsmeldung" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Bestandsmeldung" })).toBeVisible();
    await expect(page.getByText("Du siehst nur die Abteilungen, die du leitest.")).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Fußball: \d+$/ })).toBeVisible();
    // Keine Vereinszahl, keine fremden Abteilungen.
    await expect(page.getByRole("heading", { name: /^Verein gesamt/ })).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: /^(Handball|Tischtennis|Freizeitsport):/ }),
    ).toHaveCount(0);
    await expect(
      page.getByText(/^\d+ archivierte(s Mitglied| Mitglieder) nicht gezählt$/),
    ).toBeVisible();
    expect(await violations(page), "Bestandsmeldung Abteilung").toEqual([]);

    // Exportrecht der Standardrolle (eigene Abteilungen): CSV nur mit Fußball, ohne „Verein gesamt“.
    const csvHref = await page.getByRole("link", { name: "CSV" }).getAttribute("href");
    const csv = await page.request.get(csvHref!);
    expect(csv.status()).toBe(200);
    const text = await csv.text();
    expect(text).toContain("Fußball");
    expect(text).not.toMatch(/Verein gesamt|Handball|Tischtennis|Freizeitsport/);

    // Mitgliederliste als CSV: nur Mitglieder der Fußballabteilung.
    await open(page, "/mitglieder");
    const exportHref = await page
      .getByRole("link", { name: "Export", exact: true })
      .getAttribute("href");
    const members = await page.request.get(exportHref!);
    expect(members.status()).toBe(200);
    const [header, ...rows] = (await members.text())
      .replace(/^\uFEFF/, "")
      .split("\r\n")
      .filter(Boolean);
    const column = header!.split(";").indexOf("Abteilungen");
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.split(";")[column]).toContain("Fußball");
  });

  test("Mitglied sieht die Bestandsmeldung nicht", async ({ page }) => {
    await login(page, USERS.mitglied);
    await open(page, "/mitglieder/statistik/bestandsmeldung");
    await expect(page.getByText("Kein Zugriff")).toBeVisible();
  });
});
