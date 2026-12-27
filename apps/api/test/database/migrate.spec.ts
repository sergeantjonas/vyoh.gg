import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "pg";
import { afterAll, beforeAll, describe, test } from "vitest";
import { type Throwaway, startPostgres, withClient } from "./postgres.mts";

const FIRST = { "20270101000000_first": "BEGIN;\nCREATE TABLE note (id int);\nCOMMIT;" };
const NEXT = {
  "20270103000000_next": "BEGIN;\nALTER TABLE note ADD next int;\nCOMMIT;",
};

let postgres: Throwaway;
const folders: string[] = [];
beforeAll(async () => {
  postgres = await startPostgres();
});
afterAll(() => {
  postgres.stop();
  for (const folder of folders) rmSync(folder, { recursive: true });
});

function start(url: string, migrations: Record<string, string>) {
  const folder = mkdtempSync(path.join(tmpdir(), "vyoh-migrate-"));
  folders.push(folder);
  writeFileSync(
    path.join(folder, "schema.prisma"),
    'datasource db {\n  provider = "postgresql"\n}\n'
  );
  for (const [name, sql] of Object.entries(migrations)) {
    mkdirSync(path.join(folder, "migrations", name), { recursive: true });
    writeFileSync(path.join(folder, "migrations", name, "migration.sql"), sql);
  }
  // A group of its own, so `kill` also ends the Prisma that it started.
  const child = spawn(process.execPath, ["prisma/migrate.mts", folder], {
    env: { ...process.env, DATABASE_URL: url },
    detached: true,
  });
  let output = "";
  child.stdout.on("data", (data) => {
    output += data;
  });
  child.stderr.on("data", (data) => {
    output += data;
  });
  return {
    folder,
    said: () => output,
    kill: () => process.kill(-(child.pid as number), "SIGKILL"),
    ended: new Promise<{ code: number | null; output: string }>((resolve) => {
      child.on("close", (code) => resolve({ code, output }));
    }),
  };
}

const migrate = (url: string, migrations: Record<string, string>) =>
  start(url, migrations).ended;

const columnsOf = (url: string) =>
  withClient(url, async (db) => {
    const { rows } = await db.query(
      `select column_name as name from information_schema.columns
        where table_name = 'note' order by ordinal_position`
    );
    return rows.map(({ name }) => name);
  });

/** Reads the table without ending its transaction, as the nightly dump does. */
async function hold(url: string, table = "note") {
  const db = new Client({ connectionString: url });
  await db.connect();
  await db.query(`begin; lock table ${table} in access share mode`);
  return db;
}

async function until(isSo: () => boolean | Promise<boolean>) {
  while (!(await isSo())) await sleep(50);
}

