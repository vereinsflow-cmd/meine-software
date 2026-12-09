import { describe, expect, it } from "vitest";
import {
  countReach,
  offlineChannel,
  planOffline,
  type OfflineContact,
} from "@/lib/message-offline";
import { mailFromAddress, senderFor } from "@/server/mail";
import { circularEmail } from "@/server/mail/templates";

const contact = (over: Partial<OfflineContact> = {}): OfflineContact => ({
  email: null,
  circularEmailOptOutAt: null,
  street: null,
  postalCode: null,
  city: null,
  ...over,
});
const mail = { email: "a@b.example" };
const post = { street: "Weg 1", postalCode: "12345", city: "Ort" };
const on = { offlineEmail: true, offlineLetters: true };

describe("Rundschreiben an Mitglieder ohne Konto – Einteilung", () => {
  it("E-Mail vor Brief; ohne beides nicht erreichbar; abgeschalteter Weg = ausgelassen", () => {
    expect(offlineChannel(contact({ ...mail, ...post }), on)).toBe("EMAIL");
    expect(offlineChannel(contact(post), on)).toBe("LETTER");
    expect(offlineChannel(contact(), on)).toBe("UNREACHABLE");
    expect(offlineChannel(contact({ ...mail, ...post }), { ...on, offlineEmail: false })).toBe(
      "LETTER",
    );
    expect(offlineChannel(contact(mail), { ...on, offlineEmail: false })).toBe("SKIPPED");
    expect(offlineChannel(contact(post), { ...on, offlineLetters: false })).toBe("SKIPPED");
  });

  it("abbestellt oder Anschrift unvollständig zählt nicht", () => {
    const optedOut = contact({ ...mail, ...post, circularEmailOptOutAt: new Date() });
    expect(offlineChannel(optedOut, on)).toBe("LETTER");
    expect(offlineChannel(contact({ ...post, city: " " }), on)).toBe("UNREACHABLE");
    expect(offlineChannel(contact({ email: "  " }), on)).toBe("UNREACHABLE");
  });

  it("Vorschau rechnet mit den Schaltern dasselbe wie die Einteilung", () => {
    const contacts = [
      contact(mail),
      contact({ ...mail, ...post }),
      contact(post),
      contact(),
      contact({ ...mail, circularEmailOptOutAt: new Date() }),
    ];
    const reach = countReach(contacts);
    expect(reach).toEqual({ emailOnly: 1, emailAndAddress: 1, addressOnly: 1, neither: 2 });
    for (const switches of [
      on,
      { offlineEmail: false, offlineLetters: true },
      { offlineEmail: true, offlineLetters: false },
      { offlineEmail: false, offlineLetters: false },
    ]) {
      const channels = contacts.map((c) => offlineChannel(c, switches));
      expect(planOffline(reach, switches)).toEqual({
        email: channels.filter((c) => c === "EMAIL").length,
        letter: channels.filter((c) => c === "LETTER").length,
        skipped: channels.filter((c) => c === "SKIPPED").length,
        unreachable: channels.filter((c) => c === "UNREACHABLE").length,
      });
    }
  });
});

describe("Rundschreiben-Mail", () => {
  it("Absendername mit der Adresse aus MAIL_FROM, ohne Zeichen, die den Kopf verändern", () => {
    expect(mailFromAddress("VereinsFlow <noreply@x.example>")).toBe("noreply@x.example");
    expect(mailFromAddress("noreply@x.example")).toBe("noreply@x.example");
    expect(senderFor({ fromName: 'TSV "Blau" <Weiß>' }, "VF <n@x.example>")).toEqual({
      name: "TSV Blau Weiß",
      address: "n@x.example",
    });
    expect(senderFor({}, "VF <n@x.example>")).toBe("VF <n@x.example>");
  });

  it("enthält Text, Grund, Abmeldelink und Antwortadresse – Inhalt im HTML maskiert, ohne Bilder", () => {
    const message = circularEmail({
      to: "a@b.example",
      clubName: "TSV",
      replyTo: "info@tsv.example",
      subject: "Versammlung",
      body: "Hallo <b>alle</b>\n\nZweiter Absatz",
      unsubscribeUrl: "https://app.example/rundschreiben/abmelden/abc",
    });
    expect(message).toMatchObject({
      fromName: "TSV über VereinsFlow",
      replyTo: "info@tsv.example",
      listUnsubscribe: "https://app.example/rundschreiben/abmelden/abc",
    });
    expect(message.text).toContain("Zweiter Absatz");
    expect(message.text).toContain("kein Konto");
    expect(message.text).toContain("https://app.example/rundschreiben/abmelden/abc");
    expect(message.html).toContain("&lt;b&gt;alle&lt;/b&gt;");
    expect(message.html).not.toMatch(/<img/i);
    const noReply = circularEmail({
      to: "a@b.example",
      clubName: "TSV",
      replyTo: null,
      subject: "S",
      body: "B",
      unsubscribeUrl: "https://app.example/x",
    });
    expect(noReply.replyTo).toBeUndefined();
    expect(noReply.text).toContain("nicht auf diese E-Mail");
  });
});
