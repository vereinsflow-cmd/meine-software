import { formatDateTime } from "@/lib/dates";
import type { MailInlineImage, MailMessage } from "./index";

/**
 * E-Mail-Vorlagen (Text + HTML). Dynamische Werte werden für HTML immer maskiert.
 * `render` ist das schlichte Layout; `renderBranded` das gestaltete mit Logo (bisher nur „Passwort vergessen“).
 */
const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

interface Layout {
  title: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  footer?: string;
}

function render(subject: string, to: string, layout: Layout): MailMessage {
  const text = [
    layout.title,
    "",
    ...layout.paragraphs,
    ...(layout.action ? ["", `${layout.action.label}: ${layout.action.url}`] : []),
    "",
    layout.footer ?? "Diese E-Mail wurde automatisch von VereinsFlow versendet.",
  ].join("\n");

  const html = `<!doctype html>
<html lang="de"><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2937;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:8px;padding:32px;">
<tr><td>
<h1 style="margin:0 0 16px;font-size:20px;">${escapeHtml(layout.title)}</h1>
${layout.paragraphs.map((p) => `<p style="margin:0 0 12px;line-height:1.5;">${escapeHtml(p)}</p>`).join("\n")}
${
  layout.action
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(layout.action.url)}" style="background:#1d4ed8;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;display:inline-block;">${escapeHtml(layout.action.label)}</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#6b7280;">Falls der Button nicht funktioniert, kopiere diesen Link in deinen Browser:<br>${escapeHtml(layout.action.url)}</p>`
    : ""
}
<p style="margin:24px 0 0;font-size:12px;color:#6b7280;">${escapeHtml(layout.footer ?? "Diese E-Mail wurde automatisch von VereinsFlow versendet.")}</p>
</td></tr></table></td></tr></table></body></html>`;

  return { to, subject, text, html };
}

/** Kopf der Mails im Stil der Anmeldeseite: dunkler Raum mit Licht, weißes Logo (`scripts/build-mail-header.mjs`). */
const MAIL_HEADER: MailInlineImage = {
  cid: "kopf@vereins-flow.app",
  filename: "vereinsflow.png",
  publicPath: "brand/mail-kopf.png",
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

interface BrandedLayout {
  /** Vorschauzeile im Posteingang (im Text der Mail unsichtbar). */
  preheader: string;
  /** Kleine Zeile in Versalien über der Überschrift, wie auf der Anmeldeseite. */
  eyebrow: string;
  title: string;
  paragraphs: string[];
  /** Ersatz für `paragraphs` im reinen Text, wo es keinen Knopf gibt. */
  textParagraphs?: string[];
  action: { label: string; url: string };
  /** Kleine Zeile unter dem Knopf, z. B. die Gültigkeit des Links. */
  note?: string;
  /** Hervorgehobener Kasten, z. B. „Du warst das nicht?“. */
  hint?: { lead: string; text: string };
}

/**
 * Gestaltete Mail (Entwurf A „Schloss“, 07.12.2026): dunkler Kopf mit Logo, helle Karte, ein blauer Knopf.
 * Aufbau mit Tabellen und Stilangaben direkt an den Elementen, weil viele Mailprogramme kein CSS im Kopf lesen;
 * die einzige Regel im Kopf macht den Knopf am Handy breit. Impressum und Datenschutz zeigen auf dieselbe Adresse wie der Link.
 */
function renderBranded(subject: string, to: string, layout: BrandedLayout): MailMessage {
  const footer = "Diese E-Mail wurde automatisch verschickt. Bitte nicht darauf antworten.";
  const text = [
    layout.title,
    "",
    ...(layout.textParagraphs ?? layout.paragraphs),
    "",
    layout.action.url,
    ...(layout.note ? ["", layout.note] : []),
    ...(layout.hint ? ["", `${layout.hint.lead} ${layout.hint.text}`] : []),
    "",
    "--",
    "VereinsFlow – Vereinsverwaltung",
    footer,
  ].join("\n");

  const origin = new URL(layout.action.url).origin;
  const url = escapeHtml(layout.action.url);
  const html = `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
