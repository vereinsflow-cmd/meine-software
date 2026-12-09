import "server-only";
import { readApplicationCustomValues, readGuardians } from "@/lib/membership-application";
import { formatCustomValue } from "@/lib/custom-fields";
import { calendarDateToInputValue } from "@/lib/dates";
import { GENDER_LABEL } from "@/lib/labels";
import { DONATION_KIND_LABEL, purposeLabel, receiptBadge } from "@/modules/donations/format";
import { addressComplete, donationReceiptState } from "@/modules/donations/receipt-status";
import { QUALIFICATION_KIND_LABEL } from "@/modules/members/qualification-schemas";
import { AUDIENCE_LABEL } from "@/modules/messages/schemas";
import { OFFLINE_CHANNEL_LABEL } from "@/lib/message-offline";
import { prisma } from "@/server/db/client";

/**
 * Datenexport für die betroffene Person (Auskunft und Datenübertragbarkeit, Art. 15 und 20 DSGVO).
 *
 * Ausgegeben werden AUSSCHLIESSLICH die Daten der anfragenden Person: ihr Konto, ihre Mitgliedschaften samt
 * Stammdaten, Einwilligungen, Qualifikationen, Anmeldungen, Anwesenheit (ohne „erfasst von“), Schichten, Aufgaben, Benachrichtigungen, selbst geschriebene Nachrichten,
 * Kalender-Abos (ohne Geheimnisse) und Sitzungen (ohne Token). Angaben über andere Personen (Mitanmeldungen, andere Helfer, Namen in Protokolltexten) sind
 * bewusst NICHT enthalten. Passwort-Hash, Zwei-Faktor-Geheimnis und Token verlassen den Server nie.
 * Das Format ist gut lesbares JSON mit deutschen Schlüsseln.
 */
export const EXPORT_FORMAT = "VereinsFlow-Datenexport";
export const EXPORT_VERSION = 1;
const LIMIT = 1000;

/** Beiträge (Forderungen) für die Auskunft: Nummer, wofür, Betrag, Stand. */
const chargeExportSelect = {
  id: true,
  year: true,
  number: true,
  title: true,
  debtorName: true,
  payerName: true,
  amountCents: true,
  paidCents: true,
  dueDate: true,
  status: true,
} as const;

const iso = (value: Date | null | undefined): string | null => (value ? value.toISOString() : null);
const day = (value: Date | null | undefined): string | null =>
  value ? calendarDateToInputValue(value) : null;

export interface UserDataExport {
  format: typeof EXPORT_FORMAT;
  version: number;
  erstelltAm: string;
  hinweis: string;
  konto: Record<string, unknown>;
  vereine: Record<string, unknown>[];
  sitzungen: Record<string, unknown>[];
  pushGeraete: Record<string, unknown>[];
  protokoll: { hinweis: string; eintraege: Record<string, unknown>[] };
}

