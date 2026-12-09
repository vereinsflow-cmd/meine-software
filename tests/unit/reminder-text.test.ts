import { describe, expect, it } from "vitest";
import { reminderText as rawReminderText } from "@/modules/fees/reminder-text";

/** Texte der Erinnerungen (Etappe 14). Beträge kommen mit geschütztem Leerzeichen vor „€“ – zum Vergleichen normal. */

const reminderText = (input: Parameters<typeof rawReminderText>[0]) => {
  const { subject, text } = rawReminderText(input);
  return { subject, text: text.replace(/\u00a0/g, " ") };
};

const base = {
  payerName: "Anna Test",
  clubName: "TSV Musterstadt",
  charges: [
    {
      number: "B-2026-0001",
      title: "Mitgliedsbeitrag 3. Quartal 2026",
      dueDate: new Date(Date.UTC(2026, 6, 15)),
      openCents: 3_600,
    },
    {
      number: "B-2026-0007",
      title: "Mitgliedsbeitrag 4. Quartal 2026",
      dueDate: new Date(Date.UTC(2026, 9, 15)),
      openCents: 1_000,
    },
  ],
  feeCents: 0,
  feeNumber: null,
  deadline: new Date(Date.UTC(2026, 11, 13)),
  iban: "DE89370400440532013000",
};

describe("Erinnerungstexte", () => {
  it("Stufe 1: freundlich, Summe, Frist, IBAN in Blöcken, Verwendungszweck", () => {
    const { subject, text } = reminderText({ ...base, level: 1 });
    expect(subject).toBe("Zahlungserinnerung: B-2026-0001, B-2026-0007");
    expect(text).toContain("Guten Tag Anna Test,");
    expect(text).toContain("vielleicht ist es im Alltag untergegangen");
    expect(text).toContain(
      "- B-2026-0001: Mitgliedsbeitrag 3. Quartal 2026, fällig am 15.07.2026 – offen 36,00 €",
    );
    expect(text).toContain("Zusammen: 46,00 €");
    expect(text).toContain(
      "bis zum 13.12.2026 auf unser Konto DE89 3704 0044 0532 0130 00 (Verwendungszweck: B-2026-0001, B-2026-0007)",
    );
    expect(text.endsWith("Viele Grüße\nTSV Musterstadt")).toBe(true);
  });

  it("Mahnung mit Gebühr, letzte Mahnung, ohne IBAN", () => {
    const second = reminderText({ ...base, level: 2, feeCents: 250, feeNumber: "B-2026-0100" });
    expect(second.subject).toBe("Mahnung: B-2026-0001, B-2026-0007, B-2026-0100");
    expect(second.text).toContain("- B-2026-0100: Mahngebühr – 2,50 €");
    expect(second.text).toContain("Zusammen: 48,50 €");
    const last = reminderText({ ...base, level: 3, iban: null });
    expect(last.subject.startsWith("Letzte Mahnung:")).toBe(true);
    expect(last.text).toContain("Das ist unsere letzte Mahnung.");
    expect(last.text).toContain("Bitte zahlen Sie den Betrag bis zum 13.12.2026");
  });

  it("Brief vor dem Vermerken: Mahngebühr noch ohne Nummer, nicht im Verwendungszweck", () => {
    const { subject, text } = reminderText({ ...base, level: 2, feeCents: 250, feeNumber: null });
    expect(subject).toBe("Mahnung: B-2026-0001, B-2026-0007");
    expect(text).toContain("- Mahngebühr – 2,50 €");
    expect(text).toContain("Zusammen: 48,50 €");
    expect(text).toContain("(Verwendungszweck: B-2026-0001, B-2026-0007)");
  });

  it("GiroCode: Brief mit Hinweis zum Scannen, E-Mail mit Link zu „Mein Beitrag“ – beides nur mit IBAN", () => {
    const letter = reminderText({ ...base, level: 1, scanHint: true }).text;
    expect(letter).toContain("QR-Code unten: mit der Banking-App scannen");
    const mail = reminderText({
      ...base,
      level: 1,
      myFeesUrl: "https://app.example.org/mein-beitrag",
    }).text;
    expect(mail).toContain("„Mein Beitrag“");
    expect(mail).toContain("https://app.example.org/mein-beitrag");
    const noIban = reminderText({
      ...base,
      level: 1,
      iban: null,
      scanHint: true,
      myFeesUrl: "https://app.example.org/mein-beitrag",
    }).text;
    expect(noIban).not.toContain("QR-Code");
    expect(reminderText({ ...base, level: 1 }).text).not.toContain("QR-Code");
  });
});
