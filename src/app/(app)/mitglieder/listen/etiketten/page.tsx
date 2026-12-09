import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AddressLabels } from "@/components/shared/address-labels";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { PrintButton } from "@/components/shared/print-button";
import { LABEL_FORMATS, LABEL_FORMAT_KEYS } from "@/lib/address-labels";
import { enumParam, param, type RawSearchParams } from "@/lib/search-params";
import {
  canPrintContactLists,
  labelRecipients,
  listFilterFromParams,
} from "@/modules/members/lists";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Adressetiketten" };

/** Adressetiketten für eine Auswahl von Mitgliedern (ADR-0026). Abruf wird protokolliert. */
export default async function AddressLabelsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const params = await searchParams;
  const ctx = await requirePageContext();
  if (!canPrintContactLists(ctx)) return <NoAccess what="die Adressetiketten" />;
  const formatKey = enumParam(params, "format", LABEL_FORMAT_KEYS) ?? "3x8";
  const format = LABEL_FORMATS[formatKey];
  const skipRaw = Number(param(params, "frei"));
  const skip = Number.isInteger(skipRaw) && skipRaw > 0 ? skipRaw : 0;
  const filter = listFilterFromParams(params);
  const recipients = await labelRecipients(ctx, filter);
  return (
    <PageStack>
      <BackLink href="/mitglieder/listen" className="print:hidden">
        Drucken & Exportieren
      </BackLink>
      <PageHeader
        title="Adressetiketten"
        description={`${format.label} · ${recipients.length} ${recipients.length === 1 ? "Mitglied" : "Mitglieder"}`}
        actions={
          <div className="print:hidden">
            <PrintButton label="Etiketten drucken" />
          </div>
        }
        className="print:hidden"
      />
      <form method="get" className="flex flex-wrap items-end gap-3 print:hidden">
        {filter.departmentId && (
          <input type="hidden" name="abteilung" value={filter.departmentId} />
        )}
        {filter.status && <input type="hidden" name="status" value={filter.status} />}
        {/* Auswahl aus der Sammelbearbeitung (ADR-0029) bleibt beim Übernehmen erhalten. */}
        {filter.memberIds && <input type="hidden" name="ids" value={filter.memberIds.join(",")} />}
        {filter.q && <input type="hidden" name="q" value={filter.q} />}
        {filter.custom && (
          <input
            type="hidden"
            name="feld"
            value={`${filter.custom.fieldId}:${filter.custom.value}`}
          />
        )}
        <input type="hidden" name="format" value={formatKey} />
        <div className="grid gap-1.5">
          <Label htmlFor="etiketten-frei">Schon benutzte Etiketten am Bogenanfang</Label>
          <Input
            id="etiketten-frei"
            name="frei"
            type="number"
            min={0}
            max={format.columns * format.rows - 1}
            defaultValue={skip}
            className="w-28"
          />
        </div>
        <Button type="submit" variant="outline">
          Übernehmen
        </Button>
      </form>
      <p className="text-sm text-muted-foreground print:hidden">
        Tipp: Im Druckfenster „Tatsächliche Größe“ (100 %) wählen und erst einen Probedruck auf
        normalem Papier machen.
      </p>
      <AddressLabels recipients={recipients} format={format} skip={skip} />
    </PageStack>
  );
}
