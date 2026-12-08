import { existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { MailMessage } from "@/server/mail";
import {
  deletionCompletedEmail,
  deletionRejectedEmail,
  deletionRequestedEmail,
  emailVerificationEmail,
  invitationEmail,
  notificationEmail,
  passwordChangedEmail,
  passwordResetEmail,
  twoFactorDisabledEmail,
  twoFactorEnabledEmail,
  twoFactorLockedEmail,
  twoFactorRecoveryRenewedEmail,
  twoFactorRecoveryUsedEmail,
  twoFactorResetEmail,
} from "@/server/mail/templates";

const to = "person@example.org";

describe("Mail „Passwort vergessen“ (gestaltet, mit Logo)", () => {
  const url = "https://vereins-flow.app/passwort-zuruecksetzen?token=abc_DEF-123";
  const mail = passwordResetEmail({ to, url, validMinutes: 60 });

  it("Betreff bleibt; der reine Text enthält den Link auf eigener Zeile und die Gültigkeit", () => {
    expect(mail.subject).toBe("Passwort zurücksetzen");
    expect(mail.text.split("\n")).toContain(url);
    expect(mail.text).toContain("60 Minuten gültig");
    expect(mail.text).toContain("Du warst das nicht?");
    expect(mail.text).not.toContain("Knopf");
  });

  it("HTML: Knopf und Ersatzlink führen zum Link, Vorschauzeile und Hinweis stehen drin", () => {
    expect(mail.html).toContain(`href="${url}"`);
    expect(
      mail.html?.match(/href="https:\/\/vereins-flow\.app\/passwort-zuruecksetzen/g),
    ).toHaveLength(2);
    expect(mail.html).toContain("Neues Passwort festlegen");
    expect(mail.html).toContain("Lege mit dem Link ein neues Passwort fest. Er gilt 60 Minuten.");
    expect(mail.html).toContain("Du warst das nicht?");
  });

  it("das Kopfbild ist eingebettet (cid) und liegt in doppelter Auflösung in public/", async () => {
    const [header] = mail.inlineImages ?? [];
    expect(header).toBeDefined();
    expect(mail.html).toContain(`src="cid:${header!.cid}"`);
    const file = path.resolve("public", header!.publicPath);
    expect(existsSync(file)).toBe(true);
    const { width, height, format } = await sharp(file).metadata();
    expect({ width, height, format }).toEqual({ width: 1120, height: 320, format: "png" });
  });

  it("maskiert den Link im HTML", () => {
    const tricky = passwordResetEmail({
      to,
      url: 'https://app.test/passwort-zuruecksetzen?token=a&b="><script>',
      validMinutes: 5,
    });
    expect(tricky.html).toContain("token=a&amp;b=&quot;&gt;&lt;script&gt;");
    expect(tricky.html).not.toContain("<script>");
  });
});

describe("alle Mails im selben Layout „Schloss“", () => {
  const when = new Date("2026-12-20T18:00:00Z");
  const mails: Record<string, { mail: MailMessage; subject: string; url?: string }> = {
    Einladung: {
      mail: invitationEmail({
        to,
        clubName: "TSV Musterstadt",
        inviterName: "Anna Admin",
        roleName: "Mitglied",
        url: "https://vereins-flow.app/einladung/abc",
        expiresAt: when,
      }),
      subject: "Einladung zu TSV Musterstadt",
      url: "https://vereins-flow.app/einladung/abc",
    },
    "Passwort geändert": {
      mail: passwordChangedEmail({ to }),
      subject: "Dein Passwort wurde geändert",
    },
    "Adresse bestätigen": {
      mail: emailVerificationEmail({ to, url: "https://vereins-flow.app/bestaetigen/xyz" }),
      subject: "E-Mail-Adresse bestätigen",
      url: "https://vereins-flow.app/bestaetigen/xyz",
    },
    "Löschung beantragt": {
      mail: deletionRequestedEmail({
        to,
        scheduledFor: when,
        profileUrl: "https://vereins-flow.app/profil/datenschutz",
      }),
      subject: "Löschung deines Kontos beantragt",
      url: "https://vereins-flow.app/profil/datenschutz",
    },
    "Löschung ausgeführt": {
      mail: deletionCompletedEmail({ to }),
      subject: "Dein Konto wurde gelöscht",
    },
    "Löschung abgelehnt": {
      mail: deletionRejectedEmail({ to, reason: "Es gibt noch offene Beiträge." }),
      subject: "Dein Löschantrag konnte nicht ausgeführt werden",
    },
    Benachrichtigung: {
      mail: notificationEmail({
        to,
        clubName: "TSV Musterstadt",
        title: "Erinnerung: Aufbau",
        body: "Samstag 9 Uhr\nTreffpunkt Halle",
        url: "https://vereins-flow.app/helferplanung/x",
      }),
      subject: "[TSV Musterstadt] Erinnerung: Aufbau",
      url: "https://vereins-flow.app/helferplanung/x",
    },
    "2FA an": {
      mail: twoFactorEnabledEmail({ to }),
      subject: "Zwei-Faktor-Anmeldung eingeschaltet",
    },
    "2FA aus": {
      mail: twoFactorDisabledEmail({ to }),
      subject: "Zwei-Faktor-Anmeldung ausgeschaltet",
    },
    "2FA Code benutzt": {
      mail: twoFactorRecoveryUsedEmail({ to, remaining: 1 }),
      subject: "Anmeldung mit Wiederherstellungscode",
    },
    "2FA Codes neu": {
      mail: twoFactorRecoveryRenewedEmail({ to }),
      subject: "Neue Wiederherstellungscodes erstellt",
    },
    "2FA gesperrt": {
      mail: twoFactorLockedEmail({ to }),
      subject: "Mehrere falsche Codes bei der Anmeldung",
    },
    "2FA zurückgesetzt": {
      mail: twoFactorResetEmail({ to, by: "Anna Admin" }),
      subject: "Zwei-Faktor-Anmeldung zurückgesetzt",
    },
  };

  it.each(Object.entries(mails))(
    "%s: Betreff, Logo, Fußzeile, Link",
    (_, { mail, subject, url }) => {
      expect(mail.subject).toBe(subject);
      expect(mail.to).toBe(to);
      expect(mail.inlineImages?.map((image) => image.cid)).toEqual(["kopf@vereins-flow.app"]);
      expect(mail.html).toContain('src="cid:kopf@vereins-flow.app"');
      expect(mail.text).toContain("Bitte nicht darauf antworten.");
      // Impressum und Datenschutz zeigen auf APP_URL (im Test http://localhost:3000), nicht auf den Link der Mail.
      expect(mail.html).toContain('href="http://localhost:3000/impressum"');
      expect(mail.html).toContain('href="http://localhost:3000/datenschutzerklaerung"');
      if (url) {
        // Link allein auf einer Zeile im reinen Text; im HTML als Knopf und als Ersatzlink.
        expect(mail.text.split("\n")).toContain(url);
        expect(mail.html?.split(`href="${url}"`)).toHaveLength(3);
        expect(mail.html).toContain('class="btn"');
      } else {
        expect(mail.html).not.toContain('class="btn"');
        expect(mail.html).not.toContain("Der Knopf funktioniert nicht?");
      }
    },
  );

  it("Sicherheitsmeldungen zeigen „Warst du das nicht?“ als hervorgehobenen Kasten", () => {
    for (const key of [
      "Passwort geändert",
      "2FA an",
      "2FA aus",
      "2FA Code benutzt",
      "2FA gesperrt",
    ]) {
      const { mail } = mails[key]!;
      expect(mail.html, key).toContain(
        '<strong style="color:#0f172a;">Warst du das nicht?</strong>',
      );
      expect(mail.text, key).toContain("Warst du das nicht?");
    }
  });

  it("Einladung: Gültigkeit und Rolle stehen im Text", () => {
    const { text } = mails.Einladung!.mail;
    expect(text).toContain("(Rolle: Mitglied)");
    expect(text).toContain("Die Einladung ist gültig bis");
    expect(text).toContain("Einladung annehmen:");
  });

  it("Benachrichtigung: Zeilenumbrüche bleiben, Nutzereingaben werden maskiert, Betreff einzeilig", () => {
    const mail = notificationEmail({
      to,
      clubName: "Verein <b>",
      title: "Titel\nmit <script>alert(1)</script>",
      body: 'Zeile 1\nZeile 2 & "Anführung"',
      url: null,
    });
    expect(mail.subject).toBe("[Verein <b>] Titel mit <script>alert(1)</script>");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).not.toContain("<b>");
    expect(mail.html).toContain("Zeile 1\nZeile 2 &amp; &quot;Anführung&quot;");
    expect(mail.html).toContain("white-space:pre-line");
    expect(mail.text).toContain("Zeile 1\nZeile 2");
    expect(mail.text).toContain("E-Mail-Benachrichtigungen in deinem Profil abschalten");
  });
});
