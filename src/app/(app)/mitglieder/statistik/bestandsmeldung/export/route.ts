import { NextResponse, type NextRequest } from "next/server";
import { param } from "@/lib/search-params";
import { exportStockReportCsv, parseCutoff } from "@/modules/members/stock-report";
import { apiHandler } from "@/server/api";
import { requireTenantContext } from "@/server/tenancy/context";

/**
 * CSV der Bestandsmeldung (`?stichtag=2026-01-01`, ADR-0028). Erfordert Anmeldung, Rechte auf Mitglieder und
 * sensible Daten sowie `members:export` (engste Reichweite gilt: Abteilungsleiter nur eigene Abteilungen); jeder Export
 * wird protokolliert. Die Antwort wird nie zwischengespeichert.
 */
export const GET = apiHandler(async (request: NextRequest) => {
  const ctx = await requireTenantContext();
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  const { csv, filename } = await exportStockReportCsv(ctx, parseCutoff(param(params, "stichtag")));

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}, "stock-report-export");
