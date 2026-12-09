import { planLabels, type LabelFormat, type LabelRecipient } from "@/lib/address-labels";

/**
 * Adressetiketten zum Drucken (Server-Komponente, ADR-0026): je A4-Bogen ein Raster in Millimetern, Anschrift nach DIN 5008
 * (`addressLines`). Empfänger ohne vollständige Anschrift stehen darunter (nur am Bildschirm). Nimmt eine beliebige Liste
 * von Empfängern an – Mitglieder heute, später z. B. Rundschreiben.
 *
 * Beim Drucken: Seitenrand 0 (die Ränder des Bogens stecken im Raster), Skalierung „100 %“/„Tatsächliche Größe“ wählen.
 */
export function AddressLabels({
  recipients,
  format,
  skip = 0,
}: {
  recipients: readonly LabelRecipient[];
  format: LabelFormat;
  /** Freie Etiketten am Anfang des ersten Bogens (angebrochener Bogen). */
  skip?: number;
}) {
  const plan = planLabels(recipients, format, skip);
  return (
    <div className="grid gap-6" data-slot="address-labels">
      <style>{"@page { size: A4 portrait; margin: 0; }"}</style>
      {plan.pages.length === 0 ? (
        <p className="text-sm text-muted-foreground">Keine Anschrift zum Drucken.</p>
      ) : (
        <div className="overflow-x-auto print:overflow-visible">
          {plan.pages.map((page, index) => (
            <section
              key={index}
              aria-label={`Etikettenbogen ${index + 1} von ${plan.pages.length}`}
              className="mx-auto mb-6 box-border grid content-start bg-white text-neutral-950 shadow-sm ring-1 ring-foreground/10 print:m-0 print:break-after-page print:shadow-none print:ring-0"
              style={{
                width: "210mm",
                height: "297mm",
                paddingTop: `${format.marginTop}mm`,
                paddingLeft: `${format.marginLeft}mm`,
                gridTemplateColumns: `repeat(${format.columns}, ${format.width}mm)`,
                gridAutoRows: `${format.height}mm`,
                columnGap: `${format.columnGap}mm`,
              }}
            >
              {page.map((slot) => (
                <div
                  key={slot.id}
                  className="flex flex-col justify-center overflow-hidden font-print text-[10pt] leading-snug"
                  style={{ padding: "0 5mm" }}
                >
                  {slot.lines.map((line, i) => (
                    <span key={i} className="truncate">
                      {line}
                    </span>
                  ))}
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
      {plan.missing.length > 0 && (
        <section aria-labelledby="ohne-anschrift" className="grid gap-2 text-sm print:hidden">
          <h2 id="ohne-anschrift" className="font-semibold">
            Ohne vollständige Anschrift: {plan.missing.length}
          </h2>
          <p className="text-muted-foreground">
            Für diese Personen fehlt Straße, PLZ oder Ort – sie stehen nicht auf den Etiketten.
          </p>
          <ul className="list-disc pl-5">
            {plan.missing.map((recipient) => (
              <li key={recipient.id}>{recipient.name}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
