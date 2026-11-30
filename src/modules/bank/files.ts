import { inflateRawSync } from "node:zlib";
import { StatementError } from "./statement-types";

/**
 * Dateien eines Kontoauszugs öffnen: Text richtig dekodieren (UTF-8, sonst Windows-1252 wie bei vielen Bank-CSV) und ZIP-
 * Archive auspacken (camt.053 kommt oft als ZIP mit einer XML-Datei je Tag). Mit Grenzen gegen „ZIP-Bomben“.
 */

export interface StatementFile {
  name: string;
  bytes: Uint8Array;
}

const MAX_ENTRIES = 2_000;
const MAX_ENTRY_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;

/** Text einer Datei: UTF-8 (mit oder ohne BOM), UTF-16 mit BOM, sonst Windows-1252. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const isZip = (bytes: Uint8Array) =>
  bytes.length >= 4 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  bytes[2] === 0x03 &&
  bytes[3] === 0x04;

/** Packt ZIP-Dateien aus (nur XML- und CSV-Dateien darin); andere Dateien bleiben, wie sie sind. */
export function expandArchives(files: StatementFile[]): StatementFile[] {
  const out: StatementFile[] = [];
  let total = 0;
  for (const file of files) {
    if (!isZip(file.bytes)) {
      out.push(file);
      continue;
    }
    for (const entry of unzip(file.bytes)) {
      total += entry.bytes.length;
      if (total > MAX_TOTAL_BYTES) throw new StatementError("Das ZIP-Archiv ist zu groß.");
      out.push(entry);
    }
  }
  return out;
}

function unzip(bytes: Uint8Array): StatementFile[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Ende des Inhaltsverzeichnisses suchen (höchstens 64 KB Kommentar dahinter).
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new StatementError("Das ZIP-Archiv ist beschädigt.");
  const count = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  if (count === 0xffff || offset === 0xffffffff)
    throw new StatementError("Dieses ZIP-Format (ZIP64) wird nicht unterstützt – bitte entpacken.");
  if (count > MAX_ENTRIES) throw new StatementError("Das ZIP-Archiv enthält zu viele Dateien.");
  const files: StatementFile[] = [];
  for (let n = 0; n < count; n++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50)
      throw new StatementError("Das ZIP-Archiv ist beschädigt.");
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder("utf-8").decode(
      bytes.subarray(offset + 46, offset + 46 + nameLength),
    );
    offset += 46 + nameLength + extraLength + commentLength;
    const base = name.split("/").pop() ?? name;
    if (name.endsWith("/") || name.startsWith("__MACOSX/") || base.startsWith(".")) continue;
    if (!/\.(xml|csv|txt)$/i.test(base)) continue;
    if (size > MAX_ENTRY_BYTES) throw new StatementError(`„${base}“ im ZIP-Archiv ist zu groß.`);
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50)
      throw new StatementError("Das ZIP-Archiv ist beschädigt.");
    const start =
      localOffset +
      30 +
      view.getUint16(localOffset + 26, true) +
      view.getUint16(localOffset + 28, true);
    const data = bytes.subarray(start, start + compressedSize);
    let content: Uint8Array;
    if (method === 0) content = data;
    else if (method === 8) {
      try {
        content = inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES });
      } catch {
        throw new StatementError(`„${base}“ im ZIP-Archiv ließ sich nicht entpacken.`);
      }
    } else
      throw new StatementError(`„${base}“ ist mit einem nicht unterstützten Verfahren gepackt.`);
    files.push({ name: base, bytes: content });
  }
  return files;
}
