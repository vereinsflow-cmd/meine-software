import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AREA_ICON } from "@/components/shared/area-icons";
import { CompactEmpty } from "@/components/shared/compact-empty";
import { DescriptionList } from "@/components/shared/description-list";
import { CircularEmailToggle } from "@/modules/members/components/circular-email-toggle";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { MemberStatusBadge, ToneBadge } from "@/components/shared/status-badge";
import { BackLink } from "@/components/shared/back-link";
import { formatPercent } from "@/lib/charts/geometry";
import { formatCalendarDate, formatDate, formatDateTime } from "@/lib/dates";
import { formatCustomValue } from "@/lib/custom-fields";
import { CONSENT_TYPE_LABEL, GENDER_LABEL, MEMBER_FIELD_LABEL } from "@/lib/labels";
import { phoneHref } from "@/lib/phone";
import { param, type RawSearchParams } from "@/lib/search-params";
import { memberAttendanceSummary } from "@/modules/events/attendance";
import { ATTENDANCE_RESULT_LABEL } from "@/modules/events/attendance-schemas";
import { ConsentPanel } from "@/modules/members/components/consent-panel";
import { MemberActions } from "@/modules/members/components/member-actions";
import { QualificationCard } from "@/modules/members/components/qualification-card";
import { MemberResignationNotice } from "@/modules/members/components/resignation-notice";
import { getMemberResignation } from "@/modules/members/resignation";
import { listMemberQualifications } from "@/modules/members/qualifications";
import { getMember, getMemberHistory } from "@/modules/members/service";
import { officesOfMember } from "@/modules/offices/service";
import { MemberFeeCard } from "@/modules/fees/components/member-fee-card";
import { listMandates } from "@/modules/sepa/service";
import { getMemberFee, memberFeeOptions } from "@/modules/fees/service";
import { ApplyApplicationFinanceButton } from "@/modules/membership-applications/components/join-settings";
import { getPendingApplicationFinance } from "@/modules/membership-applications/service";
import { canFinance } from "@/modules/finance/access";
import { isAppError } from "@/server/errors";
import { requirePageContext } from "@/server/tenancy/context";
import type { ConsentType } from "@/generated/prisma/enums";

export const metadata: Metadata = { title: "Mitglied" };

const CONSENT_ORDER = Object.keys(CONSENT_TYPE_LABEL) as ConsentType[];

