import { z } from "zod";
import { formatEuroFromCents, todayCalendarDate } from "@/lib/dates";
import { trimmedIdString as id } from "@/lib/id-schema";
import { buildGiroCode } from "@/lib/girocode";
import { parseEuroToCents } from "@/lib/money";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import type { TenantDb, TenantTx } from "@/server/db/tenant";
import { conflict, notFound } from "@/server/errors";
import { env } from "@/server/env";
import { sendMailDeferred } from "@/server/mail";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance, canFinance } from "@/modules/finance/access";
import { LONG_TX, nextNumbers, systemCategoryId } from "@/modules/finance/ledger";
import { creditorIban } from "@/modules/sepa/service";
import { lockCharges } from "./ledger-hooks";
import { REMINDER_LEVEL_LABEL, reminderText } from "./reminder-text";
import { chargeNumber } from "./run";
import { reminderSettingsSchema as settingsSchema } from "./reminders-schemas";

/**
 * Erinnerungen und Mahnungen (Etappe 14, docs/adr/0017-erinnerungen.md): Wer ist dran (überfällig seit X Tagen, letzte
 * Erinnerung Y Tage her, nicht gerade im Lastschrift-Einzug), je Zahler eine Nachricht mit allen seinen überfälligen
 * Beiträgen – per E-Mail oder als Brief zum Drucken. Drei Stufen; ab der Mahnung auf Wunsch eine Mahngebühr (eigener
 * Beitrag). Und: Ausbuchen, wenn ein Beitrag nicht mehr zu bekommen ist.
 */

type Db = TenantDb | TenantTx;
const DAY_MS = 86_400_000;

export interface ReminderSettings {
  afterDays: number;
  intervalDays: number;
  dunningFeeCents: number;
}

export interface DuePayer {
  payerMemberId: string;
  payerName: string;
  /** Gibt es eine E-Mail-Adresse (sonst geht die Erinnerung als Brief)? Das sieht jeder Finanz-Leser. */
  hasEmail: boolean;
  /** E-Mail und Anschrift des Zahlers – nur mit `finance:manage` gefüllt (zum Verschicken), sonst leer. */
  email: string | null;
  address: { street: string | null; postalCode: string | null; city: string | null };
  /** Stufe der nächsten Nachricht (höchste der Beiträge). */
  level: number;
  charges: {
    id: string;
    number: string;
    title: string;
    dueDate: Date;
    openCents: number;
    /** Stufe nach dieser Nachricht. */
    nextLevel: number;
  }[];
  totalCents: number;
}

async function settingsOf(db: Db): Promise<ReminderSettings | null> {
  const row = await db.financeSettings.findFirst({
    select: { reminderAfterDays: true, reminderIntervalDays: true, dunningFeeCents: true },
  });
  return (
    row && {
      afterDays: row.reminderAfterDays,
      intervalDays: row.reminderIntervalDays,
      dunningFeeCents: row.dunningFeeCents,
    }
  );
}

