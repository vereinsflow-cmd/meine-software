import { formatDate, formatEuroFromCents } from "@/lib/dates";
import { parseEuroToCents } from "@/lib/money";
import { parseInput } from "@/server/action";
import { recordAudit } from "@/server/audit/audit";
import type { TenantDb } from "@/server/db/tenant";
import { badRequest, notFound, validationFailed } from "@/server/errors";
import { auditActor, type TenantContext } from "@/server/tenancy/context-core";
import { assertFinance, canFinance } from "./access";
import { budgetIdSchema, budgetSchema, potStatus, type PotStatus } from "./budget-status";
import { countsAsIncome } from "./ledger";

/**
 * Töpfe (Etappe 19, docs/adr/0020-toepfe.md): Plan für die Ausgaben einer Abteilung in einem Geschäftsjahr bzw. einer
 * Veranstaltung, verbraucht durch die Buchungen mit ihr (Storno zählt dorthin, wohin das Original gehörte – wie in
 * Übersicht und Kassenbericht). Ein Topf sperrt nichts; überschritten wird er angezeigt und unter „Das steht an“ gemeldet.
 * Ansehen mit `finance:read`, festlegen und entfernen mit `finance:manage`.
 */

export interface PotRow {
  /** „a:<Abteilung>“ bzw. „v:<Veranstaltung>“ */
  target: string;
  name: string;
  /** Veranstaltung: Beginn. */
  startsAt: Date | null;
  budget: { id: string; amountCents: number; includeIncome: boolean; note: string | null } | null;
  expenseCents: number;
  incomeCents: number;
  status: PotStatus;
}

export interface PotsPage {
  year: number;
  canManage: boolean;
  departments: PotRow[];
  events: PotRow[];
  /** Veranstaltungen des Jahres ohne Topf (für „Topf für eine Veranstaltung“). */
  eventOptions: { value: string; label: string }[];
}

type Sums = Map<string, { expenseCents: number; incomeCents: number }>;

function addLine(
  sums: Sums,
  key: string,
  line: { amountCents: number; entry: { kind: string }; category: { direction: string } },
) {
  const entry = sums.get(key) ?? { expenseCents: 0, incomeCents: 0 };
  if (countsAsIncome(line)) entry.incomeCents += line.amountCents;
  else entry.expenseCents -= line.amountCents;
  sums.set(key, entry);
}

const lineSelect = {
  amountCents: true,
  departmentId: true,
  eventId: true,
  entry: { select: { kind: true } },
  category: { select: { direction: true } },
} as const;

/** Einnahmen und Ausgaben je Abteilung (im Jahr) und je Veranstaltung (alle Buchungen). */
async function potSums(
  db: TenantDb,
  year: number,
  eventIds: string[],
): Promise<{ departments: Sums; events: Sums }> {
  const [departmentLines, eventLines] = await Promise.all([
    db.ledgerLine.findMany({
      where: {
        bookingDate: { gte: new Date(Date.UTC(year, 0, 1)), lte: new Date(Date.UTC(year, 11, 31)) },
        sphere: { not: "NEUTRAL" },
        departmentId: { not: null },
      },
      select: lineSelect,
    }),
    eventIds.length > 0
      ? db.ledgerLine.findMany({
          where: { eventId: { in: eventIds }, sphere: { not: "NEUTRAL" } },
          select: lineSelect,
        })
      : Promise.resolve([]),
  ]);
  const departments: Sums = new Map();
  const events: Sums = new Map();
  for (const line of departmentLines) addLine(departments, line.departmentId!, line);
  for (const line of eventLines) addLine(events, line.eventId!, line);
  return { departments, events };
}

function yearRange(year: number) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100)
    throw badRequest("Bitte wähle ein gültiges Jahr.");
  return { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) };
}

