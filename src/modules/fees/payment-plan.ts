/**
 * Zahlungen auf Beiträge verteilen (Etappe 8) – reine Funktionen für Browser (Vorschau im Fenster „Zahlung erfassen“) und
 * Server (dieselbe Rechnung beim Speichern). Alles in ganzen Cent.
 *
 * Reihenfolge: Erst wird – auf Wunsch – vorhandenes Guthaben verrechnet (älteste Zahlung zuerst), dann das neue Geld. Beide
 * gehen an die offenen Beiträge in der gegebenen Reihenfolge (der gewählte Beitrag zuerst, dann nach Fälligkeit). Was vom
 * neuen Geld übrig bleibt, wird Guthaben des Zahlers.
 */

export interface OpenChargeRef {
  id: string;
  /** Noch offen (Betrag minus bezahlt). */
  openCents: number;
}

export interface CreditRef {
  paymentId: string;
  /** Noch nicht zugeordneter Teil dieser Zahlung. */
  freeCents: number;
}

export interface PaymentPlan {
  /** Guthaben aus früheren Zahlungen → Beitrag. */
  fromCredit: { paymentId: string; chargeId: string; cents: number }[];
  /** Neues Geld → Beitrag. */
  fromPayment: { chargeId: string; cents: number }[];
  /** Neues Geld, das keinem Beitrag zugeordnet wird (wird Guthaben). */
  restCents: number;
  /** Verrechnetes Guthaben insgesamt. */
  creditUsedCents: number;
}

/** Verteilt `cents` der Reihe nach auf die offenen Beträge (verändert `open`). */
function fill(open: Map<string, number>, order: string[], cents: number) {
  const parts: { chargeId: string; cents: number }[] = [];
  let left = cents;
  for (const id of order) {
    if (left <= 0) break;
    const free = open.get(id) ?? 0;
    if (free <= 0) continue;
    const take = Math.min(free, left);
    parts.push({ chargeId: id, cents: take });
    open.set(id, free - take);
    left -= take;
  }
  return { parts, left };
}

/**
 * Plan einer Zahlung: `amountCents` neues Geld (0 = nur Guthaben verrechnen), `credits` das Guthaben des Zahlers (älteste
 * zuerst), `charges` seine offenen Beiträge in der Reihenfolge, in der sie bezahlt werden.
 */
export function planPayment(input: {
  charges: OpenChargeRef[];
  credits: CreditRef[];
  useCredit: boolean;
  amountCents: number;
}): PaymentPlan {
  const order = input.charges.map((c) => c.id);
  const open = new Map(input.charges.map((c) => [c.id, Math.max(0, c.openCents)]));
  const fromCredit: PaymentPlan["fromCredit"] = [];
  if (input.useCredit) {
    for (const credit of input.credits) {
      if (credit.freeCents <= 0) continue;
      const { parts } = fill(open, order, credit.freeCents);
      fromCredit.push(...parts.map((p) => ({ paymentId: credit.paymentId, ...p })));
    }
  }
  const { parts, left } = fill(open, order, Math.max(0, input.amountCents));
  return {
    fromCredit,
    fromPayment: parts,
    restCents: left,
    creditUsedCents: fromCredit.reduce((sum, p) => sum + p.cents, 0),
  };
}

/** Eine Zeile eines Beitrags (Kategorie und Abteilung für das Kassenbuch). */
export interface ChargeLineRef {
  categoryId: string;
  departmentId: string | null;
  amountCents: number;
}

export interface LinePart {
  categoryId: string;
  departmentId: string | null;
  cents: number;
}

/**
 * Die Zeilen eines Beitrags je Kategorie und Abteilung zusammengefasst, in der Reihenfolge der Zeilen – alle positiv und
 * zusammen genau der Betrag. Eine Ermäßigung in einer eigenen Kategorie (selten: meist trägt sie die Kategorie der
 * Beitragsart) mindert die größte Gruppe.
 */
export function chargeGroups(lines: ChargeLineRef[]): LinePart[] {
  const groups = new Map<string, LinePart>();
  for (const line of lines) {
    const key = `${line.categoryId}|${line.departmentId ?? ""}`;
    const group = groups.get(key) ?? {
      categoryId: line.categoryId,
      departmentId: line.departmentId,
      cents: 0,
    };
    group.cents += line.amountCents;
    groups.set(key, group);
  }
  const all = [...groups.values()];
  const positive = all.filter((g) => g.cents > 0).map((g) => ({ ...g }));
  let debt = -all.filter((g) => g.cents < 0).reduce((sum, g) => sum + g.cents, 0);
  for (const group of [...positive].sort((a, b) => b.cents - a.cents)) {
    if (debt <= 0) break;
    const take = Math.min(debt, group.cents);
    group.cents -= take;
    debt -= take;
  }
  return positive.filter((g) => g.cents > 0);
}

/** Wie viel von `paid` Cent auf jede Gruppe entfällt: der Reihe nach aufgefüllt (steigt nur, nie zurück). */
function filled(groups: LinePart[], paid: number): number[] {
  let left = paid;
  return groups.map((group) => {
    const take = Math.max(0, Math.min(group.cents, left));
    left -= take;
    return take;
  });
}

/**
 * Kategorien einer (Teil-)Zahlung auf einen Beitrag: Eine Teilzahlung deckt die Zeilen der Reihe nach (erst der
 * Grundbeitrag, dann z. B. der Zusatzbeitrag der Abteilung). Gerechnet als Unterschied „bezahlt danach − bezahlt davor“ –
 * so ergeben alle Zahlungen eines Beitrags am Ende genau seine Zeilen.
 */
export function paymentParts(
  lines: ChargeLineRef[],
  paidBefore: number,
  cents: number,
): LinePart[] {
  const groups = chargeGroups(lines);
  const before = filled(groups, paidBefore);
  const after = filled(groups, paidBefore + cents);
  return groups
    .map((group, i) => ({
      categoryId: group.categoryId,
      departmentId: group.departmentId,
      cents: after[i]! - before[i]!,
    }))
    .filter((part) => part.cents > 0);
}

/** „Beitrag B-2026-0412 (Mitgliedsbeitrag 4. Quartal 2026)“, „Beiträge B-…, B-…“, „… und Guthaben“ – höchstens 200 Zeichen. */
export function paymentDescription(
  paid: { number: string; title: string }[],
  restCents: number,
): string {
  const rest = restCents > 0;
  if (paid.length === 0) return "Vorauszahlung auf Beiträge (Guthaben)";
  const suffix = rest ? " und Guthaben" : "";
  if (paid.length === 1) {
    const text = `Beitrag ${paid[0]!.number} (${paid[0]!.title})${suffix}`;
    return text.length <= 200 ? text : `Beitrag ${paid[0]!.number}${suffix}`;
  }
  const list = `Beiträge ${paid.map((c) => c.number).join(", ")}${suffix}`;
  return list.length <= 200
    ? list
    : `${paid.length} Beiträge ${paid[0]!.number} bis ${paid[paid.length - 1]!.number}${suffix}`;
}
