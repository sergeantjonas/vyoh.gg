import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { Client } from "pg";
import { afterAll, beforeAll, describe, test } from "vitest";
import { type Throwaway, startPostgres, withClient } from "./postgres.mts";

const TEMPORARY = "node_modules/.tmp";
const BUILT = `${TEMPORARY}/api-build/src`;
/** `outside.cjs` makes crons due two seconds after the api listens. */
const PAST_THE_CRONS_MS = 6_000;
const PRISMA_CONNECTIONS = 7;

let postgres: Throwaway;
beforeAll(async () => {
  buildApi();
  postgres = await startPostgres();
});
afterAll(() => postgres.stop());

/** In a folder of its own, because `dist` belongs to `pnpm dev`. */
function buildApi() {
  const tsconfig = `${TEMPORARY}/tsconfig.api-build.json`;
  const config = `${TEMPORARY}/nest-cli.json`;
  mkdirSync(TEMPORARY, { recursive: true });
  writeFileSync(
    tsconfig,
    JSON.stringify({
      extends: "../../tsconfig.build.json",
      compilerOptions: { outDir: "./api-build" },
    })
  );
  writeFileSync(
    config,
    readFileSync("nest-cli.json", "utf8").replaceAll('"dist/src"', `"${BUILT}"`)
  );
  // Nest reads both from the folder that it runs in.
  execFileSync("node_modules/.bin/nest", ["build", "-p", tsconfig, "-c", config]);
}

/** A database with every table, and a row that an hourly job deletes. */
async function makeDatabase(): Promise<string> {
  const url = await postgres.make();
  await promisify(execFile)("node_modules/.bin/prisma", ["migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url, CHECKPOINT_DISABLE: "1" },
  });
  await withClient(url, (db) =>
    db.query(
      `insert into "WebVitalSample"
         (id, name, value, rating, route, "formFactor", "navigationType", "recordedAt")
       values ('old', 'LCP', 1, 'good', '/', 'desktop', 'navigate', '2020-01-01')`
    )
  );
  return url;
}

async function findPort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

/** The built api in a process of its own, from another folder than its own. */
async function startApi(url: string, env: Record<string, string> = {}) {
  const port = await findPort();
  const address = `http://127.0.0.1:${port}`;
  const child = spawn(
    process.execPath,
    [
      "--require",
      path.resolve("test/database/outside.cjs"),
      path.resolve(BUILT, "main.js"),
    ],
    {
      cwd: tmpdir(),
      env: {
        PATH: process.env.PATH,
        TZ: "Europe/Brussels",
        DATABASE_URL: url,
        PORT: String(port),
        RIOT_API_KEY: "example",
        STEAM_API_KEY: "example",
        OWNER_GITHUB_USER_ID: "1",
        GITHUB_OAUTH_CLIENT_ID: "example",
        GITHUB_OAUTH_CLIENT_SECRET: "example",
        SESSION_SECRET: "example",
        BUILD_COMMIT: "abc1234",
        ...env,
      },
    }
  );
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (data) => {
      output += data;
    });
  }
  const ended = new Promise<number | string | null>((resolve) => {
    child.on("close", (code, signal) => resolve(code ?? signal));
  });
  const until = async (words: string) => {
    while (!output.includes(words)) {
      if (child.exitCode !== null) throw new Error(`the api ended:\n${output}`);
      await sleep(20);
    }
  };
  await until("api listening on");
  return {
    address,
    said: () => output,
    until,
    ended,
    stop: () => {
      child.kill("SIGTERM");
      return ended;
    },
  };
}

/** Everything that was ever inserted, changed or deleted, once nobody is connected. */
const countWrites = (url: string) =>
  withClient(url, async (db) => {
    const ask = async (sql: string) => Number((await db.query(sql)).rows[0].n);
    const others = `select count(*) as n from pg_stat_activity
      where datname = current_database() and pid <> pg_backend_pid()`;
    while ((await ask(others)) > 0) await sleep(50);
    return ask(`select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) as n
      from pg_stat_user_tables`);
  });