/** Seite „Töpfe“: alle Abteilungen (aktive und solche mit Topf oder Buchungen) und die Veranstaltungen des Jahres. */
export async function getPotsPage(ctx: TenantContext, year: number): Promise<PotsPage> {
  assertFinance(ctx, "finance:read");
  const range = yearRange(year);
  const [departments, events, budgets] = await Promise.all([
    ctx.db.department.findMany({
      select: { id: true, name: true, isActive: true },
      orderBy: { name: "asc" },
    }),
    ctx.db.event.findMany({
      where: { deletedAt: null, startsAt: range },
      select: { id: true, title: true, startsAt: true, cancelledAt: true },
      orderBy: [{ startsAt: "asc" }, { title: "asc" }],
    }),
    ctx.db.financeBudget.findMany({
      where: { OR: [{ year }, { event: { startsAt: range } }] },
      select: {
        id: true,
        departmentId: true,
        eventId: true,
        amountCents: true,
        includeIncome: true,
        note: true,
      },
    }),
  ]);
  const sums = await potSums(
    ctx.db,
    year,
    events.map((e) => e.id),
  );
  const budgetOf = (key: "departmentId" | "eventId", id: string) => {
    const budget = budgets.find((b) => b[key] === id);
    return budget
      ? {
          id: budget.id,
          amountCents: budget.amountCents,
          includeIncome: budget.includeIncome,
          note: budget.note,
        }
      : null;
  };
  const row = (
    target: string,
    name: string,
    startsAt: Date | null,
    budget: PotRow["budget"],
    figures: { expenseCents: number; incomeCents: number } | undefined,
  ): PotRow => {
    const expenseCents = figures?.expenseCents ?? 0;
    const incomeCents = figures?.incomeCents ?? 0;
    return {
      target,
      name,
      startsAt,
      budget,
      expenseCents,
      incomeCents,
      status: potStatus({
        budgetCents: budget?.amountCents ?? null,
        includeIncome: budget?.includeIncome ?? false,
        expenseCents,
        incomeCents,
      }),
    };
  };
  // Aktive Abteilungen immer, frühere nur mit Topf oder Buchungen im Jahr.
  const departmentRows = departments
    .map((d) => ({
      active: d.isActive,
      row: row(
        `a:${d.id}`,
        d.name,
        null,
        budgetOf("departmentId", d.id),
        sums.departments.get(d.id),
      ),
    }))
    .filter(
      ({ active, row: r }) =>
        active || r.budget !== null || r.expenseCents !== 0 || r.incomeCents !== 0,
    )
    .map(({ row: r }) => r);
  const eventRows = events
    .map((e) =>
      row(`v:${e.id}`, e.title, e.startsAt, budgetOf("eventId", e.id), sums.events.get(e.id)),
    )
    .filter((r) => r.budget !== null || r.expenseCents !== 0 || r.incomeCents !== 0);
  const withBudget = new Set(budgets.map((b) => b.eventId).filter(Boolean));
  return {
    year,
    canManage: canFinance(ctx, "finance:manage"),
    departments: departmentRows,
    events: eventRows,
    eventOptions: events
      .filter((e) => !withBudget.has(e.id) && !e.cancelledAt)
      .map((e) => ({
        value: `v:${e.id}`,
        label: `${e.title} (${formatDate(e.startsAt)})`,
      })),
  };
}

/**
 * Töpfe der Veranstaltungen eines Jahres, die fast leer oder überschritten sind (für „Das steht an“ – die Abteilungen rechnet
 * die Übersicht schon selbst). Ohne Topf keine Abfrage der Buchungen.
 */
