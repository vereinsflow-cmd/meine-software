import { randomBytes } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import pg from "pg";
import { databaseUrlFor } from "../setup/env";
import { violations } from "./axe";
import { E2E_DATABASE } from "./environment";
import { USERS, login, open, outboxMailsTo } from "./helpers";

/**
 * Systemadministration als „Ruhige Liste“ (05.12.2026): ein Satz mit den Zahlen statt Kacheln, „Das steht an“ für Vereine,
 * deren erster Administrator fehlt, und „Alle Vereine“ mit dem Stand in Worten. Neu dabei: Kürzel-Vorschlag beim Anlegen,
 * „Erneut senden“/„Neu einladen“ (nur bei Vereinen, die noch nie jemanden hatten) und „Verein deaktivieren …“ im Menü „⋯“.
 * Mitgliederdaten stehen nirgends auf der Seite.
 */

const DATE = String.raw`\d{2}\.\d{2}\.\d{4}`;

/** Zeile eines Vereins unter „Alle Vereine“. */
const clubRow = (page: Page, name: string): Locator =>
  page
    .getByRole("region", { name: "Alle Vereine" })
    .getByRole("listitem")
    .filter({ hasText: name });

/** Eintrag eines Vereins unter „Das steht an“. */
const taskRow = (page: Page, name: string): Locator =>
  page
    .getByRole("region", { name: "Das steht an" })
    .getByRole("listitem")
    .filter({ hasText: name });

