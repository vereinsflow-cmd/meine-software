import { berlinParts, formatDate } from "@/lib/dates";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import { conflict } from "@/server/errors";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance } from "./access";
import {
  parsePurgeCounts,
  purgeSummary,
  retentionHoldSchema,
  retentionYears,
  type RetentionYearRow,
} from "./retention-rules";

/**
 * Aufbewahrung auf der Seite „Abschluss“ (Etappe 22, docs/adr/0022-aufbewahrung.md): bis wann jedes Jahr des Kassenbuchs
 * aufbewahrt wird, was schon bereinigt ist, und das Anhalten (Betriebsprüfung, Rechtsstreit – § 147 Abs. 3 Satz 5 AO).
 * Bereinigt wird von der Aufbewahrungsroutine (Hintergrundjob, src/server/jobs/finance-retention.ts), nicht hier.
 */

export interface RetentionOverview {
  hold: { since: Date; reason: string; by: string | null } | null;
  years: RetentionYearRow[];
  /** Die letzten Bereinigungen, neueste zuerst. */
  purges: { id: string; year: number; purgedAt: Date; ledger: boolean; summary: string }[];
}

const berlinYear = (value: Date) => berlinParts(value).year;

export async function getRetentionOverview(ctx: TenantContext): Promise<RetentionOverview | null> {
  assertFinance(ctx, "finance:read");
  const settings = await ctx.db.financeSettings.findFirst({
    select: {
      ledgerStartDate: true,
      retentionHoldSince: true,
      retentionHoldReason: true,
      retentionHoldById: true,
    },
  });
  if (!settings) return null;
  const [entries, closes, cashCounts, purges, holder] = await Promise.all([
    ctx.db.ledgerEntry.groupBy({ by: ["year"], _max: { recordedAt: true } }),
    ctx.db.financePeriodClose.findMany({ select: { closedThrough: true, closedAt: true } }),
    ctx.db.cashCount.findMany({ select: { countedOn: true, countedAt: true } }),
    ctx.db.financePurge.findMany({
      orderBy: [{ purgedAt: "desc" }, { year: "desc" }],
      take: 60,
      select: { id: true, year: true, purgedAt: true, counts: true },
    }),
    settings.retentionHoldById
      ? ctx.db.clubMembership.findFirst({
          where: { userId: settings.retentionHoldById },
          select: { user: { select: { firstName: true, lastName: true } } },
        })
      : null,
  ]);

  // Je Jahr des Kassenbuchs: das späteste Jahr, in dem dafür noch etwas geschah (Eintragung, Abschluss, Kassensturz).
  const lastActivity = new Map<number, number>();
  const note = (year: number, activity: number) =>
    lastActivity.set(year, Math.max(lastActivity.get(year) ?? year, activity));
  for (const group of entries)
    note(group.year, group._max.recordedAt ? berlinYear(group._max.recordedAt) : group.year);
  for (const close of closes)
    note(close.closedThrough.getUTCFullYear(), berlinYear(close.closedAt));
  for (const count of cashCounts)
    note(count.countedOn.getUTCFullYear(), berlinYear(count.countedAt));

  const parsed = purges.map((purge) => ({ ...purge, counts: parsePurgeCounts(purge.counts) }));
  const purgedAt = new Map<number, Date>();
  for (const purge of parsed)
    if (purge.counts.ledger && !purgedAt.has(purge.year)) purgedAt.set(purge.year, purge.purgedAt);

  const currentYear = berlinYear(new Date());
  const firstYear = Math.min(
    settings.ledgerStartDate.getUTCFullYear(),
    ...lastActivity.keys(),
    ...purgedAt.keys(),
  );
  return {
    hold:
      settings.retentionHoldSince && settings.retentionHoldReason
        ? {
            since: settings.retentionHoldSince,
            reason: settings.retentionHoldReason,
            by: holder ? `${holder.user.firstName} ${holder.user.lastName}` : null,
          }
        : null,
    years: retentionYears({
      firstYear: Math.min(firstYear, currentYear),
      currentYear,
      lastActivity,
      purgedAt,
      held: settings.retentionHoldSince !== null,
    }),
    purges: parsed.slice(0, 10).map((purge) => ({
      id: purge.id,
      year: purge.year,
      purgedAt: purge.purgedAt,
      ledger: purge.counts.ledger,
      summary: purgeSummary(purge.counts),
    })),
  };
}

/** Bereinigen anhalten: Solange es angehalten ist, bleibt alles aus den Finanzen – auch nach Ablauf der Frist. */
export async function holdRetention(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(retentionHoldSchema, input);
  await ctx.db.$transaction(async (tx) => {
    const settings = await tx.financeSettings.findFirst({
      select: { retentionHoldSince: true },
    });
    if (!settings) throw conflict("Bitte richte zuerst das Kassenbuch ein.");
    if (settings.retentionHoldSince) throw conflict("Das Bereinigen ist schon angehalten.");
    await tx.financeSettings.update({
      where: { clubId: ctx.clubId },
      data: {
        retentionHoldSince: new Date(),
        retentionHoldReason: data.reason,
        retentionHoldById: ctx.userId,
        updatedById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.retention_hold",
      entityType: "FinanceSettings",
      entityId: ctx.clubId,
      summary: `Bereinigen nach Ablauf der Aufbewahrungsfrist angehalten: ${data.reason}`,
    });
  });
}

/** Bereinigen fortsetzen: Was seine Frist hinter sich hat, bereinigt die Aufbewahrungsroutine bei ihrem nächsten Lauf. */
export async function resumeRetention(ctx: TenantContext): Promise<void> {
  assertFinance(ctx, "finance:manage");
  await ctx.db.$transaction(async (tx) => {
    const settings = await tx.financeSettings.findFirst({
      select: { retentionHoldSince: true, retentionHoldReason: true },
    });
    if (!settings?.retentionHoldSince) throw conflict("Das Bereinigen ist nicht angehalten.");
    await tx.financeSettings.update({
      where: { clubId: ctx.clubId },
      data: {
        retentionHoldSince: null,
        retentionHoldReason: null,
        retentionHoldById: null,
        updatedById: ctx.userId,
      },
    });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.retention_resumed",
      entityType: "FinanceSettings",
      entityId: ctx.clubId,
      summary: `Bereinigen fortgesetzt (angehalten seit ${formatDate(settings.retentionHoldSince)}: ${
        settings.retentionHoldReason ?? "ohne Grund"
      })`,
    });
  });
}