export async function buildUserDataExport(
  userId: string,
  now: Date = new Date(),
): Promise<UserDataExport | null> {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      createdAt: true,
      lastLoginAt: true,
      emailVerifiedAt: true,
      emailNotifications: true,
      totpEnabledAt: true,
      termsAcceptedAt: true,
      termsVersion: true,
    },
  });
  if (!user) return null;

  const memberships = await prisma.clubMembership.findMany({
    where: { userId },
    orderBy: { joinedAt: "asc" },
    include: {
      club: { select: { id: true, name: true } },
      role: { select: { name: true } },
      member: {
        include: {
          departments: { include: { department: { select: { name: true } } } },
          consents: { orderBy: { recordedAt: "asc" } },
          qualifications: { orderBy: { createdAt: "asc" } },
          // Austrittserklärungen in der App (ADR-0026) – ohne, wer sie bestätigt hat.
          // Ämter mit Amtszeit (ADR-0027).
          offices: {
            orderBy: { createdAt: "asc" },
            select: { title: true, electedOn: true, termEndsOn: true },
          },
          // Eigene Felder des Vereins (ADR-0028) mit Feldname und Typ für die Anzeige.
          customFieldValues: {
            select: { value: true, field: { select: { label: true, type: true } } },
          },
          // Erziehungsberechtigte (ADR-0030).
          guardians: {
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            select: { name: true, email: true, phone: true },
          },
          changeRequests: {
            orderBy: { createdAt: "asc" },
            // Ohne verschlüsselte IBAN – nur maskiert (ADR-0029).
            select: {
              kind: true,
              status: true,
              changes: true,
              accountHolder: true,
              ibanMasked: true,
              consentVersion: true,
              consentedAt: true,
              createdAt: true,
              decidedAt: true,
              rejectionReason: true,
            },
          },
          resignations: {
            orderBy: { declaredAt: "asc" },
            select: {
              status: true,
              declaredAt: true,
              effectiveOn: true,
              rule: true,
              reason: true,
              decidedAt: true,
            },
          },
          participations: {
            include: { event: { select: { title: true, startsAt: true } } },
            orderBy: { createdAt: "asc" },
            take: LIMIT,
          },
          // Anwesenheit bei Terminen – ohne, wer sie erfasst hat (das wäre eine Angabe über eine andere Person).
          attendances: {
            select: {
              status: true,
              recordedAt: true,
              event: { select: { title: true, startsAt: true } },
            },
            orderBy: { recordedAt: "asc" },
            take: LIMIT,
          },
          // Kassenbuch: Buchungen, bei denen das Mitglied Zahler oder Empfänger war – nur über die Zuordnung zum Mitglied,
          // nie über den Namen: Namen sind frei wählbar und nicht eindeutig, ein Abgleich lieferte Buchungen anderer Personen.
          ledgerEntries: {
            select: {
              year: true,
              number: true,
              bookingDate: true,
              amountCents: true,
              description: true,
              kind: true,
              account: { select: { name: true } },
            },
            orderBy: [{ year: "asc" }, { number: "asc" }],
            take: LIMIT,
          },
          finance: {
            select: {
              paymentMethod: true,
              note: true,
              payer: { select: { firstName: true, lastName: true } },
            },
          },
          // Spenden, deren Spender das Mitglied ist (Aufzeichnung nach § 50 Abs. 7 EStDV).
          donor: {
            select: {
              restrictedAt: true,
              donations: {
                select: {
                  receivedOn: true,
                  amountCents: true,
                  kind: true,
                  paymentMethod: true,
                  receiptWish: true,
                  voidedAt: true,
                  purposeText: true,
                  itemDescription: true,
                  department: { select: { name: true } },
                  event: { select: { title: true } },
                  line: { select: { entry: { select: { reversedBy: { select: { id: true } } } } } },
                },
                orderBy: { receivedOn: "asc" },
                take: LIMIT,
              },
            },
          },
          paysFor: { select: { member: { select: { firstName: true, lastName: true } } } },
          feeAssignments: {
            include: { feeType: { select: { name: true } } },
            orderBy: { validFrom: "asc" },
          },
          feeFamilies: {
            include: { family: { select: { name: true } } },
            orderBy: { validFrom: "asc" },
          },
          charges: {
            select: chargeExportSelect,
            orderBy: [{ year: "asc" }, { number: "asc" }],
            take: LIMIT,
          },
          chargesPaid: {
            select: chargeExportSelect,
            orderBy: [{ year: "asc" }, { number: "asc" }],
            take: LIMIT,
          },
          // Zahlungen auf Beiträge, die das Mitglied geleistet hat (Etappe 8).
          feePayments: {
            select: {
              amountCents: true,
              receivedOn: true,
              reversedAt: true,
              allocations: {
                where: { releasedAt: null },
                select: { amountCents: true, charge: { select: { year: true, number: true } } },
              },
            },
            orderBy: { receivedOn: "asc" },
            take: LIMIT,
          },
          // Familienbeiträge, die den Grundbeitrag des Mitglieds abgedeckt haben (Beitrag steht auf dem Zahler).
          chargeCoverages: {
            select: { line: { select: { charge: { select: chargeExportSelect } } } },
            take: LIMIT,
          },
          paysForFamilies: {
            select: {
              name: true,
              members: {
                select: { member: { select: { firstName: true, lastName: true } } },
                orderBy: { validFrom: "asc" },
              },
            },
          },
          shiftAssignments: {
            include: {
              shift: {
                select: {
                  title: true,
                  startsAt: true,
                  endsAt: true,
                  event: { select: { title: true } },
                },
              },
            },
            orderBy: { createdAt: "asc" },
            take: LIMIT,
          },
          assignedTasks: {
            where: { deletedAt: null },
            select: { title: true, status: true, dueDate: true, completedAt: true },
            take: LIMIT,
          },
          // Der eigene Beitrittsantrag (QR-Code), solange er noch aufbewahrt wird – ohne IP und ohne Entscheider.
          membershipApplications: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
              phone: true,
              birthDate: true,
              message: true,
              consentAt: true,
              consentTextVersion: true,
              status: true,
              createdAt: true,
              decidedAt: true,
              department: { select: { name: true } },
              // Vollständiger Antrag (ADR-0030) – IBAN nur maskiert, nie verschlüsselt.
              street: true,
              postalCode: true,
              city: true,
              country: true,
              gender: true,
              paymentMethod: true,
              accountHolder: true,
              ibanMasked: true,
              mandateText: true,
              mandateTextVersion: true,
              mandateConsentAt: true,
              guardians: true,
              guardianConsentAt: true,
              guardianConsentVersion: true,
              bylawsConfirmedAt: true,
              customValues: true,
            },
          },
        },
      },
    },
  });

  // Push-Geräte: nur Bezeichnung und Zeitpunkte – Adresse und Schlüssel sind Geheimnisse und gehören nicht in eine Datei.
  const pushDevices = await prisma.pushSubscription.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { deviceLabel: true, createdAt: true, lastSuccessAt: true },
  });

  const [
    notifications,
    feedTokens,
    sessions,
    audit,
    received,
    uploads,
    tickets,
    written,
    reports,
    pollVotes,
    pollsCreated,
  ] = await Promise.all([
    prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
      select: { clubId: true, title: true, body: true, createdAt: true, readAt: true },
    }),
    prisma.calendarFeedToken.findMany({
      where: { userId },
      select: { clubId: true, createdAt: true, lastUsedAt: true, revokedAt: true },
    }),
    prisma.session.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: {
        createdAt: true,
        lastSeenAt: true,
        expiresAt: true,
        userAgent: true,
        ipPrefix: true,
      },
    }),
    // Nur Art, Objekt-Typ und Zeitpunkt – Textfelder und Objekt-IDs können Namen anderer Personen enthalten.
    prisma.auditLog.findMany({
      where: { actorUserId: userId },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
      select: { clubId: true, action: true, entityType: true, createdAt: true },
    }),
    prisma.messageRecipient.findMany({
      // Auch Rundschreiben, die per E-Mail oder Brief an das Mitglied gingen, als es noch kein Konto hatte (ADR-0031).
      where: {
        OR: [
          { userId },
          {
            memberId: { in: memberships.flatMap((m) => (m.member ? [m.member.id] : [])) },
            channel: { not: "APP" },
          },
        ],
      },
      orderBy: { id: "desc" },
      take: LIMIT,
      select: {
        clubId: true,
        readAt: true,
        channel: true,
        emailStatus: true,
        message: { select: { subject: true, sentAt: true } },
      },
    }),
    prisma.document.findMany({
      where: { uploadedById: userId, deletedAt: null },
      select: { clubId: true, name: true, mimeType: true, sizeBytes: true, createdAt: true },
      take: LIMIT,
    }),
    // Eigene Meldungen an die Vereinsverwaltung (samt Antwort).
    prisma.supportTicket.findMany({
      where: { createdById: userId },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
      select: {
        clubId: true,
        category: true,
        subject: true,
        description: true,
        status: true,
        response: true,
        createdAt: true,
      },
    }),
    // Selbst geschriebene Nachrichten (seit jeder in seinen Gruppen schreiben kann) samt Entwürfen.
    prisma.message.findMany({
      where: { authorUserId: userId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
      select: {
        clubId: true,
        subject: true,
        body: true,
        audience: true,
        status: true,
        sentAt: true,
        createdAt: true,
      },
    }),
    // Eigene Meldungen von Chat-Nachrichten (ADR-0027) – ohne den Text der gemeldeten Nachricht (stammt von jemand anderem).
    prisma.messageReport.findMany({
      where: { reporterUserId: userId },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
      select: { clubId: true, reason: true, note: true, status: true, createdAt: true },
    }),
    // Eigene Stimmen in Umfragen (ADR-0032) – auch bei anonymen Umfragen: Es sind die eigenen Daten.
    prisma.pollVote.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
      select: {
        clubId: true,
        answer: true,
        updatedAt: true,
        poll: { select: { title: true, kind: true, anonymous: true } },
        option: { select: { label: true, startsAt: true } },
      },
    }),
    // Selbst erstellte Umfragen (ohne die Stimmen anderer).
    prisma.poll.findMany({
      where: { authorUserId: userId },
      orderBy: { createdAt: "desc" },
      take: LIMIT,
      select: { clubId: true, title: true, kind: true, anonymous: true, createdAt: true },
    }),
  ]);

  const clubName = new Map(memberships.map((m) => [m.clubId, m.club.name]));
  const inClub = <T extends { clubId: string }>(rows: T[], clubId: string) =>
    rows.filter((row) => row.clubId === clubId);

  const vereine = memberships.map((membership) => {
    const member = membership.member;
    return {
      verein: membership.club.name,
      rolle: membership.role.name,
      mitgliedschaftStatus: membership.status,
      seit: iso(membership.joinedAt),
      // Nutzungsregeln des Chats bestätigt (ADR-0027).
      chatRegelnBestaetigt: membership.chatRulesAcceptedAt
        ? { am: iso(membership.chatRulesAcceptedAt), textVersion: membership.chatRulesVersion }
        : null,
      mitglied: member
        ? {
            mitgliedsnummer: member.memberNumber,
            vorname: member.firstName,
            nachname: member.lastName,
            email: member.email,
            telefon: member.phone,
            strasse: member.street,
            postleitzahl: member.postalCode,
            ort: member.city,
            land: member.country,
            geburtsdatum: day(member.birthDate),
            geschlecht: member.gender ? GENDER_LABEL[member.gender] : null,
            rundschreibenPerEmailAbbestelltAm: iso(member.circularEmailOptOutAt),
            status: member.status,
            funktionImVerein: member.clubFunction,
            eintritt: day(member.joinedAt),
            austritt: day(member.leftAt),
            interneNotizen: member.internalNotes,
            abteilungen: member.departments.map((d) => ({
              abteilung: d.department.name,
              leitung: d.isLeader,
              seit: day(d.since),
            })),
            einwilligungen: member.consents.map((c) => ({
              art: c.type,
              erteilt: c.granted,
              am: iso(c.recordedAt),
              quelle: c.source,
              textVersion: c.textVersion,
            })),
            qualifikationen: member.qualifications.map((q) => ({
              art: QUALIFICATION_KIND_LABEL[q.kind],
              bezeichnung: q.title,
              nummer: q.number,
              ausgestelltAm: day(q.issuedOn),
              gueltigBis: day(q.validUntil),
              aussteller: q.issuer,
              notiz: q.note,
              eingetragenAm: iso(q.createdAt),
            })),
            erziehungsberechtigte: member.guardians.map((g) => ({
              name: g.name,
              email: g.email,
              telefon: g.phone,
            })),
            eigeneFelder: member.customFieldValues.map((v) => ({
              feld: v.field.label,
              wert: formatCustomValue(v.field.type, v.value),
            })),
            aemter: member.offices.map((o) => ({
              amt: o.title,
              gewaehltAm: day(o.electedOn),
              amtszeitBis: day(o.termEndsOn),
            })),
            aenderungsantraege: member.changeRequests.map((r) => ({
              art: r.kind === "BANK" ? "Kontowechsel" : "Kontaktdaten",
              stand: r.status,
              aenderungen: r.changes,
              kontoinhaber: r.accountHolder,
              iban: r.ibanMasked,
              zustimmungFassung: r.consentVersion,
              zustimmungAm: iso(r.consentedAt),
              gestelltAm: iso(r.createdAt),
              entschiedenAm: iso(r.decidedAt),
              begruendung: r.rejectionReason,
            })),
            austrittserklaerungen: member.resignations.map((r) => ({
              stand: r.status,
              erklaertAm: iso(r.declaredAt),
              austrittZum: day(r.effectiveOn),
              regel: r.rule,
              grund: r.reason,
              entschiedenAm: iso(r.decidedAt),
            })),
            veranstaltungen: member.participations.map((p) => ({
              veranstaltung: p.event.title,
              beginn: iso(p.event.startsAt),
              antwort: p.status,
              notiz: p.note,
              am: iso(p.respondedAt),
            })),
            anwesenheit: member.attendances.map((a) => ({
              veranstaltung: a.event.title,
              beginn: iso(a.event.startsAt),
              status: a.status,
              erfasstAm: iso(a.recordedAt),
            })),
            helferschichten: member.shiftAssignments.map((a) => ({
              veranstaltung: a.shift.event.title,
              schicht: a.shift.title,
              beginn: iso(a.shift.startsAt),
              ende: iso(a.shift.endsAt),
              status: a.status,
              geleisteteMinuten: a.workedMinutes,
              notiz: a.note,
              eingetragenAm: iso(a.assignedAt),
            })),
            buchungen: member.ledgerEntries.map((e) => ({
              nummer: `${e.year}-${String(e.number).padStart(4, "0")}`,
              datum: day(e.bookingDate),
              konto: e.account.name,
              betragCent: e.amountCents,
              text: e.description,
              art: e.kind,
            })),
            spenden: (member.donor?.donations ?? []).map((d) => {
              const state = donationReceiptState({
                void: d.voidedAt !== null || Boolean(d.line?.entry.reversedBy),
                issuedOn: null,
                hasDonor: true,
                anonymous: false,
                restricted: member.donor?.restrictedAt != null,
                kind: d.kind,
                paymentMethod: d.paymentMethod,
                amountCents: d.amountCents,
                wish: d.receiptWish,
                addressComplete: addressComplete({
                  name: `${member.firstName} ${member.lastName}`,
                  street: member.street,
                  postalCode: member.postalCode,
                  city: member.city,
                }),
              });
              return {
                datum: day(d.receivedOn),
                betragCent: d.amountCents,
                art: DONATION_KIND_LABEL[d.kind],
                zweck: purposeLabel(d) ?? "frei verwendbar",
                zuwendungsbestaetigung: receiptBadge(state).label,
                sachspende: d.itemDescription,
              };
            }),
            beitragseinstellungen: {
              zahlweg: member.finance?.paymentMethod ?? null,
              zahler: member.finance?.payer
                ? `${member.finance.payer.firstName} ${member.finance.payer.lastName}`
                : null,
              notiz: member.finance?.note ?? null,
              zahltFuer: member.paysFor.map((f) => `${f.member.firstName} ${f.member.lastName}`),
              familien: member.feeFamilies.map((f) => ({
                familie: f.family.name,
                ab: day(f.validFrom),
                bis: day(f.validTo),
              })),
              // Eigene Beiträge und die, die das Mitglied für andere zahlt (jeder einmal).
              beitraege: [
                ...new Map(
                  [
                    ...member.charges,
                    ...member.chargesPaid,
                    ...member.chargeCoverages.map((c) => c.line.charge),
                  ].map((c) => [c.id, c] as const),
                ).values(),
              ].map((c) => ({
                nummer: `B-${c.year}-${String(c.number).padStart(4, "0")}`,
                titel: c.title,
                fuer: c.debtorName,
                zahler: c.payerName,
                betragCent: c.amountCents,
                bezahltCent: c.paidCents,
                faelligAm: day(c.dueDate),
                status: c.status,
              })),
              zahlungen: member.feePayments.map((payment) => ({
                eingegangenAm: day(payment.receivedOn),
                betragCent: payment.amountCents,
                storniert: payment.reversedAt !== null,
                fuerBeitraege: payment.allocations.map((a) => ({
                  nummer: `B-${a.charge.year}-${String(a.charge.number).padStart(4, "0")}`,
                  betragCent: a.amountCents,
                })),
              })),
              zahltFuerFamilien: member.paysForFamilies.map((f) => ({
                familie: f.name,
                mitglieder: [
                  ...new Set(f.members.map((m) => `${m.member.firstName} ${m.member.lastName}`)),
                ],
              })),
              regeln: member.feeAssignments.map((a) => ({
                art: a.kind,
                beitragsart: a.feeType?.name ?? null,
                prozent: a.percentBp === null ? null : a.percentBp / 100,
                betragCentJeMonat: a.amountCents,
                ab: day(a.validFrom),
                bis: day(a.validTo),
                grund: a.reason,
              })),
            },
            aufgaben: member.assignedTasks.map((t) => ({
              titel: t.title,
              status: t.status,
              faelligAm: day(t.dueDate),
              erledigtAm: iso(t.completedAt),
            })),
            beitrittsantraege: member.membershipApplications.map((a) => ({
              vorname: a.firstName,
              nachname: a.lastName,
              email: a.email,
              telefon: a.phone,
              geburtsdatum: day(a.birthDate),
              abteilung: a.department?.name ?? null,
              nachricht: a.message,
              einwilligungAm: iso(a.consentAt),
              einwilligungFassung: a.consentTextVersion,
              eingegangenAm: iso(a.createdAt),
              status: a.status,
              entschiedenAm: iso(a.decidedAt),
              anschrift: [a.street, [a.postalCode, a.city].filter(Boolean).join(" "), a.country]
                .filter(Boolean)
                .join(", "),
              geschlecht: a.gender,
              zahlweg: a.paymentMethod,
              kontoinhaber: a.accountHolder,
              iban: a.ibanMasked,
              mandatstext: a.mandateText,
              mandatstextFassung: a.mandateTextVersion,
              mandatErteiltAm: iso(a.mandateConsentAt),
              erziehungsberechtigte: readGuardians(a.guardians),
              bestaetigtVonErziehungsberechtigtenAm: iso(a.guardianConsentAt),
              bestaetigungFassung: a.guardianConsentVersion,
              satzungGelesenAm: iso(a.bylawsConfirmedAt),
              eigeneFelder: readApplicationCustomValues(a.customValues),
            })),
          }
        : null,
      benachrichtigungen: inClub(notifications, membership.clubId).map((n) => ({
        titel: n.title,
        text: n.body,
        am: iso(n.createdAt),
        gelesenAm: iso(n.readAt),
      })),
      nachrichten: inClub(received, membership.clubId).map((r) => ({
        betreff: r.message.subject,
        gesendetAm: iso(r.message.sentAt),
        gelesenAm: iso(r.readAt),
        weg: r.channel === "APP" ? "in der App" : OFFLINE_CHANNEL_LABEL[r.channel],
        ...(r.channel === "EMAIL" ? { emailStand: r.emailStatus } : {}),
      })),
      kalenderAbos: inClub(feedTokens, membership.clubId).map((t) => ({
        erstelltAm: iso(t.createdAt),
        zuletztAbgerufen: iso(t.lastUsedAt),
        widerrufenAm: iso(t.revokedAt),
      })),
      hochgeladeneDokumente: inClub(uploads, membership.clubId).map((d) => ({
        name: d.name,
        typ: d.mimeType,
        groesseBytes: d.sizeBytes,
        am: iso(d.createdAt),
      })),
      geschriebeneNachrichten: inClub(written, membership.clubId).map((m) => ({
        betreff: m.subject,
        text: m.body,
        an: AUDIENCE_LABEL[m.audience],
        status: m.status === "SENT" ? "gesendet" : "Entwurf",
        gesendetAm: iso(m.sentAt),
        angelegtAm: iso(m.createdAt),
      })),
      gemeldeteNachrichten: inClub(reports, membership.clubId).map((r) => ({
        grund: r.reason,
        text: r.note,
        status: r.status,
        am: iso(r.createdAt),
      })),
      umfrageStimmen: inClub(pollVotes, membership.clubId).map((v) => ({
        umfrage: v.poll.title,
        art: v.poll.kind === "SCHEDULING" ? "Terminfindung" : "Umfrage",
        anonym: v.poll.anonymous,
        option: v.option.label ?? iso(v.option.startsAt),
        antwort: v.answer === "YES" ? "ja" : v.answer === "MAYBE" ? "vielleicht" : "nein",
        am: iso(v.updatedAt),
      })),
      erstellteUmfragen: inClub(pollsCreated, membership.clubId).map((p) => ({
        frage: p.title,
        art: p.kind === "SCHEDULING" ? "Terminfindung" : "Umfrage",
        anonym: p.anonymous,
        am: iso(p.createdAt),
      })),
      supportMeldungen: inClub(tickets, membership.clubId).map((t) => ({
        art: t.category,
        betreff: t.subject,
        text: t.description,
        status: t.status,
        antwort: t.response,
        am: iso(t.createdAt),
      })),
    };
  });

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    erstelltAm: now.toISOString(),
    hinweis:
      "Dieser Export enthält deine personenbezogenen Daten aus VereinsFlow. Angaben über andere Personen sowie Passwörter, Token und Geheimnisse sind aus Sicherheits- und Datenschutzgründen nicht enthalten.",
    konto: {
      email: user.email,
      vorname: user.firstName,
      nachname: user.lastName,
      erstelltAm: iso(user.createdAt),
      letzteAnmeldung: iso(user.lastLoginAt),
      emailBestaetigtAm: iso(user.emailVerifiedAt),
      emailBenachrichtigungen: user.emailNotifications,
      zweiFaktorAktiv: user.totpEnabledAt !== null,
      datenschutzhinweisAkzeptiertAm: iso(user.termsAcceptedAt),
      datenschutzhinweisVersion: user.termsVersion,
    },
    vereine,
    sitzungen: sessions.map((s) => ({
      erstelltAm: iso(s.createdAt),
      zuletztAktiv: iso(s.lastSeenAt),
      gueltigBis: iso(s.expiresAt),
      geraet: s.userAgent,
      ipAdresseGekuerzt: s.ipPrefix,
    })),
    pushGeraete: pushDevices.map((d) => ({
      geraet: d.deviceLabel,
      eingeschaltetAm: iso(d.createdAt),
      letzteZustellung: iso(d.lastSuccessAt),
    })),
    protokoll: {
      hinweis:
        "Aktionen, die du selbst ausgeführt hast (Art, Objekt-Typ und Zeitpunkt). Details stehen aus Datenschutzgründen nicht dabei.",
      eintraege: audit.map((a) => ({
        verein: a.clubId ? (clubName.get(a.clubId) ?? null) : null,
        aktion: a.action,
        objekt: a.entityType,
        zeitpunkt: iso(a.createdAt),
      })),
    },
  };
}
