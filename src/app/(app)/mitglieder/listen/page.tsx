import type { Metadata } from "next";
import { CakeIcon, PhoneIcon, TagIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { BackLink } from "@/components/shared/back-link";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { LABEL_FORMATS, LABEL_FORMAT_KEYS } from "@/lib/address-labels";
import { MEMBER_STATUS_LABEL } from "@/lib/labels";
import { todayCalendarDate } from "@/lib/dates";
import { MemberStatus } from "@/generated/prisma/enums";
import { canPrintContactLists, monthName } from "@/modules/members/lists";
import { canSeeBirthdays, listDepartmentOptions } from "@/modules/members/service";
import { can } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Drucken & Exportieren" };

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

/**
 * „Drucken & Exportieren“ (ADR-0026): Auswahl für Telefonliste, Geburtstagsliste und Adressetiketten. Reine GET-Formulare –
 * ohne Skript bedienbar; die Listen öffnen als Druckansicht (Telefonliste zusätzlich als CSV).
 */
export default async function MemberListsPage() {
  const ctx = await requirePageContext();
  if (!can(ctx, "members:read")) return <NoAccess what="die Mitgliederlisten" />;
  const contact = canPrintContactLists(ctx);
  const birthdays = canSeeBirthdays(ctx);
  const departments = (await listDepartmentOptions(ctx, "members:read")).filter((d) => d.isActive);
  const thisMonth = todayCalendarDate().getUTCMonth() + 1;

  const departmentSelect = (id: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>Abteilung</Label>
      <NativeSelect id={id} name="abteilung" defaultValue="">
        <option value="">Ganzer Verein</option>
        {departments.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
  const statusSelect = (id: string) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>Status</Label>
      <NativeSelect id={id} name="status" defaultValue="">
        <option value="">Alle außer Ausgetretene</option>
        {Object.values(MemberStatus).map((status) => (
          <option key={status} value={status}>
            {MEMBER_STATUS_LABEL[status]}
          </option>
        ))}
      </NativeSelect>
    </div>
  );

  return (
    <PageStack>
      <BackLink href="/mitglieder">Alle Mitglieder</BackLink>
      <PageHeader
        title="Drucken & Exportieren"
        description="Listen für den Aushang, die Kabine oder den Briefversand. Es erscheinen nur Mitglieder, die du sehen darfst."
      />
      {!contact && !birthdays && (
        <p className="text-sm text-muted-foreground">
          Für diese Listen brauchst du das Recht, Kontaktdaten oder Geburtstage zu sehen.
        </p>
      )}
      <div className="grid max-w-4xl gap-6 md:grid-cols-2">
        {contact && (
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2} className="flex items-center gap-2">
                <PhoneIcon aria-hidden="true" className="size-4" /> Telefonliste
              </CardTitle>
              <CardDescription>Name, Telefon, E-Mail und Abteilungen.</CardDescription>
            </CardHeader>
            <CardContent>
              <form method="get" action="/mitglieder/listen/telefon" className="grid gap-3">
                {departmentSelect("telefon-abteilung")}
                {statusSelect("telefon-status")}
                <div>
                  <Button type="submit">Telefonliste öffnen</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
        {birthdays && (
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2} className="flex items-center gap-2">
                <CakeIcon aria-hidden="true" className="size-4" /> Geburtstagsliste
              </CardTitle>
              <CardDescription>
                Tag und Monat, ohne Geburtsjahr. Das Alter steht nur bei runden Geburtstagen.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form method="get" action="/mitglieder/listen/geburtstage" className="grid gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1.5">
                    <Label htmlFor="geburtstage-von">Von Monat</Label>
                    <NativeSelect id="geburtstage-von" name="von" defaultValue={String(thisMonth)}>
                      {MONTHS.map((m) => (
                        <option key={m} value={m}>
                          {monthName(m)}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="geburtstage-bis">Bis Monat</Label>
                    <NativeSelect id="geburtstage-bis" name="bis" defaultValue={String(thisMonth)}>
                      {MONTHS.map((m) => (
                        <option key={m} value={m}>
                          {monthName(m)}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
                {departmentSelect("geburtstage-abteilung")}
                <div>
                  <Button type="submit">Geburtstagsliste öffnen</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
        {contact && (
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2} className="flex items-center gap-2">
                <TagIcon aria-hidden="true" className="size-4" /> Adressetiketten
              </CardTitle>
              <CardDescription>
                Anschriften für Briefe, auf A4-Etikettenbögen. Wer keine vollständige Anschrift hat,
                steht darunter.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form method="get" action="/mitglieder/listen/etiketten" className="grid gap-3">
                {departmentSelect("etiketten-abteilung")}
                {statusSelect("etiketten-status")}
                <div className="grid gap-1.5">
                  <Label htmlFor="etiketten-format">Etikettenbogen</Label>
                  <NativeSelect id="etiketten-format" name="format" defaultValue="3x8">
                    {LABEL_FORMAT_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {LABEL_FORMATS[key].label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div>
                  <Button type="submit">Etiketten öffnen</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </PageStack>
  );
}
