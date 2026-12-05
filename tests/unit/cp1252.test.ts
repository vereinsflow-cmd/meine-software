import { describe, expect, it } from "vitest";
import { encodeCp1252, toCp1252Text } from "@/lib/datev/cp1252";

/** Windows-1252 für den DATEV-Export (ADR-0024): Umlaute, Euro und typografische Zeichen; alles andere wird „?“. */
describe("Windows-1252", () => {
  it("Umlaute, ß, Euro, Anführungszeichen und Gedankenstrich ergeben die richtigen Bytes", () => {
    expect([...encodeCp1252("äöüß€„“–")]).toEqual([0xe4, 0xf6, 0xfc, 0xdf, 0x80, 0x84, 0x93, 0x96]);
    expect([...encodeCp1252("ÄÖÜ é")]).toEqual([0xc4, 0xd6, 0xdc, 0x20, 0xe9]);
    expect([...encodeCp1252('A;"\r\n')]).toEqual([0x41, 0x3b, 0x22, 0x0d, 0x0a]);
  });

  it("alle 27 Zeichen des Bereichs 0x80–0x9F", () => {
    const chars = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
    expect([...encodeCp1252(chars)]).toEqual([
      0x80, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x8b, 0x8c, 0x8e, 0x91, 0x92,
      0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b, 0x9c, 0x9e, 0x9f,
    ]);
  });

  it("was Windows-1252 nicht kennt, wird ein Fragezeichen – eines je Zeichen, auch beim Emoji", () => {
    expect([...encodeCp1252("a😀b")]).toEqual([0x61, 0x3f, 0x62]);
    expect([...encodeCp1252("Łódź")]).toEqual([0x3f, 0xf3, 0x64, 0x3f]);
    expect(toCp1252Text("Spende 🎉 von Jiří")).toBe("Spende ? von Ji?í");
    // Steuerzeichen des Bereichs U+0080–U+009F gibt es in Windows-1252 nicht.
    expect([...encodeCp1252("\u0085")]).toEqual([0x3f]);
  });

  it("zusammengesetzte Umlaute werden vorher zu einem Zeichen", () => {
    expect([...encodeCp1252("ä")]).toEqual([0xe4]);
    expect(toCp1252Text("über")).toBe("über");
  });

  it("kein BOM, ein Byte je Zeichen", () => {
    const bytes = encodeCp1252('"EXTF";700');
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect([...bytes.slice(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes[0]).toBe(0x22);
    expect(encodeCp1252("äöü€")).toHaveLength(4);
  });
});
