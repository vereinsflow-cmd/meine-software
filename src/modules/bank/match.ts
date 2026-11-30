/**
 * Vorschläge für Umsätze vom Kontoauszug (Etappe 10) – reine Rechnung, einzeln getestet. Reihenfolge der Prüfungen:
 *
 *  1. Steht die Buchung schon im Kassenbuch (gleiches Konto, gleicher Betrag, bis 7 Tage daneben)? → verknüpfen.
 *  2. Eingang mit Beitragsnummer im Zweck („B-2026-0412“) → Zahlung dieser Beiträge.
 *  3. Eingang von einer IBAN, die schon einmal Beiträge eines Zahlers bezahlt hat → Zahlung dieses Zahlers.
 *  4. Eingang, dessen Name (oder Zweck) genau einen Zahler bzw. ein Mitglied mit offenem Beitrag nennt → dessen Zahlung.
 *  5. Ausgang über den Betrag genau einer offenen Rechnung → Rechnung bezahlt.
 *  6. Gleiches Gegenüber wie früher (IBAN bzw. Name, gleiche Richtung) → dieselbe Kategorie wie damals.
 *  7. Stichworte: „Entgelt/Gebühr/Kontoführung“ → Bankgebühren, „Spende“ → Spenden, „Zinsen“ → Zinsen.
 *
 * „Sicher“ (lässt sich ohne Rückfrage für viele auf einmal buchen) sind nur: eine einzige passende Buchung höchstens drei
 * Tage daneben, und Beitragszahlungen, deren Betrag genau zu den offenen Beiträgen passt – mit Beitragsnummer, bekannter IBAN
 * oder eindeutigem Namen des Zahlers als Gegenüber. Alles andere ist ein Vorschlag zum Prüfen.
 */

export interface TransactionRef {
  id: string;
  accountId: string;
  bookingDate: string;
  amountCents: number;
  name?: string | null;
  ibanHash?: string | null;
  purpose?: string | null;
  bankText?: string | null;
  endToEndId?: string | null;
  mandateReference?: string | null;
  returnReason?: string | null;
}

/** Eingegangene Lastschrift – kann als Rücklastschrift zurückkommen (Etappe 13). */
export interface ReturnCandidateRef {
  itemId: string;
  number: string;
  payerName: string;
  accountId: string;
  amountCents: number;
  endToEndId: string;
  mandateReference: string;
  ibanHash: string;
}

export interface OpenChargeRef {
  id: string;
  number: string;
  payerMemberId: string;
  payerName: string;
  debtorName: string;
  openCents: number;
  /** „JJJJ-MM-TT“ – älteste zuerst bezahlt. */
  dueDate: string;
}

export interface CandidateEntry {
  id: string;
  label: string;
  accountId: string;
  bookingDate: string;
  amountCents: number;
  description: string;
}

export interface OpenInvoiceRef {
  id: string;
  name: string;
  amountCents: number;
}

export interface LearnedCategory {
  categoryId: string;
  target: string | null;
  label: string;
}

export interface PendingDebitRef {
  batchId: string;
  label: string;
  accountId: string;
  /** „JJJJ-MM-TT“ */
  collectionDate: string;
  amountCents: number;
  count: number;
}

export interface MatchContext {
  charges: OpenChargeRef[];
  /** Eingereichte Lastschrift-Einzüge, deren Gutschrift noch aussteht (Etappe 12). */
  debits?: PendingDebitRef[];
  /** Eingegangene Lastschriften (Etappe 13). */
  returns?: ReturnCandidateRef[];
  /** Zahler mit offenen Beiträgen (für Namen): Id → Vor- und Nachname. */
  people: Map<string, { firstName: string; lastName: string }>;
  /** Gelernt: IBAN (HMAC) → Zahler, der damit schon Beiträge bezahlt hat. */
  ibanPayers: Map<string, string>;
  /** Gelernt: „iban:<HMAC>:+“ bzw. „name:<Name>:-“ → zuletzt gewählte Kategorie. */
  learned: Map<string, LearnedCategory>;
  entries: CandidateEntry[];
  invoices: OpenInvoiceRef[];
  categories: {
    bankFees?: { id: string; label: string };
    donations?: { id: string; label: string };
    interest?: { id: string; label: string };
  };
}