async function computeDue(db: Db, settings: ReminderSettings): Promise<DuePayer[]> {
  const today = todayCalendarDate();
  const overdueBefore = new Date(today.getTime() - settings.afterDays * DAY_MS);
  const remindedBefore = new Date(today.getTime() - (settings.intervalDays - 1) * DAY_MS);
  const charges = await db.charge.findMany({
    where: {
      status: "OPEN",
      dueDate: { lte: overdueBefore },
      reminderLevel: { lt: 3 },
      OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: remindedBefore } }],
      directDebits: { none: { status: "PENDING" } },
      // Gelöschte oder anonymisierte Zahler sind nicht mehr erreichbar – bleibt nur Ausbuchen.
      payer: { deletedAt: null, anonymizedAt: null },
    },
    orderBy: [{ payerName: "asc" }, { dueDate: "asc" }, { number: "asc" }],
    select: {
      id: true,
      year: true,
      number: true,
      title: true,
      dueDate: true,
      amountCents: true,
      paidCents: true,
      writtenOffCents: true,
      reminderLevel: true,
      payerMemberId: true,
      payerName: true,
      payer: { select: { email: true, street: true, postalCode: true, city: true } },
    },
  });
  const byPayer = new Map<string, DuePayer>();
  for (const charge of charges) {
    const open = charge.amountCents - charge.paidCents - charge.writtenOffCents;
    if (open <= 0) continue;
    const payer =
      byPayer.get(charge.payerMemberId) ??
      ({
        payerMemberId: charge.payerMemberId,
        payerName: charge.payerName,
        hasEmail: Boolean(charge.payer.email),
        email: charge.payer.email,
        address: {
          street: charge.payer.street,
          postalCode: charge.payer.postalCode,
          city: charge.payer.city,
        },
        level: 1,
        charges: [],
        totalCents: 0,
      } satisfies DuePayer);
    const nextLevel = Math.min(3, charge.reminderLevel + 1);
    payer.charges.push({
      id: charge.id,
      number: chargeNumber(charge.year, charge.number),
      title: charge.title,
      dueDate: charge.dueDate,
      openCents: open,
      nextLevel,
    });
    payer.level = Math.max(payer.level, nextLevel);
    payer.totalCents += open;
    byPayer.set(charge.payerMemberId, payer);
  }
  return [...byPayer.values()];
}

/** Wer gerade eine Erinnerung bekäme – für die Seite „Erinnerungen“ und „Das steht an“. */
export async function dueReminders(
  ctx: TenantContext,
): Promise<{ settings: ReminderSettings; payers: DuePayer[] } | null> {
  assertFinance(ctx, "finance:read");
  const settings = await settingsOf(ctx.db);
  if (!settings) return null;
  const payers = await computeDue(ctx.db, settings);
  // Kontaktdaten braucht nur, wer Erinnerungen verschickt. Ein Nur-Leser (z. B. der Kassenprüfer) sieht, wer dran ist
  // und ob es per E-Mail oder Brief ginge – aber weder die Adresse noch die Anschrift.
  if (canFinance(ctx, "finance:manage")) return { settings, payers };
  return {
    settings,
    payers: payers.map((payer) => ({
      ...payer,
      email: null,
      address: { street: null, postalCode: null, city: null },
    })),
  };
}

const sendSchema = z.object({
  channel: z.enum(["EMAIL", "LETTER"]),
  /** Nur diese Zahler (leer = alle, die dran sind). */
  payerMemberIds: z.array(id).max(5_000).optional(),
});

/**
 * Erinnerungen verschicken (E-Mail) bzw. als per Brief verschickt vermerken. Je Zahler eine Nachricht; die Beiträge
 * steigen eine Stufe; ab Stufe 2 mit Mahngebühr, falls eingestellt. Per E-Mail nur an Zahler mit Adresse – die übrigen
 * stehen in der Antwort (für den Brief).
 */
