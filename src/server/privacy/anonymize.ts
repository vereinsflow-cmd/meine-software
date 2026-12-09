import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { todayCalendarDate } from "@/lib/dates";
import { NOTIFICATION_TITLE_MAX } from "@/modules/notifications/service";

/**
 * Anonymisierung von Personendaten (Art. 17 DSGVO, Speicherbegrenzung).
 *
 * Wird von der Aufbewahrungsroutine (Papierkorb-Frist, ausgetretene Mitglieder) und von der Bearbeitung von
 * Löschanträgen verwendet. Der Datensatz bleibt als leere Hülle bestehen, damit Auswertungen (Helferstunden,
 * Teilnehmerzahlen vergangener Veranstaltungen) und Verweise heil bleiben – aber er lässt keinen Rückschluss auf die
 * Person mehr zu: keine Namen, Kontaktdaten, Geburtsdaten, Notizen, Einwilligungen, Gruppenzugehörigkeiten,
 * Qualifikationen, keine Anwesenheiten und keine Klartext-Namen im Änderungsprotokoll oder an den Namensstellen von
 * Benachrichtigungen anderer Personen.
 */
export const ANONYMOUS_FIRST_NAME = "Gelöschtes";
export const ANONYMOUS_LAST_NAME = "Mitglied";
export const ANONYMOUS_AUDIT_SUMMARY = "Mitglied (anonymisiert)";

export type Tx = Prisma.TransactionClient;

/**
 * Anonymisiert ein Mitglied INNERHALB der übergebenen Transaktion. Gibt `false` zurück, wenn es das Mitglied nicht
 * gibt (auch nicht in diesem Verein) oder es bereits anonymisiert ist – der Aufruf ist also wiederholbar.
 * `clubId` gehört zur Sicherheit immer dazu: Es wird nie ein Mitglied eines anderen Vereins verändert.
 */
