/** Failed-login limiter (AC 7.1, 13.2). */
import { keyValue } from "../../shared/key-value.ts";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

/**
 * Counts the attempt before it is evaluated, so parallel guesses cannot all
 * pass the check. A successful attempt clears the counter.
 */
export async function takeAttempt(key: string): Promise<boolean> {
  const { count } = await keyValue.increment(`attempts:${key}`, WINDOW_MS);
  return count <= MAX_FAILURES;
}

export async function clearAttempts(key: string): Promise<void> {
  await keyValue.delete(`attempts:${key}`);
}
