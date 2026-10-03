// Text appears at a reading pace, however fast the model streams it: a fast model (9B, DeepSeek)
// otherwise races the page down faster than it can be read. The speed is remembered per device.
export type Speed = 'slow' | 'normal' | 'fast' | 'instant';

// Characters per second.
const RATES: Record<Speed, number> = { slow: 10, normal: 20, fast: 40, instant: Infinity };
const KEY = 'textSpeed';

export function getSpeed(): Speed {
  try {
    const s = localStorage.getItem(KEY);
    return s && s in RATES ? (s as Speed) : 'normal';
  } catch {
    return 'normal';
  }
}

export function setSpeed(speed: Speed): void {
  try {
    if (speed === 'normal') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, speed);
  } catch {
    // Private mode: just not remembered.
  }
}

type Event = { type: string; text?: string };

// Holds back a stream's events and hands them to `handle` at the reading pace: token text a few
// characters at a time, and every other event (the saved beat, an error) only once the text before
// it has been shown, so the finished beat doesn't jump in ahead of the text.
export class Pacer<E extends Event> {
  private queue: E[] = [];
  private budget = 0;
  private last = 0;
  private frame = 0;
  private all = false;
  private drained: (() => void) | null = null;

  constructor(private handle: (e: E) => void) {}

  push = (e: E) => {
    this.queue.push(e);
    if (!this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.step);
    }
  };

  // Shows everything still held back at once (stopped, or the connection dropped).
  flush() {
    this.all = true;
    this.step(performance.now());
  }

  // Resolves once everything received has been shown.
  drain(): Promise<void> {
    if (!this.queue.length) return Promise.resolve();
    return new Promise((r) => (this.drained = r));
  }

  private step = (now: number) => {
    const rate = this.all ? Infinity : RATES[getSpeed()];
    this.budget += ((now - this.last) / 1000) * rate;
    this.last = now;
    while (this.queue.length) {
      const e = this.queue[0];
      if (e.type !== 'token' || !e.text) {
        this.queue.shift();
        this.handle(e);
        continue;
      }
      const chars = Array.from(e.text);
      const n = Math.floor(Math.min(this.budget, chars.length));
      if (n === 0) break;
      this.budget -= n;
      if (n === chars.length) {
        this.queue.shift();
        this.handle(e);
      } else {
        this.queue[0] = { ...e, text: chars.slice(n).join('') };
        this.handle({ ...e, text: chars.slice(0, n).join('') });
      }
    }
    if (this.queue.length) {
      this.frame = requestAnimationFrame(this.step);
      return;
    }
    // Waiting for the model doesn't save up speed for later.
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.budget = 0;
    this.drained?.();
    this.drained = null;
  };
}
