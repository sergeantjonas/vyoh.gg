import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseCheck } from "./database-check.service";

afterEach(() => vi.unstubAllEnvs());

describe("DatabaseCheck", () => {
  it("does not wait for a database that hangs, and asks it only once", async () => {
    let connections = 0;
    const hanging = createServer(() => {
      connections += 1;
    }).listen(0, "127.0.0.1");
    await once(hanging, "listening");
    const { port } = hanging.address() as AddressInfo;
    vi.stubEnv("DATABASE_URL", `postgresql://a:b@127.0.0.1:${port}/c`);
    const database = new DatabaseCheck();

    const since = performance.now();
    expect(await Promise.all([database.answers(), database.answers()])).toEqual([
      false,
      false,
    ]);
    expect(performance.now() - since).toBeLessThan(1_500);
    expect(connections).toBe(1);

    await database.onModuleDestroy();
    hanging.close();
  });
});
