import { expect, test } from "@playwright/test";
import pg from "pg";
import { databaseUrlFor } from "../setup/env";
import { violations } from "./axe";
import { E2E_DATABASE } from "./environment";
import { USERS, login, open } from "./helpers";

/**
 * Nachricht melden und Nutzungsregeln (ADR-0027) im Browser. Die Demo-Konten haben die Regeln bestätigt; für den Weg
 * „erstes Schreiben“ setzt der Test die Bestätigung von Hans zurück. Maria meldet die Willkommensnachricht von Anna; der
 * Vorstand sieht die Meldung ohne Namen der meldenden Person und schließt sie, ohne die Nachricht auszublenden.
 */
async function sql(text: string, values: unknown[]): Promise<void> {
  const db = new pg.Client({ connectionString: databaseUrlFor(E2E_DATABASE) });
  await db.connect();
  try {
    await db.query(text, values);
  } finally {
    await db.end();
  }
}

const resetChatRules = (email: string) =>
  sql(
    `UPDATE "ClubMembership" SET "chatRulesAcceptedAt" = NULL, "chatRulesVersion" = NULL
     WHERE "userId" = (SELECT id FROM "User" WHERE email = $1)`,
    [email],
  );

/** Das Öffnen des Chats markiert gelesen – nachrichten.spec erwartet bei Maria die Willkommensnachricht noch ungelesen. */
const markUnread = (email: string, subject: string) =>
  sql(
    `UPDATE "MessageRecipient" SET "readAt" = NULL
     WHERE "userId" = (SELECT id FROM "User" WHERE email = $1)
       AND "messageId" IN (SELECT id FROM "Message" WHERE subject = $2)`,
    [email, subject],
  );

test.describe("Nachricht melden und Nutzungsregeln", () => {
  test("vor dem ersten Schreiben die Regeln bestätigen", async ({ page }) => {
    await resetChatRules(USERS.helfer);
    await login(page, USERS.helfer);
    await open(page, "/nachrichten?chat=alle");
    const rules = page.getByRole("region", { name: /Bevor du schreibst/ });
    await expect(rules).toContainText("Keine Beleidigungen");
    await expect(page.getByRole("textbox", { name: "Nachricht an Alle Mitglieder" })).toHaveCount(
      0,
    );
    expect(await violations(page), "Chat mit Nutzungsregeln").toEqual([]);
    await rules.getByRole("button", { name: /Verstanden/ }).click();
    await expect(page.getByRole("textbox", { name: "Nachricht an Alle Mitglieder" })).toBeVisible();
  });

  test("Mitglied meldet, Vorstand schließt die Meldung", async ({ page, browser }) => {
    await login(page, USERS.mitglied);
    await open(page, "/nachrichten?chat=alle");
    const bubble = page.getByRole("article", { name: /Nachricht von Anna Admin: Willkommen/ });
    await bubble.getByRole("button", { name: /Aktionen für/ }).click();
    await page.getByRole("menuitem", { name: "Melden" }).click();
    const dialog = page.getByRole("dialog", { name: "Nachricht melden" });
    await expect(dialog).toContainText("erfährt nicht, wer gemeldet hat");
    await dialog.getByRole("button", { name: "Melden" }).click();
    await expect(dialog.getByText("Bitte wähle einen Grund.")).toBeVisible();
    await dialog.getByLabel("Grund").selectOption("INAPPROPRIATE");
    await dialog.getByLabel(/Was ist passiert/).fill("E2E-Meldung");
    expect(await violations(page, { only: "[role=dialog]" }), "Melden").toEqual([]);
    await dialog.getByRole("button", { name: "Melden" }).click();
    await expect(page.getByText("Danke. Der Verein sieht sich die Nachricht an.")).toBeVisible();

    const boardContext = await browser.newContext();
    const board = await boardContext.newPage();
    await login(board, USERS.vorstand);
    await open(board, "/nachrichten");
    await board.getByRole("link", { name: /Gemeldete Nachrichten/ }).click();
    await expect(board).toHaveURL(/\/nachrichten\/meldungen$/);
    await expect(board.getByText("Unangemessen").first()).toBeVisible();
    await expect(board.locator("main")).not.toContainText("Maria");
    expect(await violations(board), "Gemeldete Nachrichten").toEqual([]);
    await expect(board.getByText("E2E-Meldung")).toBeVisible();
    await board.getByRole("button", { name: "Nachricht lassen und schließen" }).first().click();
    await board.getByRole("alertdialog").getByRole("button", { name: "Schließen" }).click();
    await expect(board.getByText("Meldung geschlossen.")).toBeVisible();
    await expect(board.getByText("E2E-Meldung")).toHaveCount(0);
    await boardContext.close();
    // Erst den Chat verlassen (er lädt sich sonst neu und markiert wieder gelesen), dann zurücksetzen.
    await page.goto("about:blank");
    await markUnread(USERS.mitglied, "Willkommen bei VereinsFlow!");
  });
});