export type Suggestion =
  | {
      kind: "entry";
      sure: boolean;
      reason: string;
      entryId: string;
      label: string;
      description: string;
    }
  | { kind: "debit"; sure: boolean; reason: string; batchId: string; label: string; count: number }
  | {
      kind: "return";
      sure: boolean;
      reason: string;
      itemId: string;
      number: string;
      payerName: string;
      /** Gebühr der Bank (Belastung minus Lastschrift). */
      feeCents: number;
    }
  | {
      kind: "fees";
      sure: boolean;
      reason: string;
      payerMemberId: string;
      payerName: string;
      chargeIds: string[];
      numbers: string[];
      /** Was davon Beiträge bezahlt (der Rest würde Guthaben). */
      coveredCents: number;
    }
  | { kind: "invoice"; sure: false; reason: string; invoiceId: string; name: string }
  | {
      kind: "category";
      sure: false;
      reason: string;
      categoryId: string;
      target: string | null;
      label: string;
    };

const DAY_MS = 86_400_000;
const days = (a: string, b: string) =>
  Math.round(Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS);

/** Name vergleichbar machen: klein, Umlaute ausgeschrieben, ohne Akzente und Satzzeichen – als Wörter. */
export function nameTokens(value: string | null | undefined): string[] {
  if (!value) return [];
  return value
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
}

/** Schlüssel eines Namens für Gelerntes („name:anna mueller:+“): Wörter sortiert, damit „Müller, Anna“ gleich ist. */
export const nameKey = (name: string | null | undefined) => nameTokens(name).sort().join(" ");

/** Nennt der Text diese Person? Alle Wörter des Nachnamens und das erste des Vornamens müssen vorkommen. */
function mentions(tokens: Set<string>, person: { firstName: string; lastName: string }): boolean {
  const last = nameTokens(person.lastName);
  const first = nameTokens(person.firstName)[0];
  return (
    last.length > 0 && !!first && tokens.has(first) && last.every((token) => tokens.has(token))
  );
}

/** „B-2026-0412“ in allen Schreibweisen („B2026-412“, „b 2026 0412“) → Beitragsnummer. */
export function chargeNumbersIn(text: string): string[] {
  const numbers = new Set<string>();
  for (const match of text.matchAll(/\bB[\s-]?(\d{4})[\s-]?(\d{1,4})\b/gi))
    numbers.add(`B-${match[1]}-${match[2]!.padStart(4, "0")}`);
  return [...numbers];
}

/** Offene Beiträge eines Zahlers, älteste zuerst; und ob der Betrag genau „die ersten k“ deckt. */
function payerPlan(context: MatchContext, payerMemberId: string, amountCents: number) {
  const charges = context.charges
    .filter((c) => c.payerMemberId === payerMemberId)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.number.localeCompare(b.number));
  let sum = 0;
  const covered: OpenChargeRef[] = [];
  let exact = false;
  for (const charge of charges) {
    if (sum >= amountCents) break;
    covered.push(charge);
    sum += charge.openCents;
    if (sum === amountCents) exact = true;
  }
  return {
    charges: covered,
    exact,
    coveredCents: Math.min(sum, amountCents),
  };
}

function feesSuggestion(
  context: MatchContext,
  payerMemberId: string,
  amountCents: number,
  reason: string,
  sureIfExact: boolean,
): Suggestion {
  const plan = payerPlan(context, payerMemberId, amountCents);
  const person = context.people.get(payerMemberId);
  const payerName =
    context.charges.find((c) => c.payerMemberId === payerMemberId)?.payerName ??
    (person ? `${person.firstName} ${person.lastName}` : "");
  return {
    kind: "fees",
    sure: sureIfExact && plan.exact,
    reason:
      plan.charges.length === 0 ? `${reason} – keine offenen Beiträge, wird Guthaben` : reason,
    payerMemberId,
    payerName,
    chargeIds: plan.charges.map((c) => c.id),
    numbers: plan.charges.map((c) => c.number),
    coveredCents: plan.coveredCents,
  };
}

