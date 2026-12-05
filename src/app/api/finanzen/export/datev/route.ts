import { NextResponse, type NextRequest } from "next/server";
import { exportDatev } from "@/modules/finance/datev";
import { apiHandler } from "@/server/api";
import { badRequest } from "@/server/errors";
import { requireTenantContext } from "@/server/tenancy/context";

/**
 * DATEV-Export (ADR-0025): `?jahr=2026` – das Kassenbuch des Jahres als „EXTF Buchungsstapel“ für die Kanzlei
 * (Windows-1252, ohne BOM). Erfordert Anmeldung und das Recht `finance:export`; jeder gelungene Export steht im
 * Änderungsprotokoll. Ist der Export nicht vollständig eingerichtet, kommt 409 mit dem, was fehlt. Nie zwischengespeichert.
 */
export const GET = apiHandler(async (request: NextRequest) => {
  const ctx = await requireTenantContext();
  // Nur vier Ziffern – `Number()` nähme auch „0x7EA“ (= 2026), ein leeres Feld (= 0) oder „2026.0“.
  const raw = request.nextUrl.searchParams.get("jahr") ?? "";
  if (!/^\d{4}$/.test(raw)) throw badRequest("Bitte wähle ein gültiges Jahr.");
  const { bytes, filename } = await exportDatev(ctx, Number(raw));
  return new NextResponse(bytes as Uint8Array<ArrayBuffer>, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=windows-1252",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}, "finance-export-datev");