export async function sendReminders(
  ctx: TenantContext,
  input: unknown,
): Promise<{ sent: number; withoutEmail: string[] }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(sendSchema, input);
  return ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    const settings = await settingsOf(tx);
    if (!settings) throw conflict("Bitte richte zuerst das Kassenbuch ein.");
    const wanted = data.payerMemberIds ? new Set(data.payerMemberIds) : null;
    const payers = (await computeDue(tx, settings)).filter(
      (p) => !wanted || wanted.has(p.payerMemberId),
    );
    if (payers.length === 0) throw conflict("Gerade ist niemand mit einer Erinnerung dran.");
    const [iban, club] = await Promise.all([
      creditorIban(tx, ctx.clubId),
      tx.financeSettings.findFirst({ select: { sepaCreditorName: true } }),
    ]);
    const clubName =
      club?.sepaCreditorName ??
      (await tx.club.findFirst({ select: { name: true } }))?.name ??
      "Ihr Verein";
    const today = todayCalendarDate();
    const deadline = new Date(today.getTime() + 14 * DAY_MS);
    let sent = 0;
    const withoutEmail: string[] = [];
    for (const payer of payers) {
      if (data.channel === "EMAIL" && !payer.email) {
        withoutEmail.push(payer.payerName);
        continue;
      }
      let feeChargeId: string | null = null;
      let feeNumber: string | null = null;
      if (payer.level >= 2 && settings.dunningFeeCents > 0) {
        const year = today.getUTCFullYear();
        const [number] = await nextNumbers(tx, ctx.clubId, "CHARGE", year);
        feeNumber = chargeNumber(year, number!);
        const created = await tx.charge.create({
          data: {
            clubId: ctx.clubId,
            year,
            number: number!,
            kind: "MANUAL",
            title: `Mahngebühr (${REMINDER_LEVEL_LABEL[payer.level]})`,
            memberId: payer.payerMemberId,
            payerMemberId: payer.payerMemberId,
            dueDate: deadline,
            amountCents: settings.dunningFeeCents,
            paymentMethod: "TRANSFER",
            calculation: { dunningFor: payer.charges.map((c) => c.number), level: payer.level },
            explanation: `Mahngebühr zu ${payer.charges.map((c) => c.number).join(", ")}`.slice(
              0,
              2_000,
            ),
            debtorName: payer.payerName,
            payerName: payer.payerName,
            // Die Gebühr selbst wird nicht wieder gemahnt.
            reminderLevel: 3,
            createdById: ctx.userId,
          },
          select: { id: true },
        });
        await tx.chargeLine.create({
          data: {
            clubId: ctx.clubId,
            chargeId: created.id,
            position: 0,
            amountCents: settings.dunningFeeCents,
            categoryId: await systemCategoryId(tx, "OTHER_INCOME"),
            text: `Mahngebühr (${REMINDER_LEVEL_LABEL[payer.level]})`,
          },
        });
        feeChargeId = created.id;
      }
      const now = new Date();
      for (const charge of payer.charges)
        await tx.charge.update({
          where: { id: charge.id },
          data: { reminderLevel: charge.nextLevel, lastReminderAt: now },
        });
      await tx.chargeReminder.createMany({
        data: payer.charges.map((charge) => ({
          clubId: ctx.clubId,
          chargeId: charge.id,
          payerMemberId: payer.payerMemberId,
          level: charge.nextLevel,
          channel: data.channel,
          deadline,
          feeChargeId,
          sentById: ctx.userId,
        })),
      });
      if (data.channel === "EMAIL" && payer.email) {
        const mail = reminderText({
          level: payer.level,
          payerName: payer.payerName,
          clubName,
          charges: payer.charges,
          feeCents: feeChargeId ? settings.dunningFeeCents : 0,
          feeNumber,
          deadline,
          iban,
          myFeesUrl: `${env.APP_URL}/mein-beitrag`,
        });
        await sendMailDeferred({ to: payer.email, subject: mail.subject, text: mail.text });
      }
      await recordAudit(tx, auditActor(ctx), {
        action: "finance.reminder_sent",
        entityType: "Member",
        entityId: payer.payerMemberId,
        summary: `${REMINDER_LEVEL_LABEL[payer.level]} an ${payer.payerName} (${data.channel === "EMAIL" ? "E-Mail" : "Brief"}): ${payer.charges.map((c) => c.number).join(", ")} – ${formatEuroFromCents(payer.totalCents)}${feeNumber ? `, Mahngebühr ${feeNumber}` : ""}`,
      });
      sent += 1;
    }
    return { sent, withoutEmail };
  }, LONG_TX);
}

