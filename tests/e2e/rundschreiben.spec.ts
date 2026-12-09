import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { violations } from "./axe";
import { E2E_BASE_URL } from "./environment";
import { USERS, login, open } from "./helpers";

/**
 * Rundschreiben auch an Mitglieder ohne Konto (ADR-0031): Abschnitt im Formular, Zustellübersicht, Serienbrief, Versand
 * über die Mail-Warteschlange (Cron-Job „mail“) und Abmelden über den Link ohne Anmeldung. Die Demo-Daten enthalten
 * Mitglieder ohne Konto mit E-Mail und eines, das abbestellt hat (es bekommt einen Brief).
 */
const secret = process.env.CRON_SECRET;

/** Mails mit diesem Betreff aus dem Postausgang (`MAIL_TRANSPORT=file`). */
function outboxBySubject(subject: string): { to: string; text: string }[] {
  const dir = path.resolve(".local", "outbox");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .flatMap((name) => {
      try {
        const mail = JSON.parse(readFileSync(path.join(dir, name), "utf8")) as {
          to: string;
          subject: string;
          text: string;
        };
        return mail.subject === subject ? [mail] : [];
      } catch {
        return []; // wird gerade geschrieben
      }
    });
}

test.describe("Rundschreiben an Mitglieder ohne Konto", () => {
  test("verfassen, Zustellung ansehen, Serienbrief öffnen, per Mail abmelden", async ({
    page,
    browser,
    playwright,
  }) => {
    const subject = `Rundschreiben ${Date.now() % 100000}`;
    await login(page, USERS.admin);
    await open(page, "/nachrichten/neu");
    const offline = page.getByRole("group", { name: "Mitglieder ohne Konto" });
    await expect(offline).toBeVisible();
    await expect(offline.getByRole("status")).toContainText(/\d+ per E-Mail, \d+ per Brief/);
    await expect(offline.getByRole("checkbox", { name: "Per E-Mail senden" })).toBeChecked();
    await expect(
      offline.getByRole("checkbox", { name: "Briefe zum Drucken vorbereiten" }),
    ).toBeChecked();
    expect(await violations(page), "Nachricht verfassen").toEqual([]);

    await page.getByLabel("Betreff").fill(subject);
    await page.getByLabel(/^Nachricht/).fill("Liebe Mitglieder,\n\nbis bald!");
    await page.getByRole("button", { name: "Jetzt senden …" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Nachricht jetzt senden?" });
    await expect(confirm).toContainText(/per E-Mail, \d+ per Brief/);
    await confirm.getByRole("button", { name: "Senden" }).click();

    await expect(page.getByText(/Ohne Konto: \d+ per E-Mail, \d+ per Brief\./)).toBeVisible();
    // Weiter im Chat; die Zustellung steht im Menü der eigenen Blase.
    await expect(page).toHaveURL(/\/nachrichten\?chat=alle#nachricht-/);
    await page.getByRole("button", { name: `Aktionen für „${subject}“` }).click();
    await page.getByRole("menuitem", { name: "Zustellung" }).click();
    await expect(page).toHaveURL(/\/nachrichten\/[^/]+\/zustellung$/);
    await expect(
      page.getByRole("heading", { level: 1, name: `Zustellung: ${subject}` }),
    ).toBeVisible();
    await expect(page.getByText(/in Warteschlange|zugestellt/).first()).toBeVisible();
    expect(await violations(page), "Zustellung").toEqual([]);

    await page.getByRole("link", { name: "Serienbrief öffnen" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Serienbrief" })).toBeVisible();
    await expect(page.getByRole("article", { name: /^Brief an / }).first()).toContainText(subject);
    await expect(
      page.getByRole("main").getByRole("button", { name: "Briefe drucken" }),
    ).toBeVisible();

    // Versand über die Mail-Warteschlange, dann Abmelden über den Link – ohne Anmeldung.
    test.skip(!secret, "CRON_SECRET ist nicht gesetzt");
    const api = await playwright.request.newContext({
      baseURL: E2E_BASE_URL,
      extraHTTPHeaders: { Authorization: `Bearer ${secret}` },
    });
    expect((await api.post("/api/cron/run?jobs=mail")).status()).toBe(200);
    await api.dispose();
    await expect
      .poll(() => outboxBySubject(subject).length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    const mail = outboxBySubject(subject)[0]!;
    expect(mail.text).toContain("bis bald!");
    const link = /https?:\/\/\S+\/rundschreiben\/abmelden\/[A-Za-z0-9_-]+/.exec(mail.text)?.[0];
    expect(link).toBeTruthy();

    const anonymous = await browser.newContext();
    const visitor = await anonymous.newPage();
    await visitor.goto(link!);
    await expect(
      visitor.getByRole("heading", { name: "Keine Rundschreiben mehr per E-Mail" }),
    ).toBeVisible();
    expect(await violations(visitor), "Abmelden").toEqual([]);
    await visitor.getByRole("button", { name: "Keine Rundschreiben mehr per E-Mail" }).click();
    await expect(visitor.getByRole("status")).toContainText("Erledigt");
    await anonymous.close();

    await page.goto(page.url().replace(/\/briefe$/, "/zustellung"));
    await expect(page.getByText(/[1-9]\d* zugestellt/)).toBeVisible();
  });

  test("ungültiger Abmeldelink zeigt einen Hinweis statt Daten", async ({ browser }) => {
    const anonymous = await browser.newContext();
    const page = await anonymous.newPage();
    await page.goto(`${E2E_BASE_URL}/rundschreiben/abmelden/${"x".repeat(43)}`);
    await expect(page.getByText("Link nicht mehr gültig")).toBeVisible();
    await anonymous.close();
  });
});
