import type { NextRequest } from "next/server";
import { debitFile } from "@/modules/sepa/debits";
import { apiHandler } from "@/server/api";
import { requireTenantContext } from "@/server/tenancy/context";

/**
 * SEPA-Datei eines Lastschrift-Einzugs (pain.008.001.08) zum Hochladen ins Online-Banking. Nur mit „Finanzen bearbeiten“ –
 * die Datei enthält die IBANs der Zahler; jeder Abruf steht im Änderungsprotokoll. Nicht zwischenspeichern.
 */
export const GET = apiHandler(
  async (_request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const ctx = await requireTenantContext();
    const { id } = await params;
    const { fileName, xml } = await debitFile(ctx, id.slice(0, 64));
    return new Response(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  },
  "debit-file",
);