export async function eventPotAlerts(
  ctx: TenantContext,
  year: number,
): Promise<{ target: string; name: string; status: PotStatus }[]> {
  assertFinance(ctx, "finance:read");
  const budgets = await ctx.db.financeBudget.findMany({
    where: { event: { startsAt: yearRange(year), deletedAt: null } },
    select: {
      eventId: true,
      amountCents: true,
      includeIncome: true,
      event: { select: { title: true } },
    },
  });
  if (budgets.length === 0) return [];
  const { events } = await potSums(
    ctx.db,
    year,
    budgets.map((b) => b.eventId!),
  );
  return budgets
    .map((b) => {
      const sums = events.get(b.eventId!) ?? { expenseCents: 0, incomeCents: 0 };
      return {
        target: `v:${b.eventId}`,
        name: b.event!.title,
        status: potStatus({
          budgetCents: b.amountCents,
          includeIncome: b.includeIncome,
          ...sums,
        }),
      };
    })
    .filter((p) => p.status.state === "WARN" || p.status.state === "OVER");
}

/** Topf festlegen oder ändern (Abteilung je Jahr, Veranstaltung einmal). Protokolliert mit altem und neuem Betrag. */
export async function setBudget(ctx: TenantContext, input: unknown): Promise<{ id: string }> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(budgetSchema, input);
  const amountCents = parseEuroToCents(data.amount)!;
  const year = Number(data.year);
  const [kind, targetId] = [data.target.slice(0, 1), data.target.slice(2)];
  const note = data.note === "" ? null : data.note;
  return ctx.db.$transaction(async (tx) => {
    let name: string;
    let where: { departmentId: string; year: number } | { eventId: string };
    if (kind === "a") {
      yearRange(year);
      const department = await tx.department.findFirst({
        where: { id: targetId },
        select: { name: true },
      });
      if (!department) throw validationFailed({ target: ["Bitte wähle eine Abteilung."] });
      name = `${department.name} ${year}`;
      where = { departmentId: targetId, year };
    } else {
      const event = await tx.event.findFirst({
        where: { id: targetId, deletedAt: null },
        select: { title: true },
      });
      if (!event) throw validationFailed({ target: ["Bitte wähle eine Veranstaltung."] });
      name = event.title;
      where = { eventId: targetId };
    }
    const existing = await tx.financeBudget.findFirst({
      where,
      select: { id: true, amountCents: true },
    });
    const saved = existing
      ? await tx.financeBudget.update({
          where: { id: existing.id },
          data: { amountCents, includeIncome: data.includeIncome, note, updatedById: ctx.userId },
          select: { id: true },
        })
      : await tx.financeBudget.create({
          data: {
            clubId: ctx.clubId,
            ...(kind === "a" ? { departmentId: targetId, year } : { eventId: targetId }),
            amountCents,
            includeIncome: data.includeIncome,
            note,
            createdById: ctx.userId,
          },
          select: { id: true },
        });
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.budget_set",
      entityType: "FinanceBudget",
      entityId: saved.id,
      summary: `Topf ${name}: ${formatEuroFromCents(amountCents)}${existing ? ` (vorher ${formatEuroFromCents(existing.amountCents)})` : ""}${data.includeIncome ? ", Einnahmen füllen auf" : ""}`,
    });
    return saved;
  });
}

export async function removeBudget(ctx: TenantContext, input: unknown): Promise<void> {
  assertFinance(ctx, "finance:manage");
  const data = parseInput(budgetIdSchema, input);
  await ctx.db.$transaction(async (tx) => {
    const budget = await tx.financeBudget.findFirst({
      where: { id: data.id },
      select: {
        id: true,
        year: true,
        amountCents: true,
        department: { select: { name: true } },
        event: { select: { title: true } },
      },
    });
    if (!budget) throw notFound("Der Topf");
    await tx.financeBudget.delete({ where: { id: budget.id } });
    const name = budget.department
      ? `${budget.department.name} ${budget.year}`
      : (budget.event?.title ?? "");
    await recordAudit(tx, auditActor(ctx), {
      action: "finance.budget_removed",
      entityType: "FinanceBudget",
      entityId: budget.id,
      summary: `Topf ${name} entfernt (war ${formatEuroFromCents(budget.amountCents)})`,
    });
  });
}
