import type { ConsentType, CustomFieldType, Gender, MemberStatus } from "@/generated/prisma/enums";

export interface MemberDepartmentRef {
  id: string;
  name: string;
  isLeader: boolean;
}

/** Zeile der Mitgliederliste. Kontaktdaten sind nur gefüllt, wenn die Rolle sie für dieses Mitglied sehen darf. */
export interface MemberListItem {
  id: string;
  memberNumber: string | null;
  firstName: string;
  lastName: string;
  status: MemberStatus;
  clubFunction: string | null;
  joinedAt: Date | null;
  archivedAt: Date | null;
  deletedAt: Date | null;
  hasAccount: boolean;
  departments: MemberDepartmentRef[];
  email: string | null;
  phone: string | null;
}

export interface ConsentState {
  type: ConsentType;
  granted: boolean;
  recordedAt: Date;
  source: string | null;
}

export interface MemberDetail extends MemberListItem {
  leftAt: Date | null;
  accountStatus: "ACTIVE" | "SUSPENDED" | null;
  /** Nur bei Berechtigung `members:read_contact`. */
  contact: {
    street: string | null;
    postalCode: string | null;
    city: string | null;
    country: string | null;
    /** Erziehungsberechtigte (ADR-0030) – nur Kontaktdaten, kein Zugang. */
    guardians: { id: string; name: string; email: string | null; phone: string | null }[];
    /** Rundschreiben per E-Mail abbestellt seit (ADR-0031); leer = erwünscht. */
    circularEmailOptOutAt: Date | null;
  } | null;
  /** Nur bei Berechtigung `members:read_private`. */
  private: {
    birthDate: Date | null;
    gender: Gender | null;
    internalNotes: string | null;
    consents: ConsentState[];
  } | null;
  /** Vereinseigene Felder (aktive) mit gespeichertem Wert. */
  customFields: { id: string; label: string; type: CustomFieldType; value: string | null }[];
  /** Was der aktuelle Benutzer mit DIESEM Mitglied tun darf (für die Anzeige der Schaltflächen; der Server prüft erneut). */
  can: { update: boolean; archive: boolean; delete: boolean; consents: boolean };
}

export type MemberView = "active" | "archived" | "trash";
export const MEMBER_SORT_FIELDS = ["name", "joinedAt", "status", "memberNumber"] as const;
export type MemberSortField = (typeof MEMBER_SORT_FIELDS)[number];