export async function anonymizeMemberData(
  tx: Tx,
  clubId: string,
  memberId: string,
  now: Date = new Date(),
): Promise<boolean> {
  const member = await tx.member.findFirst({
    where: { id: memberId, clubId },
    select: {
      id: true,
      userId: true,
      firstName: true,
      lastName: true,
      street: true,
      postalCode: true,
      city: true,
      country: true,
      anonymizedAt: true,
      archivedAt: true,
      deletedAt: true,
      joinedAt: true,
      leftAt: true,
    },
  });
  if (!member || member.anonymizedAt) return false;

  const fullName = `${member.firstName} ${member.lastName}`.trim();

  // Spender (§ 50 Abs. 7 EStDV): VOR dem Leeren des Mitglieds Name und Anschrift als Momentaufnahme in den Spender kopieren
  // und ihn sperren (Art. 18 DSGVO). Die Aufzeichnung, wer was gegeben hat, bleibt so bis zum Fristende erhalten – wie die
  // Zeile im Kassenbuch (Art. 17 Abs. 3 lit. b DSGVO) –, und eine noch fehlende Bestätigung lässt sich auf ausdrücklichen
  // Wunsch noch ausstellen. `@updatedAt` greift bei updateMany nicht – deshalb von Hand.
  const country = member.country?.trim().toUpperCase() ?? "";
  await tx.donor.updateMany({
    where: { clubId, memberId },
    data: {
      name: fullName.slice(0, 120) || null,
      street: member.street?.trim().slice(0, 120) || null,
      postalCode: member.postalCode?.trim().slice(0, 10) || null,
      city: member.city?.trim().slice(0, 80) || null,
      country: /^[A-Z]{2}$/.test(country) && country !== "DE" ? country : null,
      restrictedAt: now,
      restrictedReason: "Mitglied anonymisiert",
      updatedAt: now,
    },
  });

  // Austritt heute (Berliner Kalendertag) – aber nie vor dem Eintritt, der auch in der Zukunft liegen darf (Prüfregel
  // Member_dates_chk; sonst schlüge die Anonymisierung bei jedem Lauf fehl).
  const today = todayCalendarDate(now);
  const leftAt =
    member.leftAt ?? (member.joinedAt && member.joinedAt > today ? member.joinedAt : today);

  await tx.member.update({
    where: { id: member.id },
    data: {
      firstName: ANONYMOUS_FIRST_NAME,
      lastName: ANONYMOUS_LAST_NAME,
      memberNumber: null,
      email: null,
      phone: null,
      street: null,
      postalCode: null,
      city: null,
      country: null,
      birthDate: null,
      gender: null,
      circularEmailOptOutAt: null,
      clubFunction: null,
      internalNotes: null,
      photoDocumentId: null,
      // Verknüpfung zum Benutzerkonto lösen; das Konto selbst wird getrennt behandelt (Konto-Löschung).
      userId: null,
      status: "LEFT",
      leftAt,
      archivedAt: member.archivedAt ?? now,
      deletedAt: member.deletedAt ?? now,
      anonymizedAt: now,
    },
  });

  await tx.memberDepartment.deleteMany({ where: { clubId, memberId } });
  // Stimmen in Umfragen (ADR-0032) hängen am Konto: Mit der Anonymisierung entfallen sie in diesem Verein.
  if (member.userId) await tx.pollVote.deleteMany({ where: { clubId, userId: member.userId } });
  await tx.groupMember.deleteMany({ where: { clubId, memberId } });
  await tx.consent.deleteMany({ where: { clubId, memberId } });
  // Qualifikationen und Lizenzen (Nummern, Aussteller, Notizen) gehören zur Person und haben ohne sie keinen Zweck mehr.
  await tx.memberQualification.deleteMany({ where: { clubId, memberId } });
  await tx.invitation.deleteMany({ where: { clubId, memberId } }); // enthalten die E-Mail-Adresse
  await tx.membershipApplication.deleteMany({ where: { clubId, memberId } }); // Antrag mit Kontaktdaten und Nachricht
  // Austrittserklärungen (Datum, freiwilliger Grund) – ohne die Person ohne Zweck (ADR-0026).
  await tx.memberResignation.deleteMany({ where: { clubId, memberId } });
  // Änderungsanträge (ADR-0029): alte und neue Kontaktdaten, Kontoinhaber – gehören zur Person.
  await tx.memberChangeRequest.deleteMany({ where: { clubId, memberId } });
  // Ämter (ADR-0027): ohne Person ohne Zweck; das Änderungsprotokoll hält fest, wer wann welches Amt hatte (Namen geschwärzt).
  await tx.clubOffice.deleteMany({ where: { clubId, memberId } });
  // Eigene Felder (ADR-0028): Werte gehören zur Person.
  await tx.memberCustomFieldValue.deleteMany({ where: { clubId, memberId } });
  // Erziehungsberechtigte (ADR-0030): Kontaktdaten Dritter, ohne die Person ohne Zweck.
  await tx.memberGuardian.deleteMany({ where: { clubId, memberId } });
  await tx.eventParticipant.updateMany({ where: { clubId, memberId }, data: { note: null } });
  // Anwesenheit: Ohne Person zählt sie nirgends mehr (Listen und Auswertungen blenden anonymisierte Mitglieder aus) – und
  // an der leeren Hülle bliebe sonst bis zu 24 Monate ein Bewegungsprofil (wann wo gewesen) hängen.
  await tx.eventAttendance.deleteMany({ where: { clubId, memberId } });
  await tx.shiftAssignment.updateMany({ where: { clubId, memberId }, data: { note: null } });
  await tx.messageRecipient.updateMany({ where: { clubId, memberId }, data: { userId: null } });
  // Abmeldelinks aus Rundschreiben-Mails (ADR-0031) verlieren ihre Wirkung.
  await tx.messageRecipient.updateMany({
    where: { clubId, memberId, unsubscribeTokenHash: { not: null } },
    data: { unsubscribeTokenHash: null },
  });
  // Dokumente, die zu dieser Person gehören (z. B. Aufnahmeantrag): in den Papierkorb; der Aufbewahrungsjob entfernt die Dateien.
  // Belege im Kassenbuch mit laufender Aufbewahrungsfrist bleiben (Art. 17 Abs. 3 lit. b DSGVO; die Datenbank sperrt sie).
  await tx.document.updateMany({
    where: {
      clubId,
      memberId,
      deletedAt: null,
      OR: [{ retainUntil: null }, { retainUntil: { lt: todayCalendarDate(now) } }],
    },
    data: { deletedAt: now },
  });

  // Einträge zu diesem Mitglied selbst: Text und Änderungsdetails leeren.
  await enablePurgeMode(tx);
  // Beiträge: freie Notiz und Zahler-Verknüpfungen (in beide Richtungen) entfernen, Gründe von Ermäßigungen ersetzen –
  // die Regeln selbst bleiben (frühere Zeiträume bleiben nachvollziehbar). Erlaubt nur im Datenschutzmodus (Trigger).
  await tx.memberFinance.updateMany({
    where: { clubId, memberId },
    data: { note: null, payerMemberId: null },
  });
  await tx.memberFinance.updateMany({
    where: { clubId, payerMemberId: memberId },
    data: { payerMemberId: null },
  });
  await tx.memberFeeAssignment.updateMany({
    where: { clubId, memberId, kind: { not: "ASSIGN" } },
    data: { reason: "anonymisiert" },
  });
  // Familien: ab heute nicht mehr dabei (frühere Zeiträume bleiben), künftige Einträge entfallen.
  await tx.feeFamilyMember.updateMany({
    where: {
      clubId,
      memberId,
      validFrom: { lte: today },
      OR: [{ validTo: null }, { validTo: { gt: today } }],
    },
    data: { validTo: today },
  });
  await tx.feeFamilyMember.deleteMany({ where: { clubId, memberId, validFrom: { gt: today } } });
  // Ist sonst niemand mehr da (alle anonymisiert), verrät der Name der Familie („Familie Krüger“) noch den Nachnamen:
  // neutral benennen, auflösen und ihre Einträge im Änderungsprotokoll leeren.
  const families = await tx.feeFamily.findMany({
    where: { clubId, OR: [{ payerMemberId: memberId }, { members: { some: { memberId } } }] },
    select: {
      id: true,
      archivedAt: true,
      payer: { select: { id: true, anonymizedAt: true } },
      members: { select: { member: { select: { id: true, anonymizedAt: true } } } },
    },
  });
  for (const family of families) {
    const people = [family.payer, ...family.members.map((m) => m.member)];
    if (people.some((person) => person.id !== memberId && person.anonymizedAt === null)) continue;
    await tx.feeFamily.update({
      where: { id: family.id },
      data: { name: "Familie (anonymisiert)", archivedAt: family.archivedAt ?? now },
    });
    await tx.auditLog.updateMany({
      where: { clubId, entityType: "FeeFamily", entityId: family.id },
      data: { summary: ANONYMOUS_AUDIT_SUMMARY, changes: Prisma.JsonNull },
    });
  }
  await tx.auditLog.updateMany({
    where: { clubId, entityType: "Member", entityId: memberId },
    data: { summary: ANONYMOUS_AUDIT_SUMMARY, changes: Prisma.JsonNull },
  });
  await scrubNamesInAudit(tx, [clubId], [fullName]);
  await scrubNamesInNotifications(tx, [clubId], [fullName]);
  return true;
}

