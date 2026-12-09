import { NextResponse, type NextRequest } from "next/server";
import { listFilterFromParams, phoneListCsv } from "@/modules/members/lists";
import { apiHandler } from "@/server/api";
import { requireTenantContext } from "@/server/tenancy/context";

/** Telefonliste als CSV (ADR-0026). Rechte und Protokoll im Dienst; nie zwischengespeichert. */
export const GET = apiHandler(async (request: NextRequest) => {
  const ctx = await requireTenantContext();
  const params = Object.fromEntries(request.nextUrl.searchParams.entries());
  const { csv, filename } = await phoneListCsv(ctx, listFilterFromParams(params));
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}, "members-phone-list");
