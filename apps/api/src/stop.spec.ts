import { once } from "node:events";
import { type Server, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@sentry/nestjs", () => ({ close: vi.fn(async () => true) }));

let stop: (signal: string) => void;
let exit: ReturnType<typeof vi.fn>;
let server: Server;
let address: string;
/** Of `/slow`, which waits until the test answers it. */
let slow: ServerResponse | undefined;

beforeEach(async () => {
  exit = vi.fn();
  vi.spyOn(process, "exit").mockImplementation(exit as unknown as typeof process.exit);
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  // The module listens to the signals as soon as it is loaded.
  const on = vi.spyOn(process, "on").mockReturnValue(process);
  vi.resetModules();
  const { closeWhenStopping } = await import("./stop.ts");
  stop = on.mock.calls.find(([name]) => name === "SIGTERM")?.[1] as typeof stop;
  on.mockRestore();

  slow = undefined;
  server = createServer((request, response) => {
    if (request.url === "/stream") response.write("data: first\n\n");
    else slow = response;
  });
  // The client closes an idle connection by itself when the server is about to,
  // and that would hide a connection that `stop` forgot.
  server.keepAliveTimeout = 60_000;
  closeWhenStopping(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  server.closeAllConnections();
  server.close();
});

describe("a signal to stop", () => {
  it("ends the live streams and waits for what is being answered", async () => {
    const stream = await fetch(`${address}/stream`, {
      headers: { accept: "text/event-stream" },
    });
    const answer = fetch(`${address}/slow`);
    await vi.waitFor(() => expect(slow).toBeDefined());
    // Its last resort would otherwise end the tests that come eight seconds later.
    vi.useFakeTimers({ toFake: ["setTimeout"] });

    stop("SIGTERM");
    // A second one changes nothing.
    stop("SIGTERM");

    expect(await stream.text()).toBe("data: first\n\n");
    await expect(fetch(address)).rejects.toThrow();
    expect(exit).not.toHaveBeenCalled();
    slow?.end("done");
    expect(await (await answer).text()).toBe("done");
    // Less than the five seconds after which it closes everything.
    await vi.waitFor(() => expect(exit).toHaveBeenCalled(), { timeout: 3_000 });
    expect(exit.mock.calls).toEqual([[0]]);
  });

  it("closes a request that takes longer than five seconds", async () => {
    const answer = fetch(`${address}/slow`).catch((error: unknown) => error);
    await vi.waitFor(() => expect(slow).toBeDefined());
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });

    stop("SIGTERM");
    await vi.advanceTimersByTimeAsync(5_000);

    expect(await answer).toBeInstanceOf(Error);
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
  });

  it("gives up with code 1 when something else hangs", async () => {
    const Sentry = await import("@sentry/nestjs");
    vi.mocked(Sentry.close).mockReturnValueOnce(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });

    stop("SIGTERM");
    await vi.advanceTimersByTimeAsync(8_000);

    expect(exit.mock.calls).toEqual([[1]]);
  });
});