/** Vorschläge für alle Umsätze – eine Buchung bzw. ein Beitrag wird dabei höchstens einem Umsatz vorgeschlagen. */
export function suggestAll(
  transactions: TransactionRef[],
  context: MatchContext,
): Map<string, Suggestion> {
  const out = new Map<string, Suggestion>();
  const usedEntries = new Set<string>();
  const sorted = [...transactions].sort(
    (a, b) => a.bookingDate.localeCompare(b.bookingDate) || a.id.localeCompare(b.id),
  );
  // Erst die Verknüpfungen mit schon gebuchten Einträgen (die nächstliegende gewinnt), dann alles andere.
  for (const tx of sorted) {
    const candidates = context.entries
      .filter(
        (e) =>
          !usedEntries.has(e.id) &&
          e.accountId === tx.accountId &&
          e.amountCents === tx.amountCents &&
          days(e.bookingDate, tx.bookingDate) <= 7,
      )
      .sort((a, b) => days(a.bookingDate, tx.bookingDate) - days(b.bookingDate, tx.bookingDate));
    const best = candidates[0];
    if (!best) continue;
    usedEntries.add(best.id);
    const distance = days(best.bookingDate, tx.bookingDate);
    out.set(tx.id, {
      kind: "entry",
      sure: candidates.length === 1 && distance <= 3,
      reason:
        distance === 0
          ? "gleicher Betrag am selben Tag schon im Kassenbuch"
          : `gleicher Betrag ${distance} ${distance === 1 ? "Tag" : "Tage"} daneben schon im Kassenbuch`,
      entryId: best.id,
      label: best.label,
      description: best.description,
    });
  }
  // Gutschrift eines Lastschrift-Einzugs: gleiches Konto, genau der offene Betrag, um den Tag des Einzugs.
  const usedDebits = new Set<string>();
  for (const tx of sorted) {
    if (out.has(tx.id) || tx.amountCents <= 0) continue;
    const debits = (context.debits ?? []).filter((d) => {
      const offset =
        (Date.parse(`${tx.bookingDate}T00:00:00Z`) - Date.parse(`${d.collectionDate}T00:00:00Z`)) /
        DAY_MS;
      return (
        !usedDebits.has(d.batchId) &&
        d.accountId === tx.accountId &&
        d.amountCents === tx.amountCents &&
        offset >= -3 &&
        offset <= 10
      );
    });
    if (debits.length === 0) continue;
    const debit = debits[0]!;
    usedDebits.add(debit.batchId);
    out.set(tx.id, {
      kind: "debit",
      sure: debits.length === 1,
      reason: "Betrag und Tag passen zum Lastschrift-Einzug",
      batchId: debit.batchId,
      label: debit.label,
      count: debit.count,
    });
  }
  // Offene Beträge, die schon einem früheren Umsatz vorgeschlagen sind, stehen den späteren nicht mehr zur Verfügung.
  const pool: MatchContext = { ...context, charges: context.charges.map((c) => ({ ...c })) };
  for (const tx of sorted) {
    if (out.has(tx.id)) continue;
    const suggestion = suggestOne(tx, pool);
    if (!suggestion) continue;
    out.set(tx.id, suggestion);
    if (suggestion.kind === "fees") {
      let left = suggestion.coveredCents;
      for (const id of suggestion.chargeIds) {
        const charge = pool.charges.find((c) => c.id === id)!;
        const take = Math.min(charge.openCents, left);
        charge.openCents -= take;
        left -= take;
      }
      pool.charges = pool.charges.filter((c) => c.openCents > 0);
    }
  }
  return out;
}

