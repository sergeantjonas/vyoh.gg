import { execFileSync } from 'node:child_process';
import { expect, type Page, type Route, test } from '@playwright/test';

// `platform verify` starts both containers on an empty database, and says where they are.
const { api } = JSON.parse(process.env.CONTAINERS ?? '{}') as {
  api: { id: string; url: string };
};

const inApi = (...command: string[]) =>
  execFileSync('docker', ['exec', api.id, ...command], { encoding: 'utf8' });

// The built page asks the live api, which must not hear from a test.
const LIVE_API = 'https://api.vyoh.gg';
/** What this part answers comes from the database alone. Others ask Riot or Steam. */
const HOME = `${LIVE_API}/home/`;

/** The browser asks the container about the database, and nobody else about anything. */
async function keepInside(page: Page, baseURL = ''): Promise<void> {
  const { origin } = new URL(baseURL);
  await page.route('**/*', async (route: Route) => {
    const url = route.request().url();
    if (url.startsWith(`${origin}/`)) return route.continue();
    if (!url.startsWith(HOME)) return route.abort();
    const response = await route.fetch({ url: url.replace(LIVE_API, api.url) });
    return route.fulfill({
      response,
      headers: {
        ...response.headers(),
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
      },
    });
  });
}

test('the home page shows what is in the database', async ({ page, baseURL }) => {
  expect(inApi('node', 'apps/api/prisma/seed.ts')).toContain('Seeded 6 matches');
  // The account of the script is not on the site, and that of the home page has none yet.
  inApi(
    'node',
    '-e',
    `const { Client } = require('/app/apps/api/node_modules/pg');
     const db = new Client({ connectionString: process.env.DATABASE_URL });
     db.connect()
       .then(() => db.query(\`update "Summoner" set "tagLine" = 'Ahri' where "tagLine" = 'FAKE'\`))
       .then(() => db.end());`,
  );

  await keepInside(page, baseURL);
  await page.goto('/');
  const label = page.getByText('LoL matches', { exact: true });
  await expect(label.locator('..')).toContainText('6');
  // First away from the page, which would otherwise ask the live api again.
  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the api finds its model for faces, and the runtime of this processor', () => {
  // Without a face in the picture the answer is null, and without the model an error.
  const said = inApi(
    'node',
    '-e',
    `require('/app/apps/api/node_modules/reflect-metadata');
     const sharp = require('/app/apps/api/node_modules/sharp');
     const { FaceDetectionService } =
       require('/app/apps/api/dist/src/steam/enrichment/face-detection.service.js');
     sharp({ create: { width: 64, height: 64, channels: 3, background: 'white' } })
       .png().toBuffer()
       .then((picture) => new FaceDetectionService().detectBestFace(picture))
       .then((face) => console.log('found', face));`,
  );
  expect(said).toContain('found null');
});

test('nothing starts by itself with example secrets', () => {
  const said = execFileSync('docker', ['logs', api.id], { encoding: 'utf8' });
  expect(said).toContain('no work starts by itself in this process');
});
