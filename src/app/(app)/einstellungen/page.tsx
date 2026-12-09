import type { Metadata } from "next";
import Link from "next/link";
import { RocketIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NoAccess } from "@/components/shared/no-access";
import { PageHeader } from "@/components/shared/page-header";
import { PageStack } from "@/components/shared/page-section";
import { ClubLogoCard } from "@/modules/clubs/components/logo-card";
import { ClubSettingsForm } from "@/modules/clubs/components/settings-form";
import { getClubSettings } from "@/modules/clubs/service";
import { CustomFieldSettings } from "@/modules/members/components/custom-field-settings";
import { listCustomFieldsForSettings } from "@/modules/members/custom-fields";
import { ResignationSettingsForm } from "@/modules/members/components/resignation-forms";
import { SelfServiceSettingsForm } from "@/modules/members/components/change-request-forms";
import { getSelfServiceSettings } from "@/modules/members/change-requests";
import { getResignationSettings } from "@/modules/members/resignation";
import { JoinFormSettingsForm } from "@/modules/membership-applications/components/join-settings";
import { getJoinFormSettings } from "@/modules/membership-applications/service";
import { ChatRulesSettingsForm } from "@/modules/messages/components/chat-rules-settings";
import { getChatRules } from "@/modules/messages/reports";
import { can } from "@/server/permissions/policy";
import { requirePageContext } from "@/server/tenancy/context";

export const metadata: Metadata = { title: "Vereinseinstellungen" };

export default async function SettingsPage() {
  const ctx = await requirePageContext();
  if (!can(ctx, "club:update")) return <NoAccess what="die Vereinseinstellungen" />;
  const [settings, resignation, chatRules, customFields, selfService, joinForm] = await Promise.all(
    [
      getClubSettings(ctx),
      getResignationSettings(ctx),
      getChatRules(ctx),
      listCustomFieldsForSettings(ctx),
      getSelfServiceSettings(ctx),
      getJoinFormSettings(ctx),
    ],
  );

  return (
    <PageStack>
      <PageHeader
        title="Vereinseinstellungen"
        description={`Kürzel: ${settings.slug}`}
        actions={
          <Button asChild variant="outline">
            <Link href="/einrichtung">
              <RocketIcon /> Einrichtungs-Assistent
            </Link>
          </Button>
        }
      />
      {/* Höchstens 56 rem wie alle Formulare – auch die Logo-Karte, damit beide Karten gleich breit sind. */}
      <div className="grid max-w-4xl gap-6">
        {/* Eigenes Formular für das Logo (Datei-Upload), getrennt von den übrigen Vereinsdaten */}
        <ClubLogoCard clubId={ctx.clubId} clubName={settings.name} logo={settings.logo} />
        <ClubSettingsForm
          defaults={{
            name: settings.name,
            contactEmail: settings.contactEmail ?? "",
            phone: settings.phone ?? "",
            street: settings.street ?? "",
            postalCode: settings.postalCode ?? "",
            city: settings.city ?? "",
            website: settings.website ?? "",
            privacyContact: settings.privacyContact ?? "",
            leftMembersMonths: settings.retention.leftMembersMonths,
            trashDays: settings.retention.trashDays,
            auditMonths: settings.retention.auditMonths,
          }}
        />
        <CustomFieldSettings fields={customFields} />
        <JoinFormSettingsForm
          defaults={{
            addressRequired: joinForm.addressRequired,
            offerDirectDebit: joinForm.offerDirectDebit,
            notice: joinForm.notice ?? "",
            bylawsUrl: joinForm.bylawsUrl ?? "",
          }}
          directDebitReady={joinForm.directDebitReady}
        />
        <SelfServiceSettingsForm autoApplyContact={selfService.autoApplyContact} />
        <ResignationSettingsForm defaults={resignation} />
        <ChatRulesSettingsForm addition={chatRules.addition} />
      </div>
    </PageStack>
  );
}
