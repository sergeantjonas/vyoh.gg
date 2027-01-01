// Asks whether the version before this change can live with its migrations. The
// old version has to run on the new tables whenever someone goes back to it.
//
//   pnpm --filter @vyoh/api db:check            since this branch left main, and on
//                                               GitHub since the commit before
//   pnpm --filter @vyoh/api db:check <commit>   since that commit, such as the live one
//
// Dropping a column takes two merges: first the schema and the code go without
// it, and once that is live a migration drops it.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { look, misfits } from './fits.mts';
import { startPostgres, withClient } from './postgres.mts';

const API_ROOT = join(import.meta.dirname, '../..');
const REPO_ROOT = join(API_ROOT, '../..');
const FILE = 'migration.sql';

/**
 * Compares two folders with a `schema.prisma` and `migrations/`, and returns
 * what is wrong with the second one, as one sentence for each.
 */
export async function checkMigrations(before: string, now: string): Promise<string[]> {
  const old = migrationsIn(before);
  const touched = old.filter((name) => read(now, name) !== read(before, name));
  if (touched.length > 0) {
    return touched.map((name) => `${name} is on main already, and was changed or removed`);
  }
  const added = migrationsIn(now).filter((name) => !old.includes(name));
  if (added.length === 0) return [];

  const postgres = await startPostgres();
  const folder = mkdtempSync(join(tmpdir(), 'vyoh-migrations-'));
  try {
    cpSync(before, folder, { recursive: true });
    const known = await postgres.make();
    const schema = ['--to-schema', join(folder, 'schema.prisma'), '--script'];
    const tables = run('node_modules/.bin/prisma', [
      ...['migrate', 'diff', '--from-empty', ...schema],
    ]);
    await withClient(known, (db) => db.query(tables));
    const wanted = await withClient(known, look);

    const database = await postgres.make();
    if (old.length > 0) migrate(folder, database);
    // The schema can differ from its own migrations, and this change did not do that.
    const accepted = misfits(wanted, await withClient(database, look));
    const found: string[] = [];
    // One by one, because a column that is dropped and made again lost its data.
    for (const name of added) {
      cpSync(join(now, 'migrations', name), join(folder, 'migrations', name), {
        recursive: true,
      });
      migrate(folder, database);
      for (const sentence of misfits(wanted, await withClient(database, look))) {
        if (accepted.includes(sentence)) continue;
        accepted.push(sentence);
        found.push(`after ${name}, ${sentence}`);
      }
    }
    return found;
  } finally {
    postgres.stop();
    rmSync(folder, { recursive: true });
  }
}

function migrationsIn(folder: string): string[] {
  const root = join(folder, 'migrations');
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .filter((name) => existsSync(join(root, name, FILE)))
    .sort();
}

function read(folder: string, name: string): string | undefined {
  const file = join(folder, 'migrations', name, FILE);
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined;
}

function migrate(folder: string, url: string): void {
  run(process.execPath, ['prisma/migrate.mts', folder], { DATABASE_URL: url });
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv = {}): string {
  return execFileSync(command, args, {
    cwd: API_ROOT,
    encoding: 'utf8',
    env: { ...process.env, CHECKPOINT_DISABLE: '1', ...env },
    // What went wrong is in the error too.
    stdio: 'pipe',
  });
}

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: 'pipe' }).trim();
}

/** The version that has to go on with the migrations of this checkout. */
export function commitBefore(): string {
  const event = process.env.GITHUB_EVENT_PATH;
  if (event === undefined) return git('merge-base', 'HEAD', 'origin/main');
  // A push can bring several commits, so GitHub says what was before all of them. The
  // event of a pull request has that field too, with its own previous commit. There the
  // first parent of the merge commit is its base branch.
  const isPush = process.env.GITHUB_EVENT_NAME === 'push';
  const commit = isPush
    ? JSON.parse(readFileSync(event, 'utf8')).before
    : git('rev-parse', 'HEAD^1');
  try {
    git('cat-file', '-e', `${commit}^{commit}`);
  } catch {
    // The checkout on GitHub has only the newest commits.
    git('fetch', '--depth=1', 'origin', commit);
  }
  return commit;
}

/** What the version at a commit cannot live with, in this checkout. */
export async function checkSince(commit: string): Promise<string[]> {
  const before = mkdtempSync(join(tmpdir(), 'vyoh-before-'));
  try {
    const archive = execFileSync(
      'git',
      ['archive', `${commit}:apps/api/prisma`, 'schema.prisma', 'migrations'],
      { cwd: REPO_ROOT, maxBuffer: 64 * 1024 * 1024 },
    );
    execFileSync('tar', ['-x', '-C', before], { input: archive });
    return await checkMigrations(before, join(API_ROOT, 'prisma'));
  } finally {
    rmSync(before, { recursive: true });
  }
}

async function main(): Promise<void> {
  const commit = process.argv[2] || commitBefore();
  const found = await checkSince(commit);
  if (found.length === 0) {
    console.log(`The migrations fit ${commit.slice(0, 7)}.`);
    return;
  }
  console.error(`The version at ${commit.slice(0, 7)} cannot live with this:`);
  for (const sentence of found) console.error(`- ${sentence}`);
  process.exitCode = 1;
}

if (import.meta.main) await main();
