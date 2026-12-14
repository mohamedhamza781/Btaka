/** Failed-login limiter (AC 7.1, 13.2, 15.2). */
import { keyValue } from "../../shared/key-value.ts";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ADDRESS = 5;
const MAX_PER_ACCOUNT = 10;

/**
 * Counts the attempt before it is evaluated, so parallel guesses cannot all
 * pass the check.
 */
export async function takeAttempt(key: string, max = MAX_PER_ADDRESS): Promise<boolean> {
  const { count } = await keyValue.increment(`attempts:${key}`, WINDOW_MS);
  return count <= max;
}

/** One login attempt: limited per address first, then for the account as a whole. */
export async function takeLoginAttempt(account: string, address: string): Promise<boolean> {
  return (await takeAttempt(`${account}:${address}`)) && takeAttempt(account, MAX_PER_ACCOUNT);
}

export async function clearLoginAttempts(account: string, address: string): Promise<void> {
  await keyValue.delete(`attempts:${account}:${address}`);
  await keyValue.delete(`attempts:${account}`);
}
