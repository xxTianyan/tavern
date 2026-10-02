// There is one GPU, so model calls run one at a time. Reader-facing work ('high') always goes
// before background work ('low'); within a level, calls run in arrival order.
type Priority = 'high' | 'low';
interface Task {
  run: () => Promise<void>;
}

const queues: Record<Priority, Task[]> = { high: [], low: [] };
let busy = false;

function next(): void {
  if (busy) return;
  const task = queues.high.shift() ?? queues.low.shift();
  if (!task) return;
  busy = true;
  task.run().finally(() => {
    busy = false;
    next();
  });
}

export function withGpu<T>(fn: () => Promise<T>, priority: Priority = 'high'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    queues[priority].push({
      run: () => fn().then(resolve, reject),
    });
    next();
  });
}

// True when nothing is running or waiting.
export function gpuIdle(): boolean {
  return !busy && queues.high.length === 0 && queues.low.length === 0;
}
