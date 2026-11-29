"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { trimmedIdString } from "@/lib/id-schema";
import { parseInput, runAction, type ActionResult } from "@/server/action";
import { runActionAndRefresh } from "@/server/action-refresh";
import { requireTenantContext } from "@/server/tenancy/context";
import {
  bankBookSchema,
  bankIgnoreSchema,
  bankReopenSchema,
  bankUndoImportSchema,
} from "./schemas";
import {
  bookBankTransaction,
  bookSureSuggestions,
  getBankBookDialogData,
  ignoreBankTransaction,
  reopenBankTransaction,
  undoBankImport,
  type BankBookDialogData,
} from "./service";

/** Umsätze ändern Kassenbuch, Beiträge und die Karten „Beitrag“ der Mitglieder. */
function refresh() {
  revalidatePath("/finanzen", "layout");
  revalidatePath("/mitglieder", "layout");
}

export async function bookBankTransactionAction(input: unknown) {
  return runActionAndRefresh("bank-book", refresh, async () =>
    bookBankTransaction(await requireTenantContext(), parseInput(bankBookSchema, input)),
  );
}

export async function bookSureSuggestionsAction() {
  return runActionAndRefresh("bank-bulk", refresh, async () =>
    bookSureSuggestions(await requireTenantContext()),
  );
}

export async function ignoreBankTransactionAction(input: unknown) {
  return runActionAndRefresh("bank-ignore", refresh, async () =>
    ignoreBankTransaction(await requireTenantContext(), parseInput(bankIgnoreSchema, input)),
  );
}

export async function reopenBankTransactionAction(input: unknown) {
  return runActionAndRefresh("bank-reopen", refresh, async () =>
    reopenBankTransaction(await requireTenantContext(), parseInput(bankReopenSchema, input)),
  );
}

export async function undoBankImportAction(input: unknown) {
  return runActionAndRefresh("bank-undo", refresh, async () =>
    undoBankImport(await requireTenantContext(), parseInput(bankUndoImportSchema, input)),
  );
}

/** Daten für „Umsatz buchen“ – erst beim Öffnen des Fensters. */
export async function loadBankBookDialogAction(
  input: unknown,
): Promise<ActionResult<BankBookDialogData>> {
  return runAction(async () => {
    const { id } = parseInput(z.object({ id: trimmedIdString }), input);
    return getBankBookDialogData(await requireTenantContext(), id);
  }, "bank-book-load");
}

/** Nach dem Einlesen (eigene Anfrage an /api/finanzen/bank): Seiten neu laden lassen. */
export async function refreshBankAction(): Promise<void> {
  refresh();
}
