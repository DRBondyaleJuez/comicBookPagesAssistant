/**
 * A least-recently-used cache with a memory budget. Entries report their own
 * size; when the total goes over budget the oldest entries are evicted
 * (and handed to `onEvict` so bitmaps can be closed), except those the
 * caller protects, such as images on the page being drawn.
 */
export class ByteLru<K, V> {
  private readonly map = new Map<K, { value: V; bytes: number }>();
  private total = 0;

  constructor(
    public maxBytes: number,
    private readonly sizeOf: (value: V) => number,
    private readonly onEvict: (key: K, value: V) => void = () => {},
  ) {}

  get bytes(): number {
    return this.total;
  }

  get size(): number {
    return this.map.size;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  /** The value, marked as just used. */
  get(key: K): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  /** The value without marking it used. */
  peek(key: K): V | undefined {
    return this.map.get(key)?.value;
  }

  /** Adds or replaces a value, then evicts down to the budget. */
  set(key: K, value: V, protect?: (key: K) => boolean): void {
    const old = this.map.get(key);
    if (old) {
      this.map.delete(key);
      this.total -= old.bytes;
      if (old.value !== value) this.onEvict(key, old.value);
    }
    const bytes = this.sizeOf(value);
    this.map.set(key, { value, bytes });
    this.total += bytes;
    this.trim((k) => k === key || !!protect?.(k));
  }

  delete(key: K): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    this.map.delete(key);
    this.total -= entry.bytes;
    this.onEvict(key, entry.value);
    return true;
  }

  /** Evicts least recently used entries until within budget; protected ones stay. Returns how many went. */
  trim(protect?: (key: K) => boolean): number {
    let evicted = 0;
    if (this.total <= this.maxBytes) return 0;
    for (const [key, entry] of this.map) {
      if (this.total <= this.maxBytes) break;
      if (protect?.(key)) continue;
      this.map.delete(key);
      this.total -= entry.bytes;
      this.onEvict(key, entry.value);
      evicted++;
    }
    return evicted;
  }

  clear(): void {
    for (const [key, entry] of this.map) this.onEvict(key, entry.value);
    this.map.clear();
    this.total = 0;
  }

  keys(): IterableIterator<K> {
    return this.map.keys();
  }
}
