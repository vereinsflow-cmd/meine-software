/**
 * Gestaltung des gespeicherten Doppels (`receipt-document.ts`, nur Klassen `zb-…`) – schlicht wie das amtliche Muster:
 * Rahmen um Aussteller, Zuwendenden und Betrag, angekreuzte Sätze, Unterschriftslinie, Hinweis klein. A4 hoch mit 16 mm
 * Rand; jede Seite (Bestätigung, Anlage zur Sammelbestätigung) ein eigenes Blatt. Auf dem Bildschirm ein weißes Blatt,
 * auch im Dunkeln (wie der Beleg bis 300 €). Storniert: quer „Storniert“ über dem Blatt (auch im Druck).
 */
export const RECEIPT_SHEET_STYLE = `@page {
  size: A4 portrait;
  margin: 16mm;
}
.zb-sheet { position: relative; }
.zb { font-size: 10pt; line-height: 1.38; color: #111; }
.zb p { margin: 0; }
.zb-page { display: flex; flex-direction: column; gap: 3.4mm; }
.zb-page + .zb-page { break-before: page; margin-top: 16mm; padding-top: 10mm; border-top: 1px dashed #bbb; }
.zb-box { border: 0.3mm solid #222; padding: 1.8mm 2.6mm; }
.zb-issuer, .zb-donor { min-height: 21mm; }
.zb-label { font-size: 8pt; color: #333; margin-bottom: 0.8mm !important; }
.zb-number { text-align: right; font-size: 9pt; }
.zb-title { font-size: 12.5pt; font-weight: 700; margin: 0.5mm 0 0; }
.zb-subtitle { font-size: 10.5pt; }
.zb-row { display: grid; grid-template-columns: 1fr 1.7fr 1fr; border: 0.3mm solid #222; }
.zb-cell { padding: 1.8mm 2.6mm; min-height: 12mm; }
.zb-cell + .zb-cell { border-left: 0.3mm solid #222; }
.zb-words { overflow-wrap: anywhere; }
.zb-waiver { display: flex; flex-wrap: wrap; align-items: baseline; gap: 1mm 6mm; }
.zb-choice { white-space: nowrap; }
.zb-check { display: grid; grid-template-columns: 5.5mm 1fr; align-items: baseline; }
.zb-mark { font-size: 11.5pt; line-height: 1; }
.zb-use { display: grid; gap: 1.8mm; }
.zb-strong { font-weight: 700; }
.zb-sign { margin-top: 5mm; }
.zb-sign-place { min-height: 13mm; display: flex; align-items: flex-end; border-bottom: 0.3mm solid #222; padding-bottom: 1mm; }
.zb-sign-caption { font-size: 8.5pt; margin-top: 0.8mm !important; }
.zb-notes { font-size: 8.5pt; display: grid; gap: 1.4mm; margin-top: 2mm; }
.zb-table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
.zb-table th, .zb-table td { border: 0.3mm solid #222; padding: 1.4mm 2mm; text-align: left; vertical-align: top; }
.zb-table thead th { font-weight: 700; font-size: 8.5pt; }
.zb-table tfoot th, .zb-table tfoot td { font-weight: 700; }
.zb-num { text-align: right !important; white-space: nowrap; font-variant-numeric: tabular-nums; }
.zb-copy { font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; text-align: right; margin-bottom: 2mm; }
.zb-voided::after { content: "Storniert"; position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
  font-size: 54pt; font-weight: 700; letter-spacing: 0.08em; color: rgba(185, 0, 0, 0.28); transform: rotate(-28deg); pointer-events: none; }
@media screen and (max-width: 640px) {
  .zb-row { grid-template-columns: 1fr; }
  .zb-cell + .zb-cell { border-left: 0; border-top: 0.3mm solid #222; }
  .zb-table { font-size: 8.5pt; }
}
@media print {
  .zb-page + .zb-page { margin-top: 0; padding-top: 0; border-top: 0; }
}`;