/** Texte der Briefe für die Druckansicht (nichts wird gespeichert – vermerkt wird mit `sendReminders(channel LETTER)`). */
export async function reminderLetters(ctx: TenantContext, options: { all: boolean }) {
  assertFinance(ctx, "finance:manage");
  const due = await dueReminders(ctx);
  if (!due) return null;
  const iban = await ctx.db.$transaction(async (tx) => creditorIban(tx, ctx.clubId));
  const club = await ctx.db.financeSettings.findFirst({ select: { sepaCreditorName: true } });
  const clubName =
    club?.sepaCreditorName ?? (await ctx.db.club.findFirst({ select: { name: true } }))?.name ?? "";
  const deadline = new Date(todayCalendarDate().getTime() + 14 * DAY_MS);
  return due.payers
    .filter((payer) => options.all || !payer.email)
    .map((payer) => {
      const feeCents = payer.level >= 2 ? due.settings.dunningFeeCents : 0;
      // GiroCode über die offenen Beiträge plus Gebühr, Verwendungszweck wie im Brieftext.
      const giroCode = iban
        ? buildGiroCode({
            name: clubName,
            iban,
            amountCents: payer.totalCents + feeCents,
            reference: payer.charges.map((c) => c.number).join(", "),
          })
        : null;
      return {
        payer,
        totalCents: payer.totalCents + feeCents,
        giroCode,
        ...reminderText({
          level: payer.level,
          payerName: payer.payerName,
          clubName,
          charges: payer.charges,
          feeCents,
          // Den Beitrag der Gebühr (und seine Nummer) gibt es erst beim Vermerken.
          feeNumber: null,
          deadline,
          iban,
          // Den Hinweis auf den QR-Code nur, wenn es wirklich einen gibt (z. B. nicht bei ungültiger IBAN).
          scanHint: giroCode !== null,
        }),
      };
    });
}

export async function updateReminderSettings(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(settingsSchema, input);
  const fee = data.dunningFee ? parseEuroToCents(data.dunningFee)! : 0;
  await ctx.db.$transaction(async (tx) => {
    const settings = await tx.financeSettings.findFirst({ select: { id: true } });
    if (!settings) throw conflict("Bitte richte zuerst das Kassenbuch ein.");
    await tx.financeSettings.update({
      where: { clubId: ctx.clubId },
      data: {
        reminderAfterDays: Number(data.afterDays),
        reminderIntervalDays: Number(data.intervalDays),
        dunningFeeCents: fee,
        updatedById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.reminder_settings_updated",
      entityType: "FinanceSettings",
      entityId: ctx.clubId,
      summary: `Erinnerungen: nach ${data.afterDays} Tagen, dann alle ${data.intervalDays} Tage; Mahngebühr ${formatEuroFromCents(fee)}`,
    });
  });
}

/** Erinnerungen eines Beitrags (Seite des Beitrags). */
export async function listChargeReminders(ctx: TenantContext, chargeId: string) {
  assertFinance(ctx, "finance:read");
  return ctx.db.chargeReminder.findMany({
    where: { chargeId },
    orderBy: { sentAt: "asc" },
    select: { id: true, level: true, channel: true, deadline: true, sentAt: true },
  });
}

const writeOffSchema = z.object({
  id,
  reason: z.string().trim().min(2, "Bitte gib kurz den Grund an.").max(300),
});

/** Ausbuchen: Der offene Rest ist nicht mehr zu bekommen (Austritt ohne Zahlung, verstorben, Kleinbetrag …). Endgültig. */
export async function writeOffCharge(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(writeOffSchema, input);
  await ctx.db.$transaction(async (tx) => {
    await lockCharges(tx, ctx.clubId);
    const charge = await tx.charge.findFirst({
      where: { id: data.id },
      select: {
        id: true,
        year: true,
        number: true,
        status: true,
        amountCents: true,
        paidCents: true,
        writtenOffCents: true,
        debtorName: true,
        directDebits: { where: { status: "PENDING" }, select: { id: true } },
      },
    });
    if (!charge) throw notFound("Der Beitrag");
    if (charge.status !== "OPEN") throw conflict("Ausbuchen geht nur bei einem offenen Beitrag.");
    if (charge.directDebits.length > 0)
      throw conflict("Der Beitrag steckt in einem Lastschrift-Einzug – erst danach ausbuchen.");
    const rest = charge.amountCents - charge.paidCents - charge.writtenOffCents;
    await tx.charge.update({
      where: { id: charge.id },
      data: {
        status: "WRITTEN_OFF",
        writtenOffCents: charge.writtenOffCents + rest,
        writtenOffAt: new Date(),
        writtenOffReason: data.reason,
        writtenOffById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.charge_written_off",
      entityType: "Charge",
      entityId: charge.id,
      summary: `Beitrag ${chargeNumber(charge.year, charge.number)} (${charge.debtorName}) ausgebucht: ${formatEuroFromCents(rest)} – ${data.reason}`,
    });
  });
}
