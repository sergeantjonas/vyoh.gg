// sharp and resvg run on the libuv threadpool, which DNS lookups share. If they
// fill it, a fetch that needs a new connection waits for its lookup behind them
// and times out. Four is one per core on the server; the container's pool
// (UV_THREADPOOL_SIZE in the Dockerfile) is larger, so threads stay free for
// lookups.
//
// Everything heavy has to come through here, not only the image proxy: with the
// larger pool and enrichment's face detection left out, a burst of images took
// 39 s instead of 9.
export const IMAGE_WORK_SLOTS = 4;

let running = 0;
const visitors: Array<() => void> = [];
const background: Array<() => void> = [];

// Hands a finished task's slot straight to the next one. Bottleneck would do,
// but it starts every job from a timer, and those gaps cost a burst of small
// images about 8% of its throughput.
async function inSlot<T>(queue: Array<() => void>, task: () => Promise<T>): Promise<T> {
  if (running < IMAGE_WORK_SLOTS) running++;
  else await new Promise<void>((resolve) => queue.push(resolve));
  try {
    return await task();
  } finally {
    const next = visitors.shift() ?? background.shift();
    if (next) next();
    else running--;
  }
}

// A visitor is waiting for this image or share card.
export function runImageWork<T>(task: () => Promise<T>): Promise<T> {
  return inSlot(visitors, task);
}

// No visitor is waiting. Takes a slot only when no visitor's image wants it, so
// it can wait for as long as a burst lasts.
export function runBackgroundImageWork<T>(task: () => Promise<T>): Promise<T> {
  return inSlot(background, task);
}