describe.concurrent("the api", () => {
  test.for([
    ["as a check", { DEPLOY_CHECK: "true" }],
    ["with example secrets", { EXAMPLE_SECRETS: "true" }],
  ] as const)("%s calls nobody and writes nothing", async ([_how, env], { expect }) => {
    const url = await makeDatabase();
    const before = await countWrites(url);

    const api = await startApi(url, env);
    const answer = await fetch(`${api.address}/health`);
    await sleep(PAST_THE_CRONS_MS);

    expect(await answer.json()).toEqual({
      status: "ok",
      commit: "abc1234",
      deployNumber: null,
    });
    expect(await api.stop()).toBe(0);
    expect(api.said()).not.toContain("called ");
    expect(await countWrites(url)).toBe(before);
  });

  test("starts its jobs once it listens, and stops while they run", async ({
    expect,
  }) => {
    const url = await makeDatabase();
    const before = await countWrites(url);

    const api = await startApi(url);
    await api.until("called api.steampowered.com");
    await api.until("syncing ");
    // Nobody out there answers, so the jobs go on until they are cut off.
    const live = await fetch(`${api.address}/status/stream`, {
      headers: { accept: "text/event-stream" },
    });
    await sleep(PAST_THE_CRONS_MS);
    const since = performance.now();
    const code = await api.stop();

    expect(code).toBe(0);
    expect(performance.now() - since).toBeLessThan(4_000);
    expect(await live.text()).toContain("snapshot");
    const said = api.said();
    expect(said.indexOf("api listening on")).toBeLessThan(said.indexOf("called "));
    // The hourly job: this is what the two tests above would see of a cron.
    expect(await countWrites(url)).toBeGreaterThan(before);
  });

  test("answers what was asked before it was told to stop", async ({ expect }) => {
    const url = await makeDatabase();
    const api = await startApi(url, { DEPLOY_CHECK: "true" });
    const lock = new Client({ connectionString: url });
    await lock.connect();
    await lock.query(`begin; lock table "PatchVersion"`);

    const answers = Array.from({ length: 10 }, () => fetch(`${api.address}/lol/patches`));
    const waiting = `select from pg_locks where not granted and relation = '"PatchVersion"'::regclass`;
    while ((await lock.query(waiting)).rowCount !== PRISMA_CONNECTIONS) await sleep(20);
    // Every connection of Prisma waits now, and the database itself is fine.
    expect((await fetch(`${api.address}/health`)).status).toBe(200);
    const code = api.stop();
    await api.until("stopping");
    await expect(fetch(`${api.address}/health`)).rejects.toThrow();
    await lock.end();
    const since = performance.now();

    for (const answer of answers) expect((await answer).status).toBe(200);
    expect(await code).toBe(0);
    // Its connection would otherwise stay open for three seconds, until the client
    // closes it.
    expect(performance.now() - since).toBeLessThan(2_500);
  });

  test("says so when its database is away, and when it is back", async ({ expect }) => {
    const url = await makeDatabase();
    const api = await startApi(url, { DEPLOY_CHECK: "true", DEPLOY_NUMBER: "7" });
    const health = async () => {
      const answer = await fetch(`${api.address}/health`);
      return { code: answer.status, ...((await answer.json()) as object) };
    };
    const { pathname, href } = new URL(url);
    const name = pathname.slice(1);
    const admin = href.replace(pathname, "/postgres");
    const build = { commit: "abc1234", deployNumber: 7 };

    await withClient(admin, async (db) => {
      await db.query(`alter database ${name} allow_connections false`);
      await db.query(
        `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${name}'`
      );
      expect(await health()).toEqual({
        code: 503,
        status: "the database does not answer",
        ...build,
      });
      await db.query(`alter database ${name} allow_connections true`);
    });

    expect(await health()).toEqual({ code: 200, status: "ok", ...build });
    expect(await api.stop()).toBe(0);
  });

  test("finds its model for faces from any folder", async ({ expect }) => {
    const service = path.resolve(BUILT, "steam/enrichment/face-detection.service.js");
    const sharp = path.resolve("node_modules/sharp");
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        "-e",
        `require(${JSON.stringify(require.resolve("reflect-metadata"))});
         const { FaceDetectionService } = require(${JSON.stringify(service)});
         require(${JSON.stringify(sharp)})({ create: { width: 64, height: 64, channels: 3, background: "white" } })
           .png().toBuffer()
           .then((picture) => new FaceDetectionService().detectBestFace(picture))
           .then((face) => console.log("found", face));`,
      ],
      { cwd: tmpdir() }
    );
    expect(stdout).toContain("found null");
  });
});
