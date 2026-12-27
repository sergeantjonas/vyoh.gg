import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "pg";

/** The one of `compose.prod.yaml`. */
const IMAGE = "postgres:16-alpine";
const READY_MS = 30_000;

export type Throwaway = {
  /** Makes an empty database and returns its address. */
  make: () => Promise<string>;
  stop: () => void;
};

/** A Postgres of its own with its data in memory. The one of `pnpm dev` is never touched. */
export async function startPostgres(): Promise<Throwaway> {
  const id = docker(
    ...["run", "--detach", "--rm", "--publish", "127.0.0.1::5432"],
    ...["--tmpfs", "/var/lib/postgresql/data", "--env", "POSTGRES_PASSWORD=local"],
    ...[IMAGE, "-c", "fsync=off", "-c", "max_connections=200"]
  );
  const stop = () => void docker("rm", "--force", "--volumes", id);
  const port = docker("port", id, "5432").split(":").at(-1);
  const urlOf = (name: string) => `postgresql://postgres:local@127.0.0.1:${port}/${name}`;
  try {
    await untilReady(urlOf("postgres"));
  } catch (error) {
    stop();
    throw error;
  }
  let made = 0;
  return {
    stop,
    make: async () => {
      made += 1;
      const name = `made_${made}`;
      await withClient(urlOf("postgres"), (db) => db.query(`create database ${name}`));
      return urlOf(name);
    },
  };
}

export async function withClient<T>(
  url: string,
  use: (db: Client) => Promise<T>
): Promise<T> {
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    return await use(db);
  } finally {
    await db.end();
  }
}

// While the image sets itself up, its Postgres listens on a socket only. So the
// first answer over TCP comes from the one that stays.
async function untilReady(url: string): Promise<void> {
  const deadline = Date.now() + READY_MS;
  for (;;) {
    try {
      await withClient(url, (db) => db.query("select 1"));
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await sleep(100);
    }
  }
}

function docker(...args: string[]): string {
  return execFileSync("docker", args, { encoding: "utf8" }).trim();
}
