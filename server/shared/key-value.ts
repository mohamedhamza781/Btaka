/**
 * Short-lived shared state: OTP codes, reset tokens and request counters
 * (Story 13). Every operation is atomic. A Redis adapter implements the same
 * port so several instances can share it.
 */
export interface KeyValueStore {
  set(key: string, value: string, ttlMs: number): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
  /** Deletes the key only if it holds `value`; true for exactly one caller. */
  takeIfEquals(key: string, value: string): Promise<boolean>;
  /** Adds one to a counter whose lifetime starts with its first increment. */
  increment(key: string, ttlMs: number): Promise<{ count: number; ttlMs: number }>;
}

const SWEEP_SIZE = 10_000;

export class MemoryKeyValueStore implements KeyValueStore {
  private readonly entries = new Map<string, { value: string; expiresAt: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  async set(key: string, value: string, ttlMs: number): Promise<void> {
    if (this.entries.size > SWEEP_SIZE) {
      for (const [k, e] of this.entries) if (e.expiresAt < this.now()) this.entries.delete(k);
    }
    this.entries.set(key, { value, expiresAt: this.now() + ttlMs });
  }

  async get(key: string): Promise<string | null> {
    return this.read(key)?.value ?? null;
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }

  async takeIfEquals(key: string, value: string): Promise<boolean> {
    if (this.read(key)?.value !== value) return false;
    this.entries.delete(key);
    return true;
  }

  async increment(key: string, ttlMs: number): Promise<{ count: number; ttlMs: number }> {
    const entry = this.read(key);
    const count = entry ? Number(entry.value) + 1 : 1;
    const expiresAt = entry?.expiresAt ?? this.now() + ttlMs;
    if (entry) entry.value = String(count);
    else void this.set(key, String(count), ttlMs);
    return { count, ttlMs: expiresAt - this.now() };
  }

  private read(key: string) {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt < this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }
}

let active: KeyValueStore = new MemoryKeyValueStore();

/** Called once at startup when a shared store is configured. */
export function useKeyValueStore(store: KeyValueStore): void {
  active = store;
}

export const keyValue: KeyValueStore = {
  set: (key, value, ttlMs) => active.set(key, value, ttlMs),
  get: (key) => active.get(key),
  delete: (key) => active.delete(key),
  takeIfEquals: (key, value) => active.takeIfEquals(key, value),
  increment: (key, ttlMs) => active.increment(key, ttlMs),
};
