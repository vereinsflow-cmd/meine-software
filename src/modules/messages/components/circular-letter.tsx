import { addressLines, type LabelRecipient } from "@/lib/address-labels";

/**
 * Ein Serienbrief-Blatt nach DIN 5008 Form B (ADR-0031): Briefkopf bis 45 mm, Anschriftfeld 20 mm von links und 45 mm von
 * oben (85 × 45 mm, oben die Rücksendeangabe), Informationsblock rechts mit Datum, Betreff und Text ab 25 mm links;
 * Falz- und Lochmarken am linken Rand. Passt für Fensterumschläge DL. Maße bitte mit einem Probedruck prüfen.
 */
export function CircularLetter({
  recipient,
  club,
  logoUrl,
  dateLabel,
  subject,
  body,
}: {
  recipient: LabelRecipient;
  club: {
    name: string;
    street: string | null;
    postalCode: string | null;
    city: string | null;
    contactEmail: string | null;
    phone: string | null;
    website: string | null;
  };
  logoUrl: string | null;
  dateLabel: string;
  subject: string;
  body: string;
}) {
  const lines = addressLines(recipient) ?? [recipient.name];
  const place = [club.postalCode, club.city].filter(Boolean).join(" ");
  const sender = [club.name, club.street, place].filter(Boolean).join(" · ");
  return (
    <article
      aria-label={`Brief an ${recipient.name}`}
      className="relative mx-auto mb-6 box-border bg-white font-print text-[11pt] leading-snug text-neutral-950 shadow-sm ring-1 ring-foreground/10 print:m-0 print:break-after-page print:shadow-none print:ring-0"
      style={{ width: "210mm", minHeight: "297mm" }}
    >
      {/* Falzmarken (105 mm, 210 mm) und Lochmarke (148,5 mm) */}
      {[105, 148.5, 210].map((top) => (
        <span
          key={top}
          aria-hidden="true"
          className="absolute left-0 border-t border-neutral-400"
          style={{ top: `${top}mm`, width: top === 148.5 ? "7mm" : "5mm" }}
        />
      ))}
      {/* Briefkopf */}
      <header
        className="absolute flex items-start justify-between gap-4"
        style={{ top: "12mm", left: "25mm", right: "20mm", height: "30mm" }}
      >
        <div className="min-w-0">
          <p className="text-[16pt] font-bold break-words">{club.name}</p>
          <p className="mt-1 text-[9pt] text-neutral-600">
            {[club.street, place].filter(Boolean).join(", ")}
          </p>
        </div>
        {logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" className="size-[22mm] object-contain" />
        )}
      </header>
      {/* Anschriftfeld: Zusatz- und Vermerkzone (17,7 mm) mit Rücksendeangabe, darunter die Anschrift */}
      <div
        className="absolute overflow-hidden"
        style={{ top: "45mm", left: "20mm", width: "85mm", height: "45mm", padding: "0 5mm" }}
      >
        <p
          className="flex items-end truncate text-[7pt] text-neutral-600 underline"
          style={{ height: "17.7mm" }}
        >
          {sender}
        </p>
        <address className="not-italic" style={{ height: "27.3mm" }}>
          {lines.map((line, i) => (
            <span key={i} className="block truncate">
              {line}
            </span>
          ))}
        </address>
      </div>
      {/* Informationsblock */}
      <div className="absolute text-[9pt]" style={{ top: "50mm", left: "125mm", width: "75mm" }}>
        {club.contactEmail && <p className="break-words">{club.contactEmail}</p>}
        {club.phone && <p>{club.phone}</p>}
        {club.website && <p className="break-words">{club.website}</p>}
        <p className="mt-3">Datum: {dateLabel}</p>
      </div>
      {/* Betreff und Text */}
      <div
        style={{
          paddingTop: "98.4mm",
          paddingLeft: "25mm",
          paddingRight: "20mm",
          paddingBottom: "20mm",
        }}
      >
        <h2 className="mb-6 text-[11pt] font-bold">{subject}</h2>
        <div className="break-words whitespace-pre-line">{body}</div>
      </div>
    </article>
  );
}
