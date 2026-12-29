/**
 * Moves the login accounts (stores, couriers, staff, customers) between two databases.
 *
 *   export:  OLD_DATABASE_URL=... npx tsx scripts/copy-accounts.ts export
 *   import:  NEW_DATABASE_URL=... npx tsx scripts/copy-accounts.ts import
 *
 * The URLs are read from the environment and the dump stays in `.local/accounts.json`
 * (git-ignored) on the machine running the script; nothing is printed except row counts.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";

const FILE = ".local/accounts.json";
const TABLES = ["merchant", "merchantAgreement", "courier", "staffUser", "customer"] as const;

function client(envName: string) {
  const url = process.env[envName];
  if (!url) throw new Error(`Set ${envName} first`);
  return new PrismaClient({ datasources: { db: { url } } });
}

async function exportAccounts() {
  const db = client("OLD_DATABASE_URL");
  const dump: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    dump[t] = await (db[t] as unknown as { findMany(): Promise<unknown[]> }).findMany();
    console.log(`${t}: ${dump[t].length}`);
  }
  mkdirSync(".local", { recursive: true });
  writeFileSync(FILE, JSON.stringify(dump));
  await db.$disconnect();
  console.log(`Saved to ${FILE}`);
}

async function importAccounts() {
  const db = client("NEW_DATABASE_URL");
  const dump = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, Array<Record<string, unknown>>>;
  for (const t of TABLES) {
    const rows = dump[t].map((r) =>
      Object.fromEntries(
        Object.entries(r).map(([k, v]) => [k, typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? new Date(v) : v]),
      ),
    );
    const { count } = await (db[t] as unknown as {
      createMany(a: { data: unknown[]; skipDuplicates: boolean }): Promise<{ count: number }>;
    }).createMany({ data: rows, skipDuplicates: true });
    console.log(`${t}: ${count} of ${rows.length} imported`);
  }
  await db.$disconnect();
}

const mode = process.argv[2];
if (mode === "export") await exportAccounts();
else if (mode === "import") await importAccounts();
else console.log("Usage: copy-accounts.ts export|import");
