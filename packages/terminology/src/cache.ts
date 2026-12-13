/**
 * Answers kept in memory for 24 hours (specification, "Terminology"): the same search or lookup
 * is asked of the server once a day at most. The oldest answers go first past `maxEntries`, so
 * memory stays bounded. Failures are not kept.
 */
export const DAY = 24 * 60 * 60 * 1000;

export class TtlCache<T> {
  private readonly entries = new Map<string, { readonly value: T; readonly expires: number }>();

  constructor(
    private readonly ttl = DAY,
    private readonly maxEntries = 10_000,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) return undefined;
    if (entry.expires <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expires: this.now() + this.ttl });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done === true) break;
      this.entries.delete(oldest.value);
    }
  }

  get size(): number {
    return this.entries.size;
  }
}
