/**
 * Kleiner XML-Leser für Kontoauszüge (camt.053) – ohne zusätzliche Abhängigkeit. Er kennt Elemente, Attribute, Text,
 * Kommentare, CDATA und die üblichen Entitäten; Namensraum-Präfixe werden weggelassen („ns2:Ntry“ → „Ntry“). Eine
 * DOCTYPE-Angabe wird abgelehnt (keine eigenen Entitäten – Schutz vor „Billion Laughs“), ebenso sehr tiefe oder riesige
 * Bäume. Reine Funktion (Browser und Server), einzeln getestet.
 */

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

export class XmlError extends Error {}

const MAX_DEPTH = 100;
const MAX_NODES = 1_000_000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith("#x")) return safeCodePoint(parseInt(body.slice(2), 16)) ?? whole;
    if (body.startsWith("#")) return safeCodePoint(parseInt(body.slice(1), 10)) ?? whole;
    return ENTITIES[body] ?? whole;
  });
}

function safeCodePoint(code: number): string | undefined {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return undefined;
  return String.fromCodePoint(code);
}

const localName = (name: string) => name.slice(name.indexOf(":") + 1);

/** Liest ein XML-Dokument und liefert das Wurzelelement. Wirft `XmlError` bei kaputtem oder unzulässigem Inhalt. */
export function parseXml(input: string): XmlNode {
  const root: XmlNode = { name: "#document", attrs: {}, children: [], text: "" };
  const stack: XmlNode[] = [root];
  let nodes = 0;
  let i = 0;
  const length = input.length;
  while (i < length) {
    const lt = input.indexOf("<", i);
    if (lt === -1) {
      stack[stack.length - 1]!.text += decode(input.slice(i));
      break;
    }
    if (lt > i) stack[stack.length - 1]!.text += decode(input.slice(i, lt));
    if (input.startsWith("<!--", lt)) {
      const end = input.indexOf("-->", lt + 4);
      if (end === -1) throw new XmlError("Kommentar ohne Ende.");
      i = end + 3;
      continue;
    }
    if (input.startsWith("<![CDATA[", lt)) {
      const end = input.indexOf("]]>", lt + 9);
      if (end === -1) throw new XmlError("CDATA ohne Ende.");
      stack[stack.length - 1]!.text += input.slice(lt + 9, end);
      i = end + 3;
      continue;
    }
    if (input.startsWith("<?", lt)) {
      const end = input.indexOf("?>", lt + 2);
      if (end === -1) throw new XmlError("Verarbeitungsanweisung ohne Ende.");
      i = end + 2;
      continue;
    }
    if (input.startsWith("<!", lt)) throw new XmlError("DOCTYPE ist nicht erlaubt.");
    const gt = input.indexOf(">", lt + 1);
    if (gt === -1) throw new XmlError("Element ohne Ende.");
    const raw = input.slice(lt + 1, gt);
    i = gt + 1;
    if (raw.startsWith("/")) {
      const name = localName(raw.slice(1).trim());
      const open = stack.pop();
      if (!open || open === root || open.name !== name)
        throw new XmlError(`Unerwartetes Ende von <${name}>.`);
      continue;
    }
    const selfClosing = raw.endsWith("/");
    const body = selfClosing ? raw.slice(0, -1) : raw;
    const nameMatch = /^\s*([^\s/>]+)/.exec(body);
    if (!nameMatch) throw new XmlError("Element ohne Namen.");
    const attrs: Record<string, string> = {};
    const attrPattern = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    const rest = body.slice(nameMatch[0].length);
    for (const match of rest.matchAll(attrPattern))
      attrs[localName(match[1]!)] = decode(match[3] ?? match[4] ?? "");
    const node: XmlNode = { name: localName(nameMatch[1]!), attrs, children: [], text: "" };
    if (++nodes > MAX_NODES) throw new XmlError("Die Datei ist zu groß.");
    stack[stack.length - 1]!.children.push(node);
    if (!selfClosing) {
      stack.push(node);
      if (stack.length > MAX_DEPTH) throw new XmlError("Die Datei ist zu tief verschachtelt.");
    }
  }
  if (stack.length !== 1) throw new XmlError("Die Datei endet mitten in einem Element.");
  const element = root.children[0];
  if (!element || root.children.length !== 1) throw new XmlError("Kein XML-Dokument.");
  return element;
}

/** Erstes Kind mit diesem Namen. */
export const child = (node: XmlNode | undefined, name: string): XmlNode | undefined =>
  node?.children.find((c) => c.name === name);

/** Alle Kinder mit diesem Namen. */
export const childrenOf = (node: XmlNode | undefined, name: string): XmlNode[] =>
  node ? node.children.filter((c) => c.name === name) : [];

/** Erstes Element entlang eines Pfads („Refs/EndToEndId“). */
export function at(node: XmlNode | undefined, path: string): XmlNode | undefined {
  let current = node;
  for (const part of path.split("/")) current = child(current, part);
  return current;
}

/** Text entlang eines Pfads (getrimmt), sonst `undefined`. */
export function textAt(node: XmlNode | undefined, path: string): string | undefined {
  const text = at(node, path)?.text.trim();
  return text ? text : undefined;
}