<style>@media (max-width:480px){.px{padding-left:22px!important;padding-right:22px!important}.outer{padding:12px 10px!important}.btn{width:100%!important}.btn td{display:block!important}.btn a{display:block!important;text-align:center}h1{font-size:24px!important}}</style>
</head>
<body style="margin:0;padding:0;background:#eef1f6;">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(layout.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f6;"><tr><td class="outer" align="center" style="padding:32px 16px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:20px;overflow:hidden;border-collapse:separate;font-family:${FONT};">
<tr><td bgcolor="#070b14" align="center" style="background:#070b14;"><img src="cid:${MAIL_HEADER.cid}" width="560" alt="VereinsFlow" style="display:block;width:100%;max-width:560px;height:auto;border:0;color:#ffffff;font-family:${FONT};font-size:24px;font-weight:700;"></td></tr>
<tr><td class="px" style="padding:30px 32px 0;">
<p style="margin:0 0 10px;font-size:12px;line-height:16px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#0b7a57;">${escapeHtml(layout.eyebrow)}</p>
<h1 style="margin:0 0 14px;font-size:26px;line-height:1.25;font-weight:700;color:#0f172a;">${escapeHtml(layout.title)}</h1>
${layout.paragraphs.map((p) => `<p style="margin:0 0 24px;font-size:16px;line-height:1.6;color:#334155;">${escapeHtml(p)}</p>`).join("\n")}
<table role="presentation" class="btn" cellpadding="0" cellspacing="0"><tr><td bgcolor="#0555b7" style="border-radius:12px;background:#0555b7;">
<a href="${url}" style="display:inline-block;padding:15px 28px;font-size:16px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:12px;">${escapeHtml(layout.action.label)}</a>
</td></tr></table>
${layout.note ? `<p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:#64748b;">${escapeHtml(layout.note)}</p>` : ""}
</td></tr>
${
  layout.hint
    ? `<tr><td class="px" style="padding:24px 32px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:#f4f7fb;border-left:3px solid #10a877;border-radius:10px;padding:14px 16px;font-size:14px;line-height:1.5;color:#334155;">
<strong style="color:#0f172a;">${escapeHtml(layout.hint.lead)}</strong> ${escapeHtml(layout.hint.text)}
</td></tr></table>
</td></tr>`
    : ""
}
<tr><td class="px" style="padding:24px 32px 30px;">
<p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">Der Knopf funktioniert nicht? Kopiere diesen Link in deinen Browser:<br><a href="${url}" style="color:#0555b7;word-break:break-all;">${url}</a></p>
</td></tr>
</table>
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;font-family:${FONT};"><tr><td align="center" style="padding:20px 16px 8px;font-size:12px;line-height:1.6;color:#576579;">
VereinsFlow – Vereinsverwaltung<br>${escapeHtml(footer)}<br>
<a href="${escapeHtml(origin)}/impressum" style="color:#576579;">Impressum</a> &nbsp;·&nbsp; <a href="${escapeHtml(origin)}/datenschutzerklaerung" style="color:#576579;">Datenschutz</a>
</td></tr></table>
</td></tr></table>
</body></html>`;

  return { to, subject, text, html, inlineImages: [MAIL_HEADER] };
}

export function invitationEmail(input: {
  to: string;
  clubName: string;
  inviterName: string | null;
  roleName: string;
  url: string;
  expiresAt: Date;
}): MailMessage {
  const who = input.inviterName ? `${input.inviterName} hat dich` : "Du wurdest";
  return render(`Einladung zu ${input.clubName}`, input.to, {
    title: `Einladung zu ${input.clubName}`,
    paragraphs: [
      `${who} eingeladen, dem Verein „${input.clubName}“ in VereinsFlow beizutreten (Rolle: ${input.roleName}).`,
      `Die Einladung ist gültig bis ${formatDateTime(input.expiresAt)} Uhr und kann nur einmal verwendet werden.`,
    ],
    action: { label: "Einladung annehmen", url: input.url },
    footer:
      "Wenn du diese Einladung nicht erwartet hast, kannst du diese E-Mail einfach ignorieren.",
  });
}

export function passwordResetEmail(input: {
  to: string;
  url: string;
  validMinutes: number;
}): MailMessage {
  return renderBranded("Passwort zurücksetzen", input.to, {
    preheader: `Lege mit dem Link ein neues Passwort fest. Er gilt ${input.validMinutes} Minuten.`,
    eyebrow: "Zugang wiederherstellen",
    title: "Neues Passwort festlegen",
    paragraphs: [
      "Für dein VereinsFlow-Konto wurde ein neues Passwort angefordert. Über den Knopf legst du es fest.",
    ],
    textParagraphs: [
      "Für dein VereinsFlow-Konto wurde ein neues Passwort angefordert. Über diesen Link legst du es fest:",
    ],
    action: { label: "Neues Passwort festlegen", url: input.url },
    note: `Der Link ist ${input.validMinutes} Minuten gültig und funktioniert nur einmal.`,
    hint: {
      lead: "Du warst das nicht?",
      text: "Dann ignoriere diese E-Mail. Dein Passwort bleibt unverändert.",
    },
  });
}

export function passwordChangedEmail(input: { to: string }): MailMessage {
  return render("Dein Passwort wurde geändert", input.to, {
    title: "Dein Passwort wurde geändert",
    paragraphs: [
      "Das Passwort deines VereinsFlow-Kontos wurde soeben geändert. Aus Sicherheitsgründen wurdest du auf allen Geräten abgemeldet.",
      "Warst du das nicht? Setze dein Passwort bitte sofort über „Passwort vergessen“ zurück und informiere den Vereinsadministrator.",
    ],
  });
}

export function emailVerificationEmail(input: { to: string; url: string }): MailMessage {
  return render("E-Mail-Adresse bestätigen", input.to, {
    title: "E-Mail-Adresse bestätigen",
    paragraphs: ["Bitte bestätige deine E-Mail-Adresse, um dein VereinsFlow-Konto zu nutzen."],
    action: { label: "E-Mail-Adresse bestätigen", url: input.url },
  });
}

export function deletionRequestedEmail(input: {
  to: string;
  scheduledFor: Date;
  profileUrl: string;
}): MailMessage {
  return render("Löschung deines Kontos beantragt", input.to, {
    title: "Löschung deines Kontos beantragt",
    paragraphs: [
      "Du hast die Löschung deines VereinsFlow-Kontos und deiner Mitgliedsdaten beantragt.",
      `Nach einer Bedenkzeit wird die Löschung am ${formatDateTime(input.scheduledFor)} Uhr automatisch ausgeführt. Danach lassen sich die Daten nicht wiederherstellen.`,
      "Du kannst den Antrag bis dahin jederzeit unter „Datenschutz“ zurückziehen.",
    ],
    action: { label: "Datenschutz-Seite öffnen", url: input.profileUrl },
    footer:
      "Warst du das nicht? Ändere sofort dein Passwort und melde dich beim Administrator deines Vereins.",
  });
}

export function deletionCompletedEmail(input: { to: string }): MailMessage {
  return render("Dein Konto wurde gelöscht", input.to, {
    title: "Dein Konto wurde gelöscht",
    paragraphs: [
      "Auf deinen Antrag hin wurden dein VereinsFlow-Konto gelöscht und deine Mitgliedsdaten anonymisiert.",
      "Diese Bestätigung ist die letzte E-Mail an diese Adresse. Deine Adresse wird nicht weiter gespeichert.",
    ],
  });
}

export function deletionRejectedEmail(input: { to: string; reason: string }): MailMessage {
  return render("Dein Löschantrag konnte nicht ausgeführt werden", input.to, {
    title: "Dein Löschantrag konnte nicht ausgeführt werden",
    paragraphs: [
      input.reason,
      "Dein Konto besteht unverändert weiter. Sobald das Hindernis beseitigt ist, kannst du den Antrag erneut stellen.",
    ],
  });
}

export function notificationEmail(input: {
  to: string;
  clubName: string;
  title: string;
  body: string | null;
  url: string | null;
}): MailMessage {
  // Betreff einzeilig halten: Titel stammen aus Nutzereingaben; ein Zeilenumbruch würde vom Versand als Header-Injection abgelehnt.
  const oneLine = (value: string) => value.replace(/[\r\n\t]+/g, " ").trim();
  return render(`[${oneLine(input.clubName)}] ${oneLine(input.title)}`.slice(0, 200), input.to, {
    title: input.title,
    paragraphs: input.body ? [input.body] : [],
    action: input.url ? { label: "In VereinsFlow öffnen", url: input.url } : undefined,
    footer: `Benachrichtigung von ${input.clubName}. Du kannst E-Mail-Benachrichtigungen in deinem Profil abschalten.`,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Zwei-Faktor-Anmeldung: Jede Änderung meldet sich bei der Person – so fällt auf, wenn jemand anderes am Konto war.
// ---------------------------------------------------------------------------------------------------------------------

const NOT_YOU =
  "Warst du das nicht? Ändere bitte sofort dein Passwort und melde dich beim Vereinsadministrator.";

export function twoFactorEnabledEmail(input: { to: string }): MailMessage {
  return render("Zwei-Faktor-Anmeldung eingeschaltet", input.to, {
    title: "Zwei-Faktor-Anmeldung eingeschaltet",
    paragraphs: [
      "Für dein VereinsFlow-Konto ist jetzt die Zwei-Faktor-Anmeldung eingeschaltet. Bei jeder Anmeldung fragen wir nach dem Passwort zusätzlich nach dem Code aus deiner Authenticator-App.",
      "Bewahre deine Wiederherstellungscodes gut auf. Mit ihnen kommst du in dein Konto, falls du dein Handy verlierst. Alle anderen Geräte wurden abgemeldet.",
    ],
    footer: NOT_YOU,
  });
}

export function twoFactorDisabledEmail(input: { to: string }): MailMessage {
  return render("Zwei-Faktor-Anmeldung ausgeschaltet", input.to, {
    title: "Zwei-Faktor-Anmeldung ausgeschaltet",
    paragraphs: [
      "Für dein VereinsFlow-Konto wurde die Zwei-Faktor-Anmeldung ausgeschaltet. Ab jetzt genügt zur Anmeldung wieder dein Passwort.",
      "Deine bisherigen Wiederherstellungscodes gelten nicht mehr.",
    ],
    footer: NOT_YOU,
  });
}

export function twoFactorRecoveryUsedEmail(input: { to: string; remaining: number }): MailMessage {
  return render("Anmeldung mit Wiederherstellungscode", input.to, {
    title: "Anmeldung mit Wiederherstellungscode",
    paragraphs: [
      "Soeben hat sich jemand mit einem deiner Wiederherstellungscodes bei VereinsFlow angemeldet. Dieser Code gilt jetzt nicht mehr.",
      input.remaining === 1
        ? "Du hast noch 1 Wiederherstellungscode."
        : `Du hast noch ${input.remaining} Wiederherstellungscodes.`,
      "Hast du dein Handy verloren? Erstelle unter „Mein Profil“ neue Codes oder schalte die Zwei-Faktor-Anmeldung aus und richte sie mit dem neuen Handy wieder ein.",
    ],
    footer: NOT_YOU,
  });
}

export function twoFactorRecoveryRenewedEmail(input: { to: string }): MailMessage {
  return render("Neue Wiederherstellungscodes erstellt", input.to, {
    title: "Neue Wiederherstellungscodes erstellt",
    paragraphs: [
      "Für dein VereinsFlow-Konto wurden neue Wiederherstellungscodes erstellt. Die bisherigen Codes gelten nicht mehr.",
    ],
    footer: NOT_YOU,
  });
}

export function twoFactorLockedEmail(input: { to: string }): MailMessage {
  return render("Mehrere falsche Codes bei der Anmeldung", input.to, {
    title: "Mehrere falsche Codes bei der Anmeldung",
    paragraphs: [
      "Bei der Anmeldung in dein VereinsFlow-Konto wurde mehrmals ein falscher Code aus der Authenticator-App eingegeben. Die Anmeldung ist deshalb für eine Weile gesperrt.",
      "Das Passwort war dabei richtig. Warst du das nicht, kennt vermutlich jemand dein Passwort: Ändere es bitte bald unter „Mein Profil“ oder über „Passwort vergessen?“.",
    ],
  });
}

export function twoFactorResetEmail(input: { to: string; by: string }): MailMessage {
  return render("Zwei-Faktor-Anmeldung zurückgesetzt", input.to, {
    title: "Zwei-Faktor-Anmeldung zurückgesetzt",
    paragraphs: [
      `Die Zwei-Faktor-Anmeldung deines VereinsFlow-Kontos wurde durch ${input.by} zurückgesetzt. Du wurdest auf allen Geräten abgemeldet.`,
      "Du meldest dich jetzt nur mit deinem Passwort an. Richte die Zwei-Faktor-Anmeldung danach bitte unter „Mein Profil“ neu ein.",
    ],
    footer: "Hast du das nicht veranlasst? Melde dich bitte sofort beim Vereinsadministrator.",
  });
}
