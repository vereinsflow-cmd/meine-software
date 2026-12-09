import type { Metadata } from "next";
import { AuthCard } from "@/components/shared/auth-card";
import { getUnsubscribePreview } from "@/server/messages/circular-unsubscribe";
import { UnsubscribeButton } from "@/modules/messages/components/unsubscribe-button";

export const metadata: Metadata = {
  title: "Rundschreiben abbestellen",
  robots: { index: false },
  referrer: "no-referrer",
};

/** Abmeldeseite aus der Rundschreiben-Mail (ADR-0031) – ohne Anmeldung, das Token im Link ist der Nachweis. */
export default async function UnsubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const preview = await getUnsubscribePreview(token);
  if (!preview)
    return (
      <AuthCard
        title="Link nicht mehr gültig"
        description="Dieser Abmeldelink ist ungültig. Bitte wende dich direkt an deinen Verein, wenn du keine Rundschreiben mehr per E-Mail bekommen möchtest."
      />
    );
  return (
    <AuthCard
      title="Keine Rundschreiben mehr per E-Mail"
      description={
        <>
          Rundschreiben von <strong>{preview.clubName}</strong> kommen dann nicht mehr per E-Mail.
          Wichtige Post schickt dir der Verein per Brief.
        </>
      }
    >
      <UnsubscribeButton token={token} done={preview.optedOut} />
    </AuthCard>
  );
}
