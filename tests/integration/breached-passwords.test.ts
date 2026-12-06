import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// E-Mails werden abgefangen statt versendet; so lassen sich Links (Tokens) aus dem Text lesen.
const mail = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; text: string }[] }));
vi.mock("@/server/mail", () => ({
  sendMailDeferred: async (message: { to: string; subject: string; text: string }) => {
    mail.sent.push(message);
  },
  sendMail: async (message: { to: string; subject: string; text: string }) => {
    mail.sent.push(message);
  },
}));

import { prisma } from "@/server/db/client";
import {
  BREACHED_PASSWORD_MESSAGE,
  passwordSha1,
  registerBreachedPasswordLookup,
} from "@/server/auth/breached-passwords";
import {
  acceptInvitationAsNewUser,
  getInvitationPreview,
  issueInvitation,
} from "@/server/auth/invitations";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import {
  changePassword,
  isPasswordResetTokenValid,
  requestPasswordReset,
  resetPassword,
} from "@/server/auth/service";
import { addUserToClub, createClub, createUser, unique } from "../helpers/factories";

/**
 * Die Prüfung gegen bekannte Datenlecks an allen Stellen, an denen jemand ein neues Passwort festlegt. Statt Have I Been
 * Pwned antwortet eine Attrappe: „geleakt“ ist hier nur LEAKED.
 */
const PASSWORD = "Korrektes-Pferd-Batterie-42";
const LEAKED = "Sonnenblume-Fahrrad-Kaffee-1";
const FRESH = "Neues-Sicheres-Passwort-77";

let ipCounter = 0;
let meta = { ip: "203.0.113.1", ipPrefix: "203.0.113.0" };

beforeEach(() => {
  mail.sent.length = 0;
  ipCounter += 1;
  meta = { ip: `198.51.100.${ipCounter}`, ipPrefix: "198.51.100.0" };
  registerBreachedPasswordLookup(async (hash) => (hash === passwordSha1(LEAKED) ? 3 : 0));
});

afterEach(() => {
  registerBreachedPasswordLookup(null);
  vi.restoreAllMocks();
});

const tokenFrom = (text: string, marker: "einladung/" | "token=") =>
  new RegExp(`${marker.replace("/", "\\/")}([A-Za-z0-9_-]+)`).exec(text)?.[1] ?? "";

const userWithPassword = async () => createUser({ passwordHash: await hashPassword(PASSWORD) });

const breached = { code: "VALIDATION", fieldErrors: { password: [BREACHED_PASSWORD_MESSAGE] } };

describe("Passwörter aus bekannten Datenlecks", () => {
  it("Passwort zurücksetzen: abgelehnt, der Link bleibt gültig; ein anderes Passwort klappt", async () => {
    const user = await userWithPassword();
    await requestPasswordReset(user.email, meta);
    const token = tokenFrom(mail.sent[0]!.text, "token=");

    await expect(resetPassword({ token, password: LEAKED }, meta)).rejects.toMatchObject(breached);
    expect(await isPasswordResetTokenValid(token)).toBe(true);

    await resetPassword({ token, password: FRESH }, meta);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await verifyPassword(stored.passwordHash, FRESH)).toBe(true);
  });

  it("Passwort ändern: abgelehnt, das bisherige Passwort bleibt", async () => {
    const user = await userWithPassword();

    await expect(
      changePassword({ userId: user.id, currentPassword: PASSWORD, newPassword: LEAKED }, meta),
    ).rejects.toMatchObject({
      code: "VALIDATION",
      fieldErrors: { newPassword: [BREACHED_PASSWORD_MESSAGE] },
    });
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await verifyPassword(stored.passwordHash, PASSWORD)).toBe(true);
  });

  it("Einladung annehmen: abgelehnt, die Einladung bleibt offen und es entsteht kein Konto", async () => {
    const club = await createClub("Leckverein");
    const admin = await addUserToClub(club, "CLUB_ADMIN", { firstName: "Anna", lastName: "Admin" });
    const email = `${unique("leck")}@example.test`;
    await issueInvitation({
      clubId: club.id,
      email,
      roleId: club.roleIds.MEMBER!,
      invitedByUserId: admin.user.id,
      inviterName: "Anna Admin",
    });
    const token = tokenFrom(mail.sent[0]!.text, "einladung/");

    await expect(
      acceptInvitationAsNewUser(
        { token, firstName: "Lena", lastName: "Leck", password: LEAKED },
        meta,
      ),
    ).rejects.toMatchObject(breached);
    expect(await getInvitationPreview(token)).not.toBeNull();
    expect(await prisma.user.count({ where: { email } })).toBe(0);
  });

  it("ist der Dienst gestört, gilt das Passwort ohne diese Prüfung (Warnung im Protokoll)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    registerBreachedPasswordLookup(async () => {
      throw new Error("Dienst nicht erreichbar");
    });
    const user = await userWithPassword();

    await changePassword({ userId: user.id, currentPassword: PASSWORD, newPassword: LEAKED }, meta);
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(await verifyPassword(stored.passwordHash, LEAKED)).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Dienst nicht erreichbar"));
  });
});
