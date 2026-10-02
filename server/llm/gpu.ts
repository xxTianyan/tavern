// There is one GPU, so model calls run one at a time, in arrival order.
let tail: Promise<unknown> = Promise.resolve();
let busy = false;

export function gpuBusy(): boolean {
  return busy;
}

export function withGpu<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(async () => {
    busy = true;
    try {
      return await fn();
    } finally {
      busy = false;
    }
  });
  tail = run.catch(() => {});
  return run;
}
