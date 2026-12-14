/** Map whose entries disappear after a fixed time to live (OTP codes, reset tokens). */
export class ExpiringStore {
  private readonly entries = new Map<string, { value: string; expiresAt: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  set(key: string, value: string): void {
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
  }

  get(key: string): string | undefined {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt < this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry?.value;
  }

  delete(key: string): void {
    this.entries.delete(key);
  }
}