/** Schaltet die Datenschutzroutine der Datenbank für DIESE Transaktion frei (Trigger "audit_log_guard"). */
export async function enablePurgeMode(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT set_config('vereinsflow.audit_purge', 'on', true)`;
}

/**
 * Ersetzt Klarnamen in den Textfeldern des Änderungsprotokolls (z. B. "Hans Helfer wurde für Aufbau eingeteilt"). Aktion,
 * Objekt, Akteur, Zeitpunkt und IP bleiben unverändert – der Datenbank-Trigger erlaubt in dieser Routine ausschließlich
 * Änderungen an `summary` und `changes`. Zu kurze Namen werden ignoriert (Gefahr, unbeteiligte Textstellen zu treffen).
 */
export async function scrubNamesInAudit(
  tx: Tx,
  clubIds: readonly string[],
  names: readonly string[],
): Promise<void> {
  if (clubIds.length === 0) return;
  await enablePurgeMode(tx);
  for (const name of new Set(
    names.map((value) => value.trim()).filter((value) => value.length >= 3),
  )) {
    await tx.$executeRaw`
      UPDATE "AuditLog"
         SET "summary" = replace("summary", ${name}, 'Gelöschtes Mitglied')
       WHERE "clubId" IN (${Prisma.join(clubIds)})
         AND "summary" IS NOT NULL
         AND position(${name} in "summary") > 0`;
  }
}

/**
 * Ersetzt Klarnamen in Benachrichtigungen anderer Personen – nur an den Stellen, an denen die Anwendung selbst einen Namen
 * einsetzt; Typ und der feste Text davor und dahinter müssen passen:
 *   - „Löschantrag: Name“ (privacy/deletion.ts),
 *   - „Name hat sich für/aus „…“ …“ zu „Neue Eintragung: …“/„Abmeldung: …“ (shifts/service-assignments.ts),
 *   - „Kategorie von Name“ zu „Neue Meldung: …“ (help/service.ts),
 *   - „Abteilung …/Teilnehmer · …: Name hat dich hinzugefügt“ (messages/chat-members.ts).
 * Freie Texte (Betreff, Nachrichtenvorschau, Schicht-, Veranstaltungs- und Aufgabentitel) bleiben wie Chat-Texte unberührt:
 * Den Kontonamen wählt jeder selbst – ein Konto „Aufbau Sommerfest“ schwärzte sonst beim Löschen diese Wörter in allen
 * Benachrichtigungen seiner Vereine. Die Benachrichtigung bleibt für den Empfänger erhalten (gelesen oder nicht, Link); der
 * Aufräumjob entfernt sie wie üblich. Zu kurze Namen werden ignoriert. Kein LIKE: Namen dürfen % und _ enthalten.
 */
export async function scrubNamesInNotifications(
  tx: Tx,
  clubIds: readonly string[],
  names: readonly string[],
): Promise<void> {
  if (clubIds.length === 0) return;
  const clubs = Prisma.join(clubIds);
  for (const name of new Set(
    names.map((value) => value.trim()).filter((value) => value.length >= 3),
  )) {
    // Gekürzt wie in notifyUsers: Bei sehr langen Namen steht nur ihr Anfang im Titel.
    const request = `Löschantrag: ${name}`.slice(0, NOTIFICATION_TITLE_MAX);
    const reporter = ` von ${name}`;
    const adder = `: ${name} hat dich hinzugefügt`;
    await tx.$executeRaw`
      UPDATE "Notification" SET "title" = 'Löschantrag: Gelöschtes Mitglied'
       WHERE "clubId" IN (${clubs}) AND "type" = 'SYSTEM' AND "title" = ${request}`;
    await tx.$executeRaw`
      UPDATE "Notification" SET "body" = 'Gelöschtes Mitglied' || substr("body", length(${name}) + 1)
       WHERE "clubId" IN (${clubs}) AND "type" = 'SHIFT_CHANGED'
         AND ((starts_with("title", 'Neue Eintragung: ') AND starts_with("body", ${`${name} hat sich für „`}))
           OR (starts_with("title", 'Abmeldung: ') AND starts_with("body", ${`${name} hat sich aus „`})))`;
    await tx.$executeRaw`
      UPDATE "Notification" SET "body" = left("body", -length(${name})) || 'Gelöschtes Mitglied'
       WHERE "clubId" IN (${clubs}) AND "type" = 'SYSTEM' AND starts_with("title", 'Neue Meldung: ')
         AND right("body", length(${reporter})) = ${reporter}`;
    await tx.$executeRaw`
      UPDATE "Notification" SET "title" = left("title", -length(${adder})) || ': Gelöschtes Mitglied hat dich hinzugefügt'
       WHERE "clubId" IN (${clubs}) AND "type" = 'MESSAGE'
         AND (starts_with("title", 'Abteilung ') OR starts_with("title", 'Teilnehmer · '))
         AND right("title", length(${adder})) = ${adder}`;
  }
}
