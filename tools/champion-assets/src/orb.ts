/**
 * Makes the pictures of the orb that the web app ships, from the one original:
 *
 *   pnpm --filter @vyoh/tools-champion-assets orb
 *
 * The original is a PNG of 1.4 MB inside an SVG, which the share cards of the
 * api read. No page shows it larger than 320 CSS pixels.
 */
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const ORIGINAL = join(ROOT, 'apps/api/src/og/assets/orb-mark.svg');
const ASSETS = join(ROOT, 'apps/web/src/assets');
const PUBLIC = join(ROOT, 'apps/web/public');

const svg = await readFile(ORIGINAL, 'utf8');
const png = /href="data:image\/png;base64,([^"]+)"/.exec(svg)?.[1];
if (!png) throw new Error(`no PNG found in ${ORIGINAL}`);
const original = Buffer.from(png, 'base64');

/** A square cut out of the original, see-through where it reaches past the edge. */
async function square(left: number, top: number, size: number): Promise<Buffer> {
  const { width, height } = await sharp(original).metadata();
  const x = Math.max(0, left);
  const y = Math.max(0, top);
  const right = Math.min(width, left + size);
  const bottom = Math.min(height, top + size);
  return sharp(original)
    .extract({ left: x, top: y, width: right - x, height: bottom - y })
    .extend({
      left: x - left,
      top: y - top,
      right: left + size - right,
      bottom: top + size - bottom,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .png()
    .toBuffer();
}

// The swirl is in the middle of this one, because the orb on `/` turns around it.
const mark = await square(52, -43, 1150);
// Tighter around the ring, for the small sizes of a tab and a home screen.
const icon = await square(127, 32, 1000);

await mkdir(ASSETS, { recursive: true });

// The orb on `/`. At 60 the finest strands of the ring go. Of the browsers that
// the web app is built for, only Edge before 121 cannot read AVIF.
for (const width of [320, 480, 640]) {
  await sharp(mark)
    .resize(width)
    .avif({ quality: 70, effort: 9 })
    .toFile(join(ASSETS, `orb-${width}.avif`));
}

// Only the outline, for `OrbGlyph`, which fills it with the colour of the page.
for (const width of [128, 480]) {
  const { data, info } = await sharp(mark)
    .resize(width)
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (let i = 0; i < data.length; i += info.channels) data.fill(0, i, i + 3);
  await sharp(data, { raw: info })
    .avif({ quality: 50, effort: 9 })
    .toFile(join(ASSETS, `orb-shape-${width}.avif`));
}

// PNG, because not everything that reads an icon can read AVIF. With 256 colours
// it is a third of the size, and looks the same.
for (const width of [96, 192, 512]) {
  await sharp(icon)
    .resize(width)
    .png({ palette: true, quality: 90, effort: 10 })
    .toFile(join(PUBLIC, `vyoh-orb-${width}.png`));
}