/** Legt über „Verein anlegen“ einen Verein an (Kürzel wie vorgeschlagen) und wartet auf die Einladung. */
async function createClub(page: Page, name: string, adminEmail: string): Promise<void> {
  await page.getByRole("button", { name: "Verein anlegen" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuen Verein anlegen" });
  await dialog.getByLabel("Vereinsname").fill(name);
  await dialog.getByLabel("E-Mail-Adresse des ersten Administrators").fill(adminEmail);
  await dialog.getByRole("button", { name: "Verein anlegen" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText(`Verein angelegt. Die Einladung an ${adminEmail} ist unterwegs.`),
  ).toBeVisible();
  await expect.poll(() => outboxMailsTo(adminEmail).length, { timeout: 15_000 }).toBe(1);
}

/** Lässt die offene Einladung eines Vereins ablaufen (wie nach sieben Tagen ohne Antwort). */
async function expireInvitation(slug: string): Promise<void> {
  const db = new pg.Client({ connectionString: databaseUrlFor(E2E_DATABASE) });
  await db.connect();
  try {
    const { rowCount } = await db.query(
      `UPDATE "Invitation" SET "createdAt" = now() - interval '8 days', "expiresAt" = now() - interval '1 day'
       WHERE "clubId" = (SELECT id FROM "Club" WHERE slug = $1) AND "acceptedAt" IS NULL AND "revokedAt" IS NULL`,
      [slug],
    );
    expect(rowCount).toBe(1);
  } finally {
    await db.end();
  }
}

test("Übersicht: ein Satz mit den Zahlen, jeder Verein mit seinem Stand – keine Mitgliederdaten, hell und dunkel barrierefrei", async ({
  page,
}) => {
  await login(page, USERS.superadmin);
  await open(page, "/system");

  await expect(page.getByRole("heading", { level: 1, name: "Vereine" })).toBeVisible();
  await expect(page.getByText(/\d+ Vereine auf der Plattform/)).toBeVisible();
  await expect(
    page.getByText(
      "Mitgliederdaten siehst du hier nicht – nur Zahlen und den Stand jedes Vereins.",
    ),
  ).toBeVisible();
  const demo = clubRow(page, "TSV Musterstadt 1898 e.V.");
  await expect(demo).toContainText("Aktiv");
  await expect(demo).toContainText(/\d+ Mitglieder · \d+ Benutzer · \d+ Veranstaltungen/);
  await expect(page.getByText(/^Gerade angemeldet: /)).toBeVisible();

  // Datenschutz: keine Namen oder Adressen von Personen der Vereine (nur Zahlen).
  const text = await page.locator("main").innerText();
  for (const secret of ["Anna Admin", "Bernd Vorstand", USERS.vorstand, USERS.mitglied]) {
    expect(text, secret).not.toContain(secret);
  }

  expect(await violations(page)).toEqual([]);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await violations(page)).toEqual([]);
});

test("Verein anlegen: Kürzel wird vorgeschlagen, offene Einladung steht an und geht mit korrigierter Adresse neu raus", async ({
  page,
}) => {
  const id = randomBytes(3).toString("hex");
  const name = `Prüfverein ${id} e.V.`;
  const typo = `tippfehler-${id}@e2e.test`;
  const correct = `richtig-${id}@e2e.test`;
  await login(page, USERS.superadmin);
  await open(page, "/system");

  // Das Kürzel folgt dem Namen – bis man es selbst ändert.
  await page.getByRole("button", { name: "Verein anlegen" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuen Verein anlegen" });
  await expect(dialog).toContainText("Sie gilt 7 Tage.");
  const slug = dialog.getByLabel("Kürzel");
  await dialog.getByLabel("Vereinsname").fill(name);
  await expect(slug).toHaveValue(`pruefverein-${id}`);
  await slug.fill(`eigenes-${id}`);
  await dialog.getByLabel("Vereinsname").fill(`Anderer Name ${id}`);
  await expect(slug).toHaveValue(`eigenes-${id}`);
  // Leeren bringt den Vorschlag zurück.
  await slug.fill("");
  await dialog.getByLabel("Vereinsname").fill(name);
  await expect(slug).toHaveValue(`pruefverein-${id}`);
  expect(await violations(page, { only: "[role=dialog]" })).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await createClub(page, name, typo);

  // Oben unter „Das steht an“ und unten in der Liste: Einladung offen, an wen, bis wann.
  const task = taskRow(page, name);
  await expect(task).toContainText(
    new RegExp(
      `Die Einladung vom ${DATE} an ${typo} ist noch nicht angenommen\\. Sie gilt bis ${DATE}\\.`,
    ),
  );
  await expect(clubRow(page, name)).toContainText(`Einladung offen`);
  await expect(clubRow(page, name)).toContainText(`an ${typo}`);

  // „Erneut senden“ mit korrigierter Adresse.
  await task.getByRole("button", { name: `Erneut senden: ${name}` }).click();
  const resend = page.getByRole("dialog", { name: "Erneut senden" });
  await expect(resend).toContainText("Die bisherige Einladung gilt dann nicht mehr.");
  const email = resend.getByLabel("E-Mail-Adresse des ersten Administrators");
  await expect(email).toHaveValue(typo);
  await email.fill(correct);
  await resend.getByRole("button", { name: "Einladung senden" }).click();
  await expect(resend).toBeHidden();
  await expect(page.getByText(`Einladung an ${correct} verschickt.`)).toBeVisible();
  await expect.poll(() => outboxMailsTo(correct).length, { timeout: 15_000 }).toBe(1);
  await expect(clubRow(page, name)).toContainText(`an ${correct}`);
  await expect(taskRow(page, name)).not.toContainText(typo);
});

test("Abgelaufene Einladung steht mit „Neu einladen“ an; Deaktivieren über „⋯“, Reaktivieren per Knopf", async ({
  page,
}) => {
  const id = randomBytes(3).toString("hex");
  const name = `Ablaufverein ${id}`;
  const adminEmail = `ablauf-${id}@e2e.test`;
  await login(page, USERS.superadmin);
  await open(page, "/system");
  await createClub(page, name, adminEmail);
  await expireInvitation(`ablaufverein-${id}`);
  await open(page, "/system");

  await expect(taskRow(page, name)).toContainText(
    new RegExp(
      `Die Einladung an ${adminEmail} ist am ${DATE} abgelaufen\\. Ohne Administrator kann der Verein nicht starten\\.`,
    ),
  );
  await expect(
    taskRow(page, name).getByRole("button", { name: `Neu einladen: ${name}` }),
  ).toBeVisible();
  const row = clubRow(page, name);
  await expect(row).toContainText("Einladung abgelaufen");
  await expect(row).toContainText("noch kein Administrator");

  // Menü „⋯“: „Neu einladen“ und – abgesetzt – „Verein deaktivieren …“.
  await row.getByRole("button", { name: `Weitere Aktionen für ${name}` }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText(["Neu einladen", "Verein deaktivieren …"]);
  expect(await violations(page, { only: "[role=menu]" })).toEqual([]);
  await menu.getByRole("menuitem", { name: "Verein deaktivieren …" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Verein deaktivieren?" });
  await expect(confirm).toContainText(`Alle Mitglieder von „${name}“ verlieren sofort den Zugang.`);
  await confirm.getByRole("button", { name: "Deaktivieren" }).click();
  await expect(page.getByText("Verein deaktiviert.")).toBeVisible();

  // Deaktiviert: grau, seit wann, „Reaktivieren“ als Knopf – und nichts mehr unter „Das steht an“.
  await expect(row).toContainText(new RegExp(`Deaktiviert seit ${DATE}`));
  await expect(row).toContainText("die Daten bleiben erhalten");
  await expect(taskRow(page, name)).toHaveCount(0);
  await row.getByRole("button", { name: `Reaktivieren: ${name}` }).click();
  const reactivate = page.getByRole("alertdialog", { name: "Verein reaktivieren?" });
  await reactivate.getByRole("button", { name: "Reaktivieren" }).click();
  await expect(page.getByText("Verein reaktiviert.")).toBeVisible();
  await expect(row).toContainText("Einladung abgelaufen");

  // „Neu einladen“ aus dem Menü: neue Einladung an dieselbe Adresse, danach wieder „Einladung offen“.
  await row.getByRole("button", { name: `Weitere Aktionen für ${name}` }).click();
  await page.getByRole("menuitem", { name: "Neu einladen" }).click();
  const reinvite = page.getByRole("dialog", { name: "Neu einladen" });
  await expect(reinvite.getByLabel("E-Mail-Adresse des ersten Administrators")).toHaveValue(
    adminEmail,
  );
  expect(await violations(page, { only: "[role=dialog]" })).toEqual([]);
  await reinvite.getByRole("button", { name: "Einladung senden" }).click();
  await expect(reinvite).toBeHidden();
  await expect.poll(() => outboxMailsTo(adminEmail).length, { timeout: 15_000 }).toBe(2);
  await expect(row).toContainText("Einladung offen");
  await expect(
    taskRow(page, name).getByRole("button", { name: `Erneut senden: ${name}` }),
  ).toBeVisible();
});

test("Vereine mit Mitgliedern: kein „Neu einladen“ – nur Deaktivieren", async ({ page }) => {
  await login(page, USERS.superadmin);
  await open(page, "/system");
  const name = "TSV Musterstadt 1898 e.V.";
  await expect(taskRow(page, name)).toHaveCount(0);
  await clubRow(page, name)
    .getByRole("button", { name: `Weitere Aktionen für ${name}` })
    .click();
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText(["Verein deaktivieren …"]);
  await page.keyboard.press("Escape");
});
