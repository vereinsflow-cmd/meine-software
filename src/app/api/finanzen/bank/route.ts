import type { NextRequest } from "next/server";
import { importBankStatement, previewBankImport } from "@/modules/bank/service";
import { apiHandler, jsonOk } from "@/server/api";
import { validationFailed } from "@/server/errors";
import { requireTenantContext } from "@/server/tenancy/context";
import { rejectOversizedDocumentUpload } from "@/server/upload-limit";

/**
 * Kontoauszug einlesen (multipart/form-data: `accountId`, `step` = „vorschau“ oder „einlesen“, eine oder mehrere `file`).
 * Erst die Vorschau (nichts wird gespeichert), dann dieselben Dateien noch einmal zum Einlesen. Gleiche Schutzmaßnahmen
 * wie bei Belegen: Anmeldung vor dem Lesen, Herkunftsprüfung (`apiHandler`), angekündigte Größe vorab; Inhalt, Größe und
 * Rechte prüft der Dienst.
 */
export const POST = apiHandler(async (request: NextRequest) => {
  const ctx = await requireTenantContext();

  const tooLarge = rejectOversizedDocumentUpload(request);
  if (tooLarge) return tooLarge;

  const form = await request.formData();
  const accountId = form.get("accountId");
  const step = form.get("step");
  if (typeof accountId !== "string" || !accountId || accountId.length > 64)
    throw validationFailed({ accountId: ["Bitte wähle ein Konto."] });
  const files = await Promise.all(
    form
      .getAll("file")
      .filter((value): value is File => value instanceof File)
      .map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
  );
  const input = { accountId, files };
  const result =
    step === "einlesen"
      ? await importBankStatement(ctx, input)
      : await previewBankImport(ctx, input);
  return jsonOk(result, { headers: { "Cache-Control": "no-store" } });
}, "bank-import");
