// Generates the brand assets into apps/web/public from packages/shared/src/brand.ts (name, tagline) and the
// coffee-cup mark below, using only local tools (Playwright's Chromium) and the Playfair Display font file
// (data only; if it can't be downloaded, Georgia is used for the wordmark and the share image):
// logo-mark.svg, logo.svg, favicon-32.png, favicon.ico, apple-touch-icon.png (180), icon-192.png,
// icon-512.png, icon-maskable-512.png, og-image.png (1200x630).
// Run from apps/web after building the shared package:  node scripts/make-brand.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { BRAND } from '@studio-cafe/shared';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const ORANGE = '#FFB26B';
const INK = '#141414';
const SERIF = "'Playfair Display', Georgia, 'Times New Roman', serif";

// Font file (TTF data) for rasterising the wordmark and share image with the real typeface (optional).
let fontFaces = '';
try {
  const css = await (await fetch('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700', { headers: { 'User-Agent': 'Mozilla/4.0' } })).text();
  const ttf = [...css.matchAll(/font-weight: (\d+);[\s\S]*?url\((https:[^)]+\.ttf)\)/g)].map((m) => [m[1], m[2]]);
  fontFaces = (
    await Promise.all(
      ttf.map(async ([weight, url]) => {
        const b64 = Buffer.from(await (await fetch(url)).arrayBuffer()).toString('base64');
        return `@font-face{font-family:'Playfair Display';font-weight:${weight};src:url(data:font/ttf;base64,${b64}) format('truetype');}`;
      }),
    )
  ).join('');
} catch {
  console.warn('Playfair Display could not be downloaded; rendering text with Georgia.');
}

/** The coffee-cup artwork (steam, cup with handle, saucer line), drawn on a 120 x 120 grid. */
const CUP = `<g transform="translate(-2 2)"><g fill="none" stroke="${INK}" stroke-linecap="round" stroke-linejoin="round" stroke-width="6"><path d="M58 20 C46 26 46 36 58 40 C70 44 70 54 58 58"/><path d="M85 66 h3 a8.5 8.5 0 0 1 0 17 h-3"/><path d="M27 99 H93"/></g><path d="M32 64 H84 V76 A18 18 0 0 1 66 94 H50 A18 18 0 0 1 32 76 Z" fill="${INK}"/></g>`;

/** The mark: the coffee cup inside a rounded orange tile. padding > 0 = full-bleed (maskable) version. */
const markSvg = ({ radius = 112, padding = 0 } = {}) => {
  const inner = 512 - padding * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="${BRAND.name}">
  <title>${BRAND.name}</title>
  <rect width="512" height="512" rx="${padding ? 0 : radius}" fill="${ORANGE}"/>
  <g transform="translate(${padding} ${padding}) scale(${(inner / 120).toFixed(4)})">${CUP}</g>
</svg>
`;
};

const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 96" role="img" aria-label="${BRAND.name}">
  <title>${BRAND.name}</title>
  <rect width="96" height="96" rx="21" fill="${ORANGE}"/>
  <g transform="scale(0.8)">${CUP}</g>
  <text x="120" y="63" font-family="${SERIF}" font-weight="600" font-size="50" fill="${INK}">${BRAND.name}</text>
</svg>
`;

writeFileSync(`${PUBLIC}/logo-mark.svg`, markSvg());
writeFileSync(`${PUBLIC}/logo.svg`, logoSvg);

const browser = await chromium.launch();
const page = await browser.newPage();

async function png(svg, size, file) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><head><style>${fontFaces} body{margin:0;background:transparent}</style></head><body>${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.evaluate(() => document.fonts.ready);
  const buf = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  if (file) writeFileSync(`${PUBLIC}/${file}`, buf);
  return buf;
}

const fav32 = await png(markSvg({ radius: 96 }), 32, 'favicon-32.png');
const fav16 = await png(markSvg({ radius: 96 }), 16);
await png(markSvg({ radius: 0 }), 180, 'apple-touch-icon.png'); // iOS rounds the corners itself
await png(markSvg(), 192, 'icon-192.png');
await png(markSvg(), 512, 'icon-512.png');
await png(markSvg({ padding: 64 }), 512, 'icon-maskable-512.png'); // mark inside the 80% safe zone

// favicon.ico holding 16 and 32 px PNGs (PNG-in-ICO works in every current browser).
function ico(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    header.writeUInt8(size, e);
    header.writeUInt8(size, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((x) => x.data)]);
}
writeFileSync(`${PUBLIC}/favicon.ico`, ico([{ size: 16, data: fav16 }, { size: 32, data: fav32 }]));

// Share image 1200x630: brand, tagline and a food photo.
const photo = readFileSync(`${PUBLIC}/images/menu/smoked-wagyu-burger-960.webp`).toString('base64');
await page.setViewportSize({ width: 1200, height: 630 });
await page.setContent(`<html><head><style>${fontFaces}
  body { margin:0; width:1200px; height:630px; display:flex; background:#FAF7F3; }
  .text { width:580px; box-sizing:border-box; padding:64px 48px 60px 72px; display:flex; flex-direction:column; justify-content:space-between; }
  h1 { font-family:'Playfair Display'; font-weight:600; font-size:80px; line-height:1.05; color:${INK}; margin:0; }
  p { font-family: Arial, Helvetica, sans-serif; font-size:30px; line-height:1.4; color:#4A4A4A; margin:22px 0 0; }
  .chip { font-family: Arial, Helvetica, sans-serif; display:inline-block; font-size:24px; font-weight:bold; color:${INK}; background:${ORANGE}; padding:14px 26px; border-radius:16px; }
  .photo { flex:1; background:url(data:image/webp;base64,${photo}) center/cover; border-radius:40px 0 0 40px; }
</style></head><body>
  <div class="text">
    <div>${markSvg().replace('<svg ', '<svg width="80" height="80" ')}</div>
    <div><h1>${BRAND.name}</h1><p>Seasonal plates, small-batch brews and good company. Order at your table, for pickup or delivery.</p></div>
    <div><span class="chip">Order online</span></div>
  </div>
  <div class="photo"></div>
</body></html>`);
await page.evaluate(() => document.fonts.ready);
writeFileSync(`${PUBLIC}/og-image.png`, await page.screenshot({ clip: { x: 0, y: 0, width: 1200, height: 630 } }));
await browser.close();
console.log('brand assets written');
