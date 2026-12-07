import { existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { passwordResetEmail } from "@/server/mail/templates";

describe("Mail „Passwort vergessen“ (gestaltet, mit Logo)", () => {
  const url = "https://vereins-flow.app/passwort-zuruecksetzen?token=abc_DEF-123";
  const mail = passwordResetEmail({ to: "person@example.org", url, validMinutes: 60 });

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

  it("Impressum und Datenschutz zeigen auf die Adresse der App", () => {
    expect(mail.html).toContain('href="https://vereins-flow.app/impressum"');
    expect(mail.html).toContain('href="https://vereins-flow.app/datenschutzerklaerung"');
  });

  it("maskiert den Link im HTML", () => {
    const tricky = passwordResetEmail({
      to: "person@example.org",
      url: 'https://app.test/passwort-zuruecksetzen?token=a&b="><script>',
      validMinutes: 5,
    });
    expect(tricky.html).toContain("token=a&amp;b=&quot;&gt;&lt;script&gt;");
    expect(tricky.html).not.toContain("<script>");
  });
});
