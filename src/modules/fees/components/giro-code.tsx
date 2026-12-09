import { QrCode } from "@/components/shared/qr-code";
import { cn } from "@/lib/utils";

/**
 * GiroCode zum Überweisen (Server-Komponente): QR-Code mit Empfänger, IBAN, Betrag und Verwendungszweck, daneben der
 * Hinweis zum Scannen. Den Text baut `buildGiroCode` (`src/lib/girocode.ts`); ohne Text wird nichts gezeigt.
 */
export function GiroCode({
  payload,
  amountLabel,
  paper = false,
  className,
}: {
  payload: string | null;
  /** Betrag als Text, z. B. „46,00 €“ – für den Screenreader-Namen. */
  amountLabel: string;
  /** Auf dem weißen Brief (auch in der dunklen Darstellung) – dann feste dunkle Schrift. */
  paper?: boolean;
  className?: string;
}) {
  if (!payload) return null;
  return (
    <figure
      data-slot="giro-code"
      className={cn("flex break-inside-avoid items-center gap-4", className)}
    >
      <QrCode
        value={payload}
        label={`QR-Code zum Überweisen von ${amountLabel}`}
        className="size-32 rounded-md ring-1 ring-foreground/10 print:size-[35mm] print:ring-0"
      />
      <figcaption className="grid gap-1 text-sm">
        <span className="font-medium">Mit der Banking-App scannen</span>
        <span
          className={paper ? "text-neutral-700" : "text-muted-foreground print:text-neutral-700"}
        >
          Empfänger, IBAN, Betrag und Verwendungszweck sind dann schon ausgefüllt. Bitte vor dem
          Absenden prüfen.
        </span>
      </figcaption>
    </figure>
  );
}