export default async function MemberDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<RawSearchParams>;
}) {
  const { id } = await params;
  const ctx = await requirePageContext();
  // Rückweg in die Liste mit Suche, Filtern und Auswahl, wenn sie ihn mitgibt (`?von=`, siehe mitglieder/page.tsx) – nur eine
  // Adresse der Mitgliederliste selbst, nie ein anderes Ziel.
  const von = param(await searchParams, "von");
  const backHref = von && /^\/mitglieder\?[^#\s\\]*$/.test(von) ? von : "/mitglieder";

  const member = await getMember(ctx, id).catch((error: unknown) => {
    if (isAppError(error) && (error.code === "NOT_FOUND" || error.code === "FORBIDDEN"))
      return null;
    throw error;
  });
  if (!member) notFound();

  const [history, fee, attendance, qualifications, resignation, offices] = await Promise.all([
    member.private ? getMemberHistory(ctx, id) : Promise.resolve([]),
    getMemberFee(ctx, id),
    // Nur für die Person selbst und Berechtigte (Teilnehmerlisten ihrer Abteilungen) – sonst `null`.
    memberAttendanceSummary(ctx, id),
    listMemberQualifications(ctx, id),
    getMemberResignation(ctx, id),
    officesOfMember(ctx, id),
  ]);
  const ownPage = ctx.memberId === id;
  const [feeOptions, mandates, applicationFinance] = await Promise.all([
    fee?.canManage ? memberFeeOptions(ctx, id) : null,
    fee ? listMandates(ctx, id) : [],
    getPendingApplicationFinance(ctx, id),
  ]);
  const name = `${member.firstName} ${member.lastName}`;
  const consentRows = CONSENT_ORDER.map((type) => {
    const state = member.private?.consents.find((c) => c.type === type);
    return {
      type,
      granted: state?.granted ?? null,
      recordedAt: state?.recordedAt.toISOString() ?? null,
      source: state?.source ?? null,
    };
  });

  return (
    <PageStack>
      <BackLink href={backHref}>Alle Mitglieder</BackLink>
      <PageHeader
        title={name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {member.memberNumber && <span>Mitgliedsnr. {member.memberNumber}</span>}
            <MemberStatusBadge status={member.status} />
            {member.archivedAt && !member.deletedAt && (
              <ToneBadge tone="neutral">Archiviert</ToneBadge>
            )}
            {member.deletedAt && <ToneBadge tone="danger">Im Papierkorb</ToneBadge>}
          </span>
        }
        actions={
          <MemberActions
            id={id}
            name={name}
            archived={member.archivedAt !== null}
            deleted={member.deletedAt !== null}
            can={member.can}
          />
        }
      />
      <MemberResignationNotice resignation={resignation} memberName={name} />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid content-start gap-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Stammdaten
              </CardTitle>
            </CardHeader>
            <CardContent>
              <DescriptionList
                items={[
                  { label: "Funktion", value: member.clubFunction },
                  {
                    label: "Ämter",
                    value: offices.length
                      ? offices
                          .map(
                            (o) =>
                              `${o.title}${o.termEndsOn ? ` (bis ${formatCalendarDate(o.termEndsOn)})` : ""}`,
                          )
                          .join(", ")
                      : null,
                  },
                  { label: "Eintrittsdatum", value: formatCalendarDate(member.joinedAt) },
                  {
                    label: "Austrittsdatum",
                    value: member.leftAt ? formatCalendarDate(member.leftAt) : null,
                  },
                  { label: "Status", value: <MemberStatusBadge status={member.status} /> },
                ]}
              />
            </CardContent>
          </Card>

          {member.contact && (
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Kontakt und Anschrift
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DescriptionList
                  items={[
                    {
                      label: "E-Mail",
                      value: member.email ? (
                        <a
                          className="text-primary underline-offset-4 hover:underline"
                          href={`mailto:${member.email}`}
                        >
                          {member.email}
                        </a>
                      ) : null,
                    },
                    {
                      label: "Telefon",
                      // Antippen ruft am Handy an.
                      value: member.phone ? (
                        <a
                          className="text-primary underline-offset-4 hover:underline"
                          href={phoneHref(member.phone)}
                        >
                          {member.phone}
                        </a>
                      ) : null,
                    },
                    { label: "Straße", value: member.contact.street },
                    {
                      label: "PLZ und Ort",
                      value: [member.contact.postalCode, member.contact.city]
                        .filter(Boolean)
                        .join(" "),
                    },
                    { label: "Land", value: member.contact.country },
                    // Rundschreiben an Mitglieder ohne Konto (ADR-0031): per E-Mail erwünscht oder abbestellt.
                    ...(member.accountStatus !== "ACTIVE" &&
                    (member.email || member.contact.circularEmailOptOutAt)
                      ? [
                          {
                            label: "Rundschreiben per E-Mail",
                            value: (
                              <span className="flex flex-wrap items-center gap-2">
                                {member.contact.circularEmailOptOutAt
                                  ? `abbestellt am ${formatDate(member.contact.circularEmailOptOutAt)} – kommen per Brief`
                                  : "ja"}
                                {member.can.update && (
                                  <CircularEmailToggle
                                    memberId={member.id}
                                    allowed={!member.contact.circularEmailOptOutAt}
                                  />
                                )}
                              </span>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
                {member.contact.guardians.length > 0 && (
                  <div className="mt-4 grid gap-1 border-t pt-4">
                    <h3 className="text-sm font-semibold">Erziehungsberechtigte</h3>
                    <ul className="grid gap-1 text-sm">
                      {member.contact.guardians.map((guardian) => (
                        <li key={guardian.id} className="break-words">
                          <span className="font-medium">{guardian.name}</span>
                          {guardian.email && (
                            <>
                              {" · "}
                              <a
                                className="text-primary underline-offset-4 hover:underline"
                                href={`mailto:${guardian.email}`}
                              >
                                {guardian.email}
                              </a>
                            </>
                          )}
                          {guardian.phone && (
                            <>
                              {" · "}
                              <a
                                className="text-primary underline-offset-4 hover:underline"
                                href={phoneHref(guardian.phone)}
                              >
                                {guardian.phone}
                              </a>
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {member.customFields.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Weitere Angaben
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DescriptionList
                  items={member.customFields.map((field) => ({
                    label: field.label,
                    value: formatCustomValue(field.type, field.value) || null,
                  }))}
                />
              </CardContent>
            </Card>
          )}

          {/* Ohne Einträge nur für die, die eintragen dürfen – sonst stünde dort eine leere Karte. */}
          {(qualifications.items.length > 0 || qualifications.canManage) && (
            <QualificationCard memberId={id} memberName={name} info={qualifications} />
          )}

          {member.private && (
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Sensible Angaben
                </CardTitle>
                <CardDescription>Nur für berechtigte Personen sichtbar.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-6">
                <DescriptionList
                  items={[
                    { label: "Geburtsdatum", value: formatCalendarDate(member.private.birthDate) },
                    {
                      label: "Geschlecht",
                      value: member.private.gender ? GENDER_LABEL[member.private.gender] : null,
                    },
                    {
                      label: "Interne Notizen",
                      value: member.private.internalNotes ? (
                        <span className="whitespace-pre-wrap">{member.private.internalNotes}</span>
                      ) : null,
                    },
                  ]}
                />
                <div>
                  <h3 className="mb-2 text-sm font-medium">Einwilligungen</h3>
                  <ConsentPanel memberId={id} rows={consentRows} canEdit={member.can.consents} />
                </div>
              </CardContent>
            </Card>
          )}
          {attendance && attendance.total > 0 && (
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Anwesenheit
                </CardTitle>
                <CardDescription>
                  {ownPage
                    ? "So oft warst du bei Terminen, für die Anwesenheit erfasst wurde."
                    : "Erfasste Anwesenheit bei Terminen (Training, Probe, Versammlung)."}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-5">
                <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                  {[
                    { label: "Anwesend", value: String(attendance.present) },
                    { label: "Entschuldigt", value: String(attendance.excused) },
                    { label: "Gefehlt", value: String(attendance.absent) },
                    {
                      label: "Quote",
                      value: attendance.rate === null ? "–" : formatPercent(attendance.rate),
                    },
                  ].map((item) => (
                    <div key={item.label}>
                      <dt className="text-muted-foreground">{item.label}</dt>
                      <dd className="text-2xl font-semibold tabular-nums">{item.value}</dd>
                    </div>
                  ))}
                </dl>
                <div>
                  <h3 className="mb-1 text-sm font-medium">Zuletzt</h3>
                  <ol className="divide-y text-sm">
                    {attendance.recent.map((entry) => (
                      <li
                        key={entry.eventId}
                        className="flex items-baseline justify-between gap-3 py-2"
                      >
                        <span className="min-w-0">
                          {entry.linkable ? (
                            <Link
                              href={`/veranstaltungen/${entry.eventId}`}
                              className="font-medium underline-offset-4 hover:underline"
                            >
                              {entry.title}
                            </Link>
                          ) : (
                            <span className="font-medium">{entry.title}</span>
                          )}
                          <span className="block text-xs text-muted-foreground">
                            {formatDate(entry.startsAt)}
                          </span>
                        </span>
                        <span className="shrink-0 text-muted-foreground">
                          {ATTENDANCE_RESULT_LABEL[entry.status]}
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="grid content-start gap-6">
          {applicationFinance && (
            <Card>
              <CardHeader>
                <CardTitle role="heading" aria-level={2}>
                  Aus dem Beitrittsantrag
                </CardTitle>
                <CardDescription>
                  {applicationFinance.debit ? "Mandat liegt bereit" : "Angaben liegen bereit"} – die
                  Kasse legt sie an.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <DescriptionList
                  items={[
                    { label: "Beitragsart", value: applicationFinance.feeTypeName },
                    {
                      label: "Zahlweg",
                      value: applicationFinance.paymentMethod
                        ? applicationFinance.paymentMethod === "DIRECT_DEBIT"
                          ? "Lastschrift"
                          : "Überweisung"
                        : null,
                    },
                    {
                      label: "Konto",
                      value: applicationFinance.debit
                        ? `${applicationFinance.debit.accountHolder}, ${applicationFinance.debit.ibanMasked}`
                        : null,
                    },
                    {
                      label: "Mandat erteilt",
                      value: applicationFinance.debit?.consentAt
                        ? `${formatDateTime(applicationFinance.debit.consentAt)} Uhr (online im Antrag)`
                        : null,
                    },
                  ]}
                />
                {canFinance(ctx, "finance:manage") ? (
                  <div>
                    <ApplyApplicationFinanceButton
                      applicationId={applicationFinance.applicationId}
                    />
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Übernehmen kann, wer die Finanzen verwalten darf.
                  </p>
                )}
              </CardContent>
            </Card>
          )}
          {fee && (
            <MemberFeeCard
              memberId={id}
              memberName={name}
              info={fee}
              options={feeOptions}
              mandates={mandates}
            />
          )}
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Abteilungen
              </CardTitle>
            </CardHeader>
            <CardContent>
              {member.departments.length === 0 ? (
                <p className="text-sm text-muted-foreground">Keiner Abteilung zugeordnet.</p>
              ) : (
                <ul className="grid gap-1.5 text-sm">
                  {member.departments.map((department) => (
                    <li key={department.id} className="flex items-center justify-between gap-2">
                      {department.name}
                      {department.isLeader && <ToneBadge tone="info">Leitung</ToneBadge>}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Benutzerkonto
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm">
              {member.accountStatus === null ? (
                <p className="text-muted-foreground">Kein Benutzerkonto verknüpft.</p>
              ) : member.accountStatus === "ACTIVE" ? (
                <ToneBadge tone="success">Konto aktiv</ToneBadge>
              ) : (
                <ToneBadge tone="danger">Konto gesperrt</ToneBadge>
              )}
            </CardContent>
          </Card>
        </div>

        {member.private && (
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>
                Änderungsverlauf
              </CardTitle>
              <CardDescription>
                Wer hat wann etwas geändert? Sensible Werte werden nicht mitprotokolliert.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {history.length === 0 ? (
                <CompactEmpty
                  icon={<AREA_ICON.protokoll />}
                  accent="slate"
                  title="Noch keine Einträge"
                >
                  Sobald jemand die Angaben ändert, steht es hier – mit Datum und Namen.
                </CompactEmpty>
              ) : (
                <ol className="divide-y">
                  {history.map((entry) => {
                    const fields = entry.changes
                      ? Object.keys(entry.changes).map((key) => MEMBER_FIELD_LABEL[key] ?? key)
                      : [];
                    return (
                      <li
                        key={entry.id}
                        className="flex flex-col gap-0.5 py-3 text-sm sm:flex-row sm:items-baseline sm:justify-between"
                      >
                        <div>
                          <p className="font-medium">{entry.summary ?? entry.action}</p>
                          {fields.length > 0 && (
                            <p className="text-xs text-muted-foreground">
                              Geändert: {fields.join(", ")}
                            </p>
                          )}
                        </div>
                        <p className="text-xs whitespace-nowrap text-muted-foreground">
                          {formatDateTime(entry.createdAt)} Uhr · {entry.actorName}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </PageStack>
  );
}
