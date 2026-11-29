import { sepaText } from "./format";

/**
 * SEPA-Lastschriftdatei pain.008.001.08 (Basislastschrift CORE, Spezifikation der Deutschen Kreditwirtschaft) – eine
 * reine Funktion: gleiche Eingabe, gleiche Datei. Je Art (Erst-/Folgelastschrift) ein Sammelauftrag. Texte werden auf den
 * SEPA-Zeichensatz gebracht; ohne BIC steht „NOTPROVIDED“ (innerhalb des EWR erlaubt).
 */

export interface Pain008Input {
  messageId: string;
  /** Zeitpunkt der Erstellung (ISO, ohne Millisekunden). */
  createdAt: Date;
  collectionDate: string;
  creditor: { name: string; iban: string; bic: string | null; creditorId: string };
  items: {
    endToEndId: string;
    amountCents: number;
    sequence: "FRST" | "RCUR";
    mandateReference: string;
    mandateSignedOn: string;
    debtorName: string;
    debtorIban: string;
    debtorBic: string | null;
    remittance: string;
  }[];
}

const amount = (cents: number) =>
  `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;");
const agent = (bic: string | null) =>
  bic
    ? `<FinInstnId><BICFI>${escape(bic)}</BICFI></FinInstnId>`
    : "<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>";

export function buildPain008(input: Pain008Input): string {
  const total = input.items.reduce((sum, item) => sum + item.amountCents, 0);
  const created = input.createdAt.toISOString().replace(/\.\d{3}Z$/, "Z");
  const groups = (["FRST", "RCUR"] as const)
    .map((sequence) => ({ sequence, items: input.items.filter((i) => i.sequence === sequence) }))
    .filter((group) => group.items.length > 0);
  const creditorName = escape(sepaText(input.creditor.name, 70));
  const paymentInfos = groups.map(({ sequence, items }) => {
    const sum = items.reduce((s, item) => s + item.amountCents, 0);
    const transactions = items
      .map(
        (item) => `
      <DrctDbtTxInf>
        <PmtId><EndToEndId>${escape(item.endToEndId)}</EndToEndId></PmtId>
        <InstdAmt Ccy="EUR">${amount(item.amountCents)}</InstdAmt>
        <DrctDbtTx><MndtRltdInf><MndtId>${escape(item.mandateReference)}</MndtId><DtOfSgntr>${item.mandateSignedOn}</DtOfSgntr></MndtRltdInf></DrctDbtTx>
        <DbtrAgt>${agent(item.debtorBic)}</DbtrAgt>
        <Dbtr><Nm>${escape(sepaText(item.debtorName, 70))}</Nm></Dbtr>
        <DbtrAcct><Id><IBAN>${escape(item.debtorIban)}</IBAN></Id></DbtrAcct>
        <RmtInf><Ustrd>${escape(sepaText(item.remittance, 140))}</Ustrd></RmtInf>
      </DrctDbtTxInf>`,
      )
      .join("");
    return `
    <PmtInf>
      <PmtInfId>${escape(`${input.messageId}-${sequence}`.slice(0, 35))}</PmtInfId>
      <PmtMtd>DD</PmtMtd>
      <BtchBookg>true</BtchBookg>
      <NbOfTxs>${items.length}</NbOfTxs>
      <CtrlSum>${amount(sum)}</CtrlSum>
      <PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl><LclInstrm><Cd>CORE</Cd></LclInstrm><SeqTp>${sequence}</SeqTp></PmtTpInf>
      <ReqdColltnDt>${input.collectionDate}</ReqdColltnDt>
      <Cdtr><Nm>${creditorName}</Nm></Cdtr>
      <CdtrAcct><Id><IBAN>${escape(input.creditor.iban)}</IBAN></Id></CdtrAcct>
      <CdtrAgt>${agent(input.creditor.bic)}</CdtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      <CdtrSchmeId><Id><PrvtId><Othr><Id>${escape(input.creditor.creditorId)}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id></CdtrSchmeId>${transactions}
    </PmtInf>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.08" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <CstmrDrctDbtInitn>
    <GrpHdr>
      <MsgId>${escape(input.messageId)}</MsgId>
      <CreDtTm>${created}</CreDtTm>
      <NbOfTxs>${input.items.length}</NbOfTxs>
      <CtrlSum>${amount(total)}</CtrlSum>
      <InitgPty><Nm>${creditorName}</Nm></InitgPty>
    </GrpHdr>${paymentInfos.join("")}
  </CstmrDrctDbtInitn>
</Document>
`;
}
