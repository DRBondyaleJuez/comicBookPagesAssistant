/** Rolling frame statistics for the performance overlay. */
export class FrameStats {
  private readonly samples: number[] = [];
  private next = 0;

  constructor(private readonly capacity = 120) {}

  add(ms: number): void {
    if (this.samples.length < this.capacity) this.samples.push(ms);
    else this.samples[this.next] = ms;
    this.next = (this.next + 1) % this.capacity;
  }

  get count(): number {
    return this.samples.length;
  }

  /** Mean of the samples (ms). */
  get mean(): number {
    return this.samples.length ? this.samples.reduce((a, b) => a + b, 0) / this.samples.length : 0;
  }

  /** The value `p` (0–1) of the samples fall under, such as 0.95. */
  percentile(p: number): number {
    if (!this.samples.length) return 0;
    const sorted = [...this.samples].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]!;
  }

  get max(): number {
    return this.samples.length ? Math.max(...this.samples) : 0;
  }

  /** How many samples are over `ms`. */
  countOver(ms: number): number {
    return this.samples.filter((s) => s > ms).length;
  }

  /** Frames per second from frame intervals (ms). */
  get fps(): number {
    const m = this.mean;
    return m > 0 ? 1000 / m : 0;
  }

  reset(): void {
    this.samples.length = 0;
    this.next = 0;
  }
}