describe.concurrent("migrate", () => {
  test("runs all migrations of the api, and then has nothing to do", async ({
    expect,
  }) => {
    const url = await postgres.make();
    const run = () =>
      new Promise<{ code: number | null; output: string }>((resolve) => {
        const child = spawn(process.execPath, ["prisma/migrate.mts"], {
          env: { ...process.env, DATABASE_URL: url },
        });
        let output = "";
        child.stdout.on("data", (data) => {
          output += data;
        });
        child.on("close", (code) => resolve({ code, output }));
      });

    expect(await run()).toMatchObject({
      code: 0,
      output: expect.stringContaining("successfully applied"),
    });
    expect(await run()).toMatchObject({
      code: 0,
      output: expect.stringContaining("No pending migrations"),
    });
  });

  test("one that fails halfway leaves nothing, and runs once it is corrected", async ({
    expect,
  }) => {
    const url = await postgres.make();
    const wrong =
      "BEGIN;\nALTER TABLE note ADD a int;\nALTER TABLE nope ADD a int;\nCOMMIT;";

    const { code, output } = await migrate(url, {
      ...FIRST,
      "20270102000000_half": wrong,
    });

    expect(code).toBe(1);
    expect(output).toContain(
      '20270102000000_half failed with 42P01. ERROR: relation "nope" does not exist'
    );
    expect(await columnsOf(url)).toEqual(["id"]);

    const right = wrong.replace("nope ADD a", "note ADD b");
    const again = { ...FIRST, "20270102000000_half": right, ...NEXT };
    expect(await migrate(url, again)).toMatchObject({ code: 0 });
    expect(await columnsOf(url)).toEqual(["id", "a", "b", "next"]);
  });

  test("another one can take the place of one that failed", async ({ expect }) => {
    const url = await postgres.make();
    const wrong =
      "BEGIN;\nALTER TABLE note ADD a int;\nALTER TABLE nope ADD a int;\nCOMMIT;";
    await migrate(url, { ...FIRST, "20270102000000_half": wrong });

    expect(await migrate(url, { ...FIRST, ...NEXT })).toMatchObject({ code: 0 });
    expect(await columnsOf(url)).toEqual(["id", "next"]);
  });

  test("one without a transaction is left for someone to look at", async ({ expect }) => {
    const url = await postgres.make();
    const half = "ALTER TABLE note ADD a int;\nALTER TABLE nope ADD a int;";
    const all = { ...FIRST, "20270102000000_half": half, ...NEXT };

    const first = await migrate(url, all);
    const second = await migrate(url, all);
    // Correcting the file does not say what is in the database.
    const corrected = `BEGIN;\n${half.replace("nope ADD a", "note ADD b")}\nCOMMIT;`;
    const third = await migrate(url, { ...all, "20270102000000_half": corrected });

    for (const { code, output } of [first, second, third]) {
      expect(code).toBe(1);
      expect(output).toContain("20270102000000_half did not finish");
      expect(output).toContain("migrate resolve --rolled-back 20270102000000_half");
    }
    expect(await columnsOf(url)).toEqual(["id", "a"]);
  });

  test("waits for a table that is in use", async ({ expect }) => {
    const url = await postgres.make();
    await migrate(url, FIRST);
    const dump = await hold(url);

    const running = start(url, { ...FIRST, ...NEXT });
    await until(() => running.said().includes("A table is in use. Trying again"));
    expect(await columnsOf(url)).toEqual(["id"]);
    await dump.end();

    expect(await running.ended).toMatchObject({ code: 0 });
    expect(await columnsOf(url)).toEqual(["id", "next"]);
  });

  test("gives up on one that stays in use, and never holds up a visitor for long", async ({
    expect,
  }) => {
    const url = await postgres.make();
    await migrate(url, FIRST);
    const dump = await hold(url);

    const running = start(url, { ...FIRST, ...NEXT });
    let hasEnded = false;
    void running.ended.then(() => {
      hasEnded = true;
    });
    let longest = 0;
    await withClient(url, async (visitor) => {
      while (!hasEnded) {
        const since = performance.now();
        await visitor.query("select * from note");
        longest = Math.max(longest, performance.now() - since);
        await sleep(50);
      }
    });
    const { code, output } = await running.ended;

    expect(code).toBe(75);
    expect(output).toContain("A table stayed in use, so nothing has changed.");
    // Two seconds, and room for a slow machine. Without a limit on waiting for the
    // table a visitor waits for as long as it is in use.
    expect(longest).toBeLessThan(10_000);
    await dump.end();
    expect(await migrate(url, { ...FIRST, ...NEXT })).toMatchObject({ code: 0 });
    expect(await columnsOf(url)).toEqual(["id", "next"]);
  });

  test("does not say that nothing has changed when an earlier one did run", async ({
    expect,
  }) => {
    const url = await postgres.make();
    const other = "BEGIN;\nCREATE TABLE other (id int);\nCOMMIT;";
    await migrate(url, { ...FIRST, "20270101000001_other": other });
    const dump = await hold(url, "other");

    const { code, output } = await migrate(url, {
      ...FIRST,
      "20270101000001_other": other,
      ...NEXT,
      "20270104000000_blocked": "BEGIN;\nALTER TABLE other ADD a int;\nCOMMIT;",
    });

    expect(code).toBe(1);
    expect(output).toContain("The migrations before that one did run.");
    await dump.end();
  });

  test("one that fails on the data runs after a repair with an earlier date", async ({
    expect,
  }) => {
    const url = await postgres.make();
    const row = "BEGIN;\nINSERT INTO note VALUES (NULL);\nCOMMIT;";
    const strict = "BEGIN;\nALTER TABLE note ALTER id SET NOT NULL;\nCOMMIT;";
    const all = {
      ...FIRST,
      "20270101000001_row": row,
      "20270102000000_strict": strict,
    };
    expect(await migrate(url, all)).toMatchObject({
      code: 1,
      output: expect.stringContaining("20270102000000_strict failed with 23502"),
    });

    const repair = "BEGIN;\nUPDATE note SET id = 1 WHERE id IS NULL;\nCOMMIT;";
    expect(
      await migrate(url, { ...all, "20270101000002_repair": repair, ...NEXT })
    ).toMatchObject({ code: 0 });
    expect(await columnsOf(url)).toEqual(["id", "next"]);
  });

  describe("after a run that was killed", () => {
    const resolve = (url: string, folder: string, as: string) =>
      execFileSync(
        "node_modules/.bin/prisma",
        [
          "migrate",
          "resolve",
          as,
          "20270102000000_slow",
          "--schema",
          `${folder}/schema.prisma`,
        ],
        { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" }
      );
    const isWaiting = (url: string, type: string) => () =>
      withClient(url, async (db) => {
        const { rowCount } = await db.query(
          `select from pg_stat_activity
            where wait_event_type = $1 and datname = current_database() and state = 'active'`,
          [type]
        );
        return rowCount === 1;
      });

    test("someone has to look, and it ended within seconds", async ({ expect }) => {
      const url = await postgres.make();
      const pace = "BEGIN;\nCREATE TABLE pace AS SELECT 60 AS seconds;\nCOMMIT;";
      const slow =
        "BEGIN;\nALTER TABLE note ADD a int;\nSELECT pg_sleep(seconds) FROM pace;\nCOMMIT;";
      const all = {
        ...FIRST,
        "20270101000001_pace": pace,
        "20270102000000_slow": slow,
        ...NEXT,
      };
      const running = start(url, all);
      await until(isWaiting(url, "Timeout"));

      running.kill();
      const since = performance.now();
      const next = await migrate(url, all);

      expect(performance.now() - since).toBeLessThan(40_000);
      expect(next.code).toBe(1);
      expect(next.output).toContain("20270102000000_slow did not finish");
      expect(await columnsOf(url)).toEqual(["id"]);
      await withClient(url, (db) => db.query("update pace set seconds = 0"));
      resolve(url, running.folder, "--rolled-back");
      expect(await migrate(url, all)).toMatchObject({ code: 0 });
      expect(await columnsOf(url)).toEqual(["id", "a", "next"]);
    });

    test("it never runs twice when Postgres completed it", async ({ expect }) => {
      const url = await postgres.make();
      const counter = "BEGIN;\nCREATE TABLE counter AS SELECT 0 AS n;\nCOMMIT;";
      const slow = "BEGIN;\nLOCK TABLE note;\nUPDATE counter SET n = n + 1;\nCOMMIT;";
      const all = {
        ...FIRST,
        "20270101000001_counter": counter,
        "20270102000000_slow": slow,
        ...NEXT,
      };
      await migrate(url, { ...FIRST, "20270101000001_counter": counter });
      const dump = await hold(url);
      const running = start(url, all);
      await until(isWaiting(url, "Lock"));

      running.kill();
      await dump.end();
      const next = await migrate(url, all);

      expect(next.code).toBe(1);
      expect(next.output).toContain("20270102000000_slow did not finish");
      resolve(url, running.folder, "--applied");
      expect(await migrate(url, all)).toMatchObject({ code: 0 });
      const { rows } = await withClient(url, (db) => db.query("select n from counter"));
      expect(rows).toEqual([{ n: 1 }]);
    });
  });

  test("an older version leaves newer migrations alone", async ({ expect }) => {
    const url = await postgres.make();
    await migrate(url, { ...FIRST, ...NEXT });

    expect(await migrate(url, FIRST)).toMatchObject({ code: 0 });
    expect(await columnsOf(url)).toEqual(["id", "next"]);
  });

  test("two at the same time both end well", async ({ expect }) => {
    const url = await postgres.make();
    const all = {
      ...FIRST,
      "20270102000000_slow": "BEGIN;\nSELECT pg_sleep(3);\nCOMMIT;",
    };

    const runs = await Promise.all([migrate(url, all), migrate(url, all)]);

    expect(runs.map(({ code }) => code)).toEqual([0, 0]);
  });
});
