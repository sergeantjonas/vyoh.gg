import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { Logger } from "@nestjs/common";
import { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DatabaseCheck } from "./database-check.service";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("DatabaseCheck", () => {
  it("says once that the database is away, and once that it is back", async () => {
    const query = vi.spyOn(Pool.prototype, "query") as ReturnType<typeof vi.fn>;
    const error = vi.spyOn(Logger.prototype, "error").mockReturnValue();
    const log = vi.spyOn(Logger.prototype, "log").mockReturnValue();
    const database = new DatabaseCheck();

    const answers: boolean[] = [];
    for (const isThere of [true, false, false, true, true]) {
      if (isThere) query.mockResolvedValueOnce({ rows: [] });
      else query.mockRejectedValueOnce(new Error("refused"));
      answers.push(await database.answers());
    }

    expect(answers).toEqual([true, false, false, true, true]);
    expect(error).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledOnce();
  });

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