function suggestOne(tx: TransactionRef, context: MatchContext): Suggestion | null {
  const text = [tx.purpose, tx.bankText, tx.name].filter(Boolean).join(" ");
  const sign = tx.amountCents > 0 ? "+" : "-";
  if (tx.amountCents > 0) {
    // 2. Beitragsnummern im Zweck.
    const numbers = chargeNumbersIn(text);
    const found = context.charges.filter((c) => numbers.includes(c.number));
    const payers = new Set(found.map((c) => c.payerMemberId));
    if (found.length > 0 && payers.size === 1) {
      const sum = found.reduce((total, c) => total + c.openCents, 0);
      return {
        kind: "fees",
        sure: sum === tx.amountCents,
        reason:
          sum === tx.amountCents
            ? `Beitragsnummer im Verwendungszweck, Betrag passt`
            : `Beitragsnummer im Verwendungszweck – offen sind ${(sum / 100).toFixed(2).replace(".", ",")} €`,
        payerMemberId: found[0]!.payerMemberId,
        payerName: found[0]!.payerName,
        chargeIds: found.map((c) => c.id),
        numbers: found.map((c) => c.number),
        coveredCents: Math.min(sum, tx.amountCents),
      };
    }
    // 3. Bekannte IBAN.
    const known = tx.ibanHash ? context.ibanPayers.get(tx.ibanHash) : undefined;
    if (known) return feesSuggestion(context, known, tx.amountCents, "bekannte IBAN", true);
    // 4. Name des Gegenübers bzw. im Zweck.
    const nameSet = new Set(nameTokens(tx.name));
    const textSet = new Set(nameTokens(text));
    // Alle bekannten Zahler – auch, wessen Beiträge schon einem früheren Umsatz vorgeschlagen sind (dann wird es Guthaben).
    const payerIds = [...context.people.keys()];
    const byName = payerIds.filter((id) => {
      const person = context.people.get(id);
      return person ? mentions(nameSet, person) : false;
    });
    if (byName.length === 1)
      return feesSuggestion(context, byName[0]!, tx.amountCents, "Name des Zahlers", true);
    const byText = [
      ...new Set(
        context.charges
          .filter((c) => {
            const [first, ...rest] = c.debtorName.split(" ");
            const debtor = { firstName: first ?? "", lastName: rest.join(" ") };
            const payer = context.people.get(c.payerMemberId);
            return mentions(textSet, debtor) || (payer ? mentions(textSet, payer) : false);
          })
          .map((c) => c.payerMemberId),
      ),
    ];
    if (byText.length === 1)
      return feesSuggestion(context, byText[0]!, tx.amountCents, "Name im Verwendungszweck", false);
  } else {
    // Rücklastschrift: dieselbe Kennung bzw. Mandatsreferenz (sicher, wenn die Bank einen Grund nennt) oder dieselbe IBAN.
    const returns = (context.returns ?? []).filter(
      (r) =>
        r.accountId === tx.accountId &&
        -tx.amountCents >= r.amountCents &&
        -tx.amountCents - r.amountCents <= 2_500,
    );
    const strong = returns.filter(
      (r) =>
        (tx.endToEndId && tx.endToEndId === r.endToEndId) ||
        (tx.mandateReference && tx.mandateReference === r.mandateReference),
    );
    const weak = tx.ibanHash ? returns.filter((r) => r.ibanHash === tx.ibanHash) : [];
    const hit = strong[0] ?? (weak.length === 1 ? weak[0] : undefined);
    if (hit) {
      const fee = -tx.amountCents - hit.amountCents;
      return {
        kind: "return",
        sure: strong.length === 1 && Boolean(tx.returnReason),
        reason: `${strong.length > 0 ? "Kennung der Lastschrift" : "IBAN des Zahlers"}${fee > 0 ? `, Gebühr der Bank ${(fee / 100).toFixed(2).replace(".", ",")} €` : ""}`,
        itemId: hit.itemId,
        number: hit.number,
        payerName: hit.payerName,
        feeCents: fee,
      };
    }
    // 5. Offene Rechnung über genau diesen Betrag.
    const invoices = context.invoices.filter((i) => i.amountCents === -tx.amountCents);
    if (invoices.length === 1)
      return {
        kind: "invoice",
        sure: false,
        reason: "offene Rechnung über genau diesen Betrag",
        invoiceId: invoices[0]!.id,
        name: invoices[0]!.name,
      };
  }
  // 6. Wie beim letzten Mal.
  const learned =
    (tx.ibanHash ? context.learned.get(`iban:${tx.ibanHash}:${sign}`) : undefined) ??
    (tx.name ? context.learned.get(`name:${nameKey(tx.name)}:${sign}`) : undefined);
  if (learned)
    return {
      kind: "category",
      sure: false,
      reason: "wie beim letzten Mal",
      categoryId: learned.categoryId,
      target: learned.target,
      label: learned.label,
    };
  // 7. Stichworte.
  const words = text.toLowerCase();
  const { bankFees, donations, interest } = context.categories;
  if (
    tx.amountCents < 0 &&
    bankFees &&
    /(entgelt|gebühr|gebuehr|kontoführung|kontofuehrung|abschluss|kartenpreis|porto)/.test(words)
  )
    return {
      kind: "category",
      sure: false,
      reason: "Stichwort",
      categoryId: bankFees.id,
      target: null,
      label: bankFees.label,
    };
  if (tx.amountCents > 0 && donations && /spende/.test(words))
    return {
      kind: "category",
      sure: false,
      reason: "Stichwort",
      categoryId: donations.id,
      target: null,
      label: donations.label,
    };
  if (tx.amountCents > 0 && interest && /zins/.test(words))
    return {
      kind: "category",
      sure: false,
      reason: "Stichwort",
      categoryId: interest.id,
      target: null,
      label: interest.label,
    };
  return null;
}

