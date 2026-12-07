// Erzeugt public/brand/mail-kopf.png: den dunklen Kopf der App-Mails mit weißem Logo
// (Entwurf A „Schloss“, 07.12.2026) – Raum #070b14 mit grünem Licht links oben und blauem rechts unten
// wie auf der Anmeldeseite. 1120 × 320 px für 560 px Breite in der Mail (doppelte Auflösung).
// Aufruf nach einer Logo-Änderung: node scripts/build-mail-header.mjs
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const W = 1120;
const H = 320;

const room = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <radialGradient id="gruen" cx="12%" cy="0%" r="70%">
      <stop offset="0" stop-color="#10A877" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#10A877" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="blau" cx="92%" cy="100%" r="70%">
      <stop offset="0" stop-color="#3375D7" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#3375D7" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="100%" height="100%" fill="#070b14"/>
  <rect width="100%" height="100%" fill="url(#gruen)"/>
  <rect width="100%" height="100%" fill="url(#blau)"/>
</svg>`;

const logo = await sharp(path.join(root, "public/brand/logo-weiss.svg"), { density: 300 })
  .resize({ width: 500 })
  .png()
  .toBuffer();
const { width, height } = await sharp(logo).metadata();

const full = await sharp(Buffer.from(room))
  .composite([
    { input: logo, left: Math.round((W - width) / 2), top: Math.round((H - height) / 2) },
  ])
  .png()
  .toBuffer();

// Palette mit Dithering: halb so groß, die Lichter bleiben ohne Stufen.
await sharp(full)
  .png({ palette: true, quality: 100, colours: 256, dither: 1, compressionLevel: 9 })
  .toFile(path.join(root, "public/brand/mail-kopf.png"));

console.log("public/brand/mail-kopf.png geschrieben");
