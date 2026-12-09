import { NextResponse, type NextRequest } from "next/server";
import { eventParticipantCsv } from "@/modules/events/participant-list";
import { apiHandler } from "@/server/api";
import { requireTenantContext } from "@/server/tenancy/context";

/** Teilnehmerliste (Zusagen) einer Veranstaltung als CSV (ADR-0026). Rechte und Protokoll im Dienst. */
export const GET = apiHandler(
  async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
    const ctx = await requireTenantContext();
    const { id } = await params;
    const { csv, filename } = await eventParticipantCsv(
      ctx,
      id,
      request.nextUrl.searchParams.get("unterschrift") === "1",
    );
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
  "event-participants-export",
);
