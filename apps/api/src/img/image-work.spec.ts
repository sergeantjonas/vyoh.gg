import { describe, expect, it, vi } from "vitest";
import { IMAGE_WORK_SLOTS, runBackgroundImageWork, runImageWork } from "./image-work";

// Tasks that finish when the test says so, recording the order they started in.
function heldTasks() {
  const started: string[] = [];
  const finish: Array<() => void> = [];
  const task = (name: string) => () => {
    started.push(name);
    return new Promise<string>((resolve) => finish.push(() => resolve(name)));
  };
  return { started, finish, task };
}

async function drain(finish: Array<() => void>, all: Promise<unknown>): Promise<void> {
  let done = false;
  void all.finally(() => {
    done = true;
  });
  await vi.waitFor(() => {
    finish.shift()?.();
    expect(done).toBe(true);
  });
}

describe("image work slots", () => {
  it("shares one limit between visitors' images and background work", async () => {
    const { started, finish, task } = heldTasks();
    const all = Promise.all(
      Array.from({ length: IMAGE_WORK_SLOTS + 2 }, (_, i) =>
        i % 2 === 0 ? runImageWork(task(`${i}`)) : runBackgroundImageWork(task(`${i}`))
      )
    );

    await vi.waitFor(() => expect(started).toHaveLength(IMAGE_WORK_SLOTS));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toHaveLength(IMAGE_WORK_SLOTS);

    finish.shift()?.();
    await vi.waitFor(() => expect(started).toHaveLength(IMAGE_WORK_SLOTS + 1));
    await drain(finish, all);
  });

  it("gives a freed slot to a visitor's image before queued background work", async () => {
    const { started, finish, task } = heldTasks();
    const busy = Array.from({ length: IMAGE_WORK_SLOTS }, () =>
      runImageWork(task("busy"))
    );
    await vi.waitFor(() => expect(started).toHaveLength(IMAGE_WORK_SLOTS));
    const background = runBackgroundImageWork(task("background"));
    const visitor = runImageWork(task("visitor"));

    finish.shift()?.();
    await vi.waitFor(() => expect(started).toHaveLength(IMAGE_WORK_SLOTS + 1));
    expect(started.at(-1)).toBe("visitor");
    await drain(finish, Promise.all([...busy, background, visitor]));
  });

  it("frees the slot when a task fails", async () => {
    const failures = Array.from({ length: IMAGE_WORK_SLOTS }, () =>
      runImageWork(() => Promise.reject(new Error("decode failed")))
    );
    // One takes over a failed task's slot, the other finds it free afterwards.
    const queued = runImageWork(async () => "queued");
    for (const failure of failures)
      await expect(failure).rejects.toThrow("decode failed");
    await expect(queued).resolves.toBe("queued");
    await expect(runImageWork(async () => "next")).resolves.toBe("next");
  });
});