/** Rückgabegründe (SEPA) in Alltagssprache – die häufigsten. */
export const RETURN_REASON: Record<string, string> = {
  AC01: "IBAN falsch",
  AC04: "Konto aufgelöst",
  AC06: "Konto gesperrt",
  AC13: "Konto eines Unternehmens (Basislastschrift nicht möglich)",
  AG01: "Lastschrift auf diesem Konto nicht erlaubt",
  AM04: "keine Deckung",
  AM05: "doppelt eingezogen",
  BE05: "Gläubiger unbekannt",
  FF01: "Auftrag fehlerhaft",
  MD01: "kein Mandat",
  MD02: "Mandat unvollständig",
  MD06: "Widerspruch des Zahlers",
  MD07: "Kontoinhaber verstorben",
  MS02: "vom Zahler abgelehnt (ohne Grund)",
  MS03: "ohne Grund abgelehnt",
  RR04: "aufsichtsrechtliche Gründe",
  SL01: "Sperre bei der Bank des Zahlers",
};

export function returnReasonText(code: string | null | undefined): string | null {
  if (!code) return null;
  return RETURN_REASON[code] ? `${RETURN_REASON[code]} (${code})` : `Grund ${code}`;
}

/** Ein Vorschlag in zwei Zeilen für die Liste: was gebucht würde, und warum. */
export function suggestionText(suggestion: Suggestion): { title: string; detail: string } {
  switch (suggestion.kind) {
    case "entry":
      return {
        title: `Schon im Kassenbuch: Nr. ${suggestion.label}`,
        detail: `„${suggestion.description}“ – ${suggestion.reason}`,
      };
    case "fees":
      return {
        title:
          suggestion.numbers.length > 0
            ? `${suggestion.numbers.length === 1 ? "Beitrag" : "Beiträge"} ${suggestion.numbers.join(", ")} von ${suggestion.payerName}`
            : `Guthaben von ${suggestion.payerName}`,
        detail: suggestion.reason,
      };
    case "debit":
      return {
        title: `Lastschrift-Einzug ${suggestion.label} (${suggestion.count} ${suggestion.count === 1 ? "Lastschrift" : "Lastschriften"})`,
        detail: suggestion.reason,
      };
    case "return":
      return {
        title: `Rücklastschrift ${suggestion.number} von ${suggestion.payerName}`,
        detail: suggestion.reason,
      };
    case "invoice":
      return { title: `Rechnung „${suggestion.name}“ bezahlt`, detail: suggestion.reason };
    case "category":
      return { title: suggestion.label, detail: suggestion.reason };
  }
}
