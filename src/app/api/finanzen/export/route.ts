import { NextResponse, type NextRequest } from "next/server";
import { exportJournalCsv } from "@/modules/finance/export";
import { apiHandler } from "@/server/api";
import { requireTenantContext } from "@/server/tenancy/context";

/**
 * Export der Finanzen als CSV (Etappe 18): `?jahr=2026` – das Buchungsjournal des Jahres. Erfordert Anmeldung und das Recht
 * `finance:export`; jeder Export steht im Änderungsprotokoll. Die Antwort wird nie zwischengespeichert.
 */
export const GET = apiHandler(async (request: NextRequest) => {
  const ctx = await requireTenantContext();
  const year = Number(request.nextUrl.searchParams.get("jahr"));
  const { csv, filename } = await exportJournalCsv(ctx, year);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}, "finance-export");
