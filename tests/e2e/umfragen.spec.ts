import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { fromToday } from "./dates";
import { USERS, login, open } from "./helpers";

/**
 * Umfragen und Terminfindung (ADR-0032) im Browser. Die Demo-Daten enthalten die offene Umfrage „Wohin geht der
 * Vereinsausflug?“ (das Mitglied hat noch nicht abgestimmt), eine anonyme Umfrage der Abteilung Fußball und eine beendete
 * Terminfindung. Rechte, Sichtbarkeit, anonyme Auswertung und Datenschutz prüft tests/integration/polls.test.ts.
 */
test.describe("Umfragen", () => {
  test("Hinweis im Dashboard, abstimmen und Ergebnis namentlich sehen", async ({ page }) => {
    await login(page, USERS.mitglied);
    await expect(page.getByText(/offene Umfragen? warte/)).toBeVisible();
    await page.getByRole("link", { name: "Zu den Umfragen" }).click();
    await expect(page).toHaveURL(/\/umfragen$/);
    await expect(page.getByRole("heading", { level: 1, name: "Umfragen" })).toBeVisible();
    expect(await violations(page), "Umfragen").toEqual([]);

    await page.getByRole("link", { name: "Wohin geht der Vereinsausflug?" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "Wohin geht der Vereinsausflug?" }),
    ).toBeVisible();
    await expect(page.getByText(/für Beschlüsse und Wahlen nicht geeignet/)).toBeVisible();
    expect(await violations(page), "Umfrage").toEqual([]);

    await page.getByRole("radio", { name: "Zoo" }).check();
    await page.getByRole("button", { name: "Abstimmen" }).click();
    await expect(page.getByText("Danke für deine Stimme.")).toBeVisible();
    await expect(page.getByText("4 Personen haben abgestimmt.", { exact: false })).toBeVisible();
    await expect(page.getByText(/Gewählt von: .*Maria Mitglied/)).toBeVisible();

    // Antwort ändern
    await page.getByRole("radio", { name: "Freizeitpark" }).check();
    await page.getByRole("button", { name: "Antwort ändern" }).click();
    await expect(page.getByText("Deine Antwort ist geändert.")).toBeVisible();
  });

  test("Terminfindung anlegen, abstimmen, beenden und als Veranstaltung übernehmen", async ({
    page,
  }) => {
    const title = `Grillabend ${Date.now() % 100000}`;
    await login(page, USERS.admin);
    await open(page, "/umfragen/neu");
    await expect(
      page.getByText("Für verbindliche Beschlüsse und Wahlen nicht geeignet."),
    ).toBeVisible();
    expect(await violations(page), "Neue Umfrage").toEqual([]);

    await page.getByLabel("Art der Umfrage").selectOption("SCHEDULING");
    await page.getByLabel("Wofür sucht ihr einen Termin?").fill(title);
    await page.getByLabel("Termin 1: Datum").fill(fromToday(20));
    await page.getByLabel("Termin 1: Uhrzeit").fill("18:30");
    await page.getByLabel("Termin 2: Datum").fill(fromToday(21));
    await page.getByLabel("Termin 2: Uhrzeit").fill("19:00");
    await page.getByRole("button", { name: "Umfrage starten" }).click();

    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await page.getByRole("radio", { name: "Ja" }).first().check();
    await page.getByRole("radio", { name: "Nein" }).nth(1).check();
    await page.getByRole("button", { name: "Abstimmen" }).click();
    await expect(page.getByText("Danke für deine Stimme.")).toBeVisible();
    await expect(page.getByText("Ja: 1 · Vielleicht: 0 · Nein: 0")).toBeVisible();
    await expect(page.getByText("Aktuell vorn")).toBeVisible();
    await expect(page.getByText("Bester Termin")).toHaveCount(0);

    await page.getByRole("button", { name: "Vorzeitig beenden" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Beenden" }).click();
    await expect(page.getByText("Umfrage beendet.")).toBeVisible();
    await expect(page.getByText("Bester Termin")).toBeVisible();
    await expect(page.getByRole("button", { name: "Abstimmen" })).toHaveCount(0);

    await page
      .getByRole("link", { name: /^Veranstaltung am .* anlegen$/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/veranstaltungen\/neu\?/);
    await expect(page.getByLabel("Titel")).toHaveValue(title);
    await expect(page.getByLabel("Beginn – Datum")).toHaveValue(fromToday(20));
    await expect(page.getByLabel("Beginn – Uhrzeit")).toHaveValue("18:30");
  });
});
