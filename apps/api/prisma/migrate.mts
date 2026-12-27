// Runs the migrations that the database does not have yet: at every start of
// the api's container, and for `pnpm db:deploy`.
//
// `prisma migrate deploy` alone waits for a table without end, and refuses every
// later migration once one has failed, also when nothing of it is left. This
// waits two seconds for a table, and clears a failed migration from Prisma's
// list when that migration was a transaction of its own. After a run that was
// killed it clears nothing: Postgres can have completed what it was sent.
//
// Exit codes: 0 when all is done, 75 when a table stayed in use and nothing has
// changed, and 1 for everything else.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "pg";
import { hasOwnTransaction } from "./own-transaction.mts";

const PRISMA = join(import.meta.dirname, "../node_modules/.bin/prisma");

/** Any number, as long as every version of this script has the same one. */
const RUN_LOCK = 20261227;
/** What Prisma itself holds while it changes something. */
const PRISMA_LOCK = 72707369;

const TRIES = 5;
const PAUSE_SECONDS = 5;
const TABLE_IN_USE = 75;
/** Waited too long, or waited for someone who waited for this migration. */
const IN_USE_CODES = ["55P03", "40P01"];

// The second one ends a statement whose client was killed, within a second.
// Otherwise Postgres goes on with it, and the next run waits for that.
const SESSION = "-c lock_timeout=2s -c client_connection_check_interval=1s";

type Target = {
  db: Client;
  url: string;
  /** With `schema.prisma` and `migrations/`. */
  folder: string;
};

async function migrate(target: Target): Promise<number> {
  const cutOff = await listUnfinished(target.db);
  if (cutOff.length > 0) {
    for (const { name } of cutOff) console.error(byHand(name));
    return 1;
  }
  const before = await countFinished(target.db);
  for (let left = TRIES - 1; ; left -= 1) {
    const { status, output } = prisma(target, "migrate", "deploy");
    if (status === 0) {
      console.log(withoutLog(output));
      return 0;
    }
    const code = explain(output);
    // Without a code the connection went away, perhaps after the COMMIT.
    if (code === "" || !(await clearFailed(target))) return 1;
    if (!IN_USE_CODES.includes(code)) return 1;
    if (left === 0) break;
    console.log(`A table is in use. Trying again in ${PAUSE_SECONDS} seconds.`);
    await sleep(PAUSE_SECONDS * 1_000);
  }
  if ((await countFinished(target.db)) === before) {
    console.error("A table stayed in use, so nothing has changed.");
    return TABLE_IN_USE;
  }
  console.error("A table stayed in use. The migrations before that one did run.");
  return 1;
}

/** After an error from Postgres. Returns `false` when someone has to look. */
async function clearFailed(target: Target): Promise<boolean> {
  for (const { name } of await listUnfinished(target.db)) {
    const file = join(target.folder, "migrations", name, "migration.sql");
    if (!hasOwnTransaction(readFileSync(file, "utf8"))) {
      console.error(byHand(name));
      return false;
    }
    const { status, output } = prisma(
      target,
      "migrate",
      "resolve",
      "--rolled-back",
      name
    );
    if (status !== 0) {
      console.error(withoutLog(output));
      return false;
    }
  }
  return true;
}

async function listUnfinished(db: Client): Promise<{ name: string }[]> {
  // Postgres can still be busy with the last statement of a run that was killed.
  await db.query("select pg_advisory_lock($1)", [PRISMA_LOCK]);
  await db.query("select pg_advisory_unlock($1)", [PRISMA_LOCK]);
  if (!(await hasList(db))) return [];
  const { rows } = await db.query(
    `select migration_name as name from _prisma_migrations
      where finished_at is null and rolled_back_at is null order by started_at`
  );
  return rows;
}

async function countFinished(db: Client): Promise<number> {
  if (!(await hasList(db))) return 0;
  const { rowCount } = await db.query(
    "select from _prisma_migrations where finished_at is not null"
  );
  return rowCount ?? 0;
}

/** Prisma makes its list with the first migration. */
async function hasList(db: Client): Promise<boolean> {
  const { rows } = await db.query(
    "select to_regclass('_prisma_migrations') is not null as is_there"
  );
  return rows[0].is_there;
}

function prisma(
  target: Target,
  ...command: string[]
): { status: number | null; output: string } {
  const { status, stdout, stderr, error } = spawnSync(
    PRISMA,
    [...command, "--schema", join(target.folder, "schema.prisma")],
    {
      cwd: join(import.meta.dirname, ".."),
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      env: {
        ...process.env,
        DATABASE_URL: withSession(target.url),
        // The only place where the reason can be read. Prisma writes it to its
        // list, which the transaction that just failed refuses.
        RUST_LOG: "quaint=debug",
        DEBUG: "prisma:schemaEngine:stderr",
        // It would ask Prisma's server for a newer version.
        CHECKPOINT_DISABLE: "1",
      },
    }
  );
  if (error) throw error;
  return { status, output: `${stdout}${stderr}` };
}

function withSession(url: string): string {
  const address = new URL(url);
  const own = address.searchParams.get("options");
  address.searchParams.set("options", own ? `${own} ${SESSION}` : SESSION);
  // Postgres clients differ in whether a plus is a space.
  address.search = address.search.replaceAll("+", "%20");
  return address.href;
}

/** Says what went wrong, and returns the code that Postgres gave it. */
function explain(output: string): string {
  const code = /Database error code: (\w{5})/.exec(output)?.[1];
  if (code === undefined) {
    console.error(withoutLog(output));
    return "";
  }
  const name = [...output.matchAll(/^Applying migration `(.+)`$/gm)].at(-1)?.[1];
  // In the log the line ends are written out, and the quotes are escaped.
  const said = /Database error:(?:\\n|\n)(.+?)(?:\\n|\n)/.exec(output)?.[1];
  console.error(`${name} failed with ${code}. ${said?.replace(/\\+"/g, '"')}`);
  return code;
}

function withoutLog(output: string): string {
  return output
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.startsWith("prisma:"))
    .join("\n");
}

function byHand(name: string): string {
  return `${name} did not finish, and what it changes can be there, or a part of it. No migration runs until someone has looked. When nothing of it is there, run \`prisma migrate resolve --rolled-back ${name}\`. When all of it is there, run the same with \`--applied\`.`;
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error("There is no DATABASE_URL, so nothing to migrate.");
const db = new Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
await db.connect();
try {
  // Two runs wait for each other. The lock ends with the connection.
  await db.query("select pg_advisory_lock($1)", [RUN_LOCK]);
  const folder = process.argv[2] ?? import.meta.dirname;
  process.exitCode = await migrate({ db, url, folder });
} finally {
  await db.end();
}
