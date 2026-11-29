import {
  StatementError,
  cleanText,
  normalizeIban,
  parseDay,
  type ParsedRow,
  type ParsedStatement,
} from "./statement-types";
import { XmlError, at, child, childrenOf, parseXml, textAt, type XmlNode } from "./xml";

/**
 * Kontoauszug im Format camt.053 (ISO 20022, „BkToCstmrStmt“; auch camt.052 „BkToCstmrAcctRpt“) in allen gängigen
 * Fassungen (.001.02 bis .001.08). Nur gebuchte Umsätze in Euro. Eine Sammelbuchung mit Einzelbeträgen (z. B. eine
 * Lastschrift-Einreichung) wird in ihre Einzelumsätze aufgeteilt – so lässt sich jeder einem Beitrag zuordnen.
 */

/** Betrag mit Dezimalpunkt („1234.5“) → Cent. */
function decimalCents(value: string | undefined): number | null {
  if (!value || !/^\d+(\.\d+)?$/.test(value.trim())) return null;
  const [euros, fraction = ""] = value.trim().split(".");
  const cents = Number(euros) * 100 + Math.round(Number(`0.${fraction || "0"}`) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

const signed = (cents: number, indicator: string | undefined) =>
  indicator === "DBIT" ? -cents : cents;

/** Datum aus `Dt` oder `DtTm` (die ersten zehn Zeichen). */
function dayOf(node: XmlNode | undefined): string | null {
  const text = textAt(node, "Dt") ?? textAt(node, "DtTm");
  return text ? parseDay(text.slice(0, 10)) : null;
}

/** Name einer Partei (`Nm` direkt oder – ab .001.08 – unter `Pty`). */
const partyName = (party: XmlNode | undefined) => textAt(party, "Nm") ?? textAt(party, "Pty/Nm");
/** IBAN eines Kontos (`Id/IBAN`). */
const accountIban = (account: XmlNode | undefined) => normalizeIban(textAt(account, "Id/IBAN"));

/** Einzelheiten eines Umsatzes (eine `TxDtls`): Gegenüber je nach Richtung, Zweck, Referenzen, Rückgabegrund. */
function details(tx: XmlNode | undefined, incoming: boolean) {
  const parties = child(tx, "RltdPties");
  const counterparty = incoming ? child(parties, "Dbtr") : child(parties, "Cdtr");
  const ultimate = incoming ? child(parties, "UltmtDbtr") : child(parties, "UltmtCdtr");
  const account = incoming ? child(parties, "DbtrAcct") : child(parties, "CdtrAcct");
  const purpose = childrenOf(child(tx, "RmtInf"), "Ustrd")
    .map((node) => node.text.trim())
    .filter(Boolean)
    .join(" ");
  const creditorId =
    textAt(parties, "Cdtr/Id/PrvtId/Othr/Id") ??
    textAt(parties, "Cdtr/Pty/Id/PrvtId/Othr/Id") ??
    textAt(tx, "RltdPties/CdtrSchmeId/Id/PrvtId/Othr/Id") ??
    textAt(tx, "CdtrSchmeId/Id/PrvtId/Othr/Id");
  const endToEnd = textAt(tx, "Refs/EndToEndId");
  return {
    name: cleanText(partyName(counterparty) ?? partyName(ultimate), 140),
    iban: accountIban(account),
    purpose: cleanText(purpose || textAt(tx, "AddtlTxInf"), 500),
    endToEndId: endToEnd && endToEnd !== "NOTPROVIDED" ? cleanText(endToEnd, 70) : undefined,
    mandateReference: cleanText(textAt(tx, "Refs/MndtId"), 70),
    creditorId: cleanText(creditorId, 70),
    returnReason: cleanText(textAt(tx, "RtrInf/Rsn/Cd") ?? textAt(tx, "RtrInf/Rsn/Prtry"), 70),
  };
}

function txAmount(tx: XmlNode): number | null {
  const amount = at(tx, "AmtDtls/TxAmt/Amt") ?? at(tx, "Amt");
  if (!amount || (amount.attrs.Ccy && amount.attrs.Ccy !== "EUR")) return null;
  return decimalCents(amount.text);
}

function entryRows(entry: XmlNode, warnings: string[]): ParsedRow[] {
  const status = textAt(entry, "Sts/Cd") ?? textAt(entry, "Sts");
  if (status && status !== "BOOK") return [];
  const amountNode = child(entry, "Amt");
  if (amountNode?.attrs.Ccy && amountNode.attrs.Ccy !== "EUR") {
    warnings.push(`Ein Umsatz in ${amountNode.attrs.Ccy} wurde übersprungen (nur Euro).`);
    return [];
  }
  const total = decimalCents(amountNode?.text);
  const indicator = textAt(entry, "CdtDbtInd");
  const bookingDate = dayOf(child(entry, "BookgDt"));
  if (total === null || total === 0 || !bookingDate) {
    warnings.push("Ein Umsatz ohne Betrag oder Buchungstag wurde übersprungen.");
    return [];
  }
  const incoming = indicator !== "DBIT";
  const base = {
    bookingDate,
    valueDate: dayOf(child(entry, "ValDt")) ?? undefined,
    bankText: cleanText(textAt(entry, "AddtlNtryInf"), 100),
  };
  const txs = childrenOf(child(entry, "NtryDtls"), "TxDtls");
  // Sammelbuchung: jede Einzelheit mit eigenem Betrag, zusammen genau der Betrag des Umsatzes → einzeln übernehmen.
  if (txs.length > 1) {
    const amounts = txs.map(txAmount);
    if (
      amounts.every((a): a is number => a !== null && a > 0) &&
      amounts.reduce((s, a) => s + a, 0) === total
    )
      return txs.map((tx, index) => ({
        ...base,
        amountCents: signed(amounts[index]!, indicator),
        ...details(tx, incoming),
      }));
  }
  return [{ ...base, amountCents: signed(total, indicator), ...details(txs[0], incoming) }];
}

export function parseCamt(xml: string): ParsedStatement {
  let root: XmlNode;
  try {
    root = parseXml(xml);
  } catch (error) {
    throw new StatementError(
      error instanceof XmlError
        ? `Die XML-Datei ist nicht lesbar: ${error.message}`
        : "Die XML-Datei ist nicht lesbar.",
    );
  }
  const container = child(root, "BkToCstmrStmt") ?? child(root, "BkToCstmrAcctRpt");
  if (root.name !== "Document" || !container)
    throw new StatementError("Das ist kein Kontoauszug im Format camt.053 (XML).");
  const statements = [...childrenOf(container, "Stmt"), ...childrenOf(container, "Rpt")];
  const warnings: string[] = [];
  const rows: ParsedRow[] = [];
  let iban: string | undefined;
  let balance: ParsedStatement["balance"];
  for (const statement of statements) {
    iban ??= accountIban(child(statement, "Acct"));
    for (const bal of childrenOf(statement, "Bal")) {
      const code = textAt(bal, "Tp/CdOrPrtry/Cd");
      if (code !== "CLBD") continue;
      const amount = child(bal, "Amt");
      const cents = decimalCents(amount?.text);
      const date = dayOf(child(bal, "Dt"));
      if (cents === null || !date || (amount?.attrs.Ccy && amount.attrs.Ccy !== "EUR")) continue;
      if (!balance || date >= balance.date)
        balance = { cents: signed(cents, textAt(bal, "CdtDbtInd")), date };
    }
    for (const entry of childrenOf(statement, "Ntry")) rows.push(...entryRows(entry, warnings));
  }
  return { format: "CAMT053", iban, rows, balance, warnings };
}
