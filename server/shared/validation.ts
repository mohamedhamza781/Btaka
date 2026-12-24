import type { RequestHandler } from "express";
import { z } from "zod";

/**
 * Request validation (AC 9.x). Every route declares its schemas; anything not
 * declared (body, query or params) must be empty.
 */
const nothing = z.strictObject({});

export interface RequestSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

export function validate(schemas: RequestSchemas = {}): RequestHandler<Record<string, string>> {
  const handler: RequestHandler<Record<string, string>> = (req, res, next) => {
    for (const part of ["params", "query", "body"] as const) {
      const parsed = (schemas[part] ?? nothing).safeParse(req[part] ?? {});
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const unknownKeys = issue.code === "unrecognized_keys" ? issue.keys[0] : undefined;
        res.status(400).json({
          ok: false,
          error: "ValidationError",
          field: String(issue.path[0] ?? unknownKeys ?? part),
          messageAr: "البيانات المدخلة غير صالحة",
          issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), code: i.code })),
        });
        return;
      }
      req[part] = parsed.data as never;
    }
    next();
  };
  return Object.assign(handler, { isValidator: true });
}

// ---------- shared field types
export const text = (max: number) => z.string().trim().max(max);
export const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
export const password = z.string().max(200);
export const phone = z.string().max(20);
/** A contact phone that must carry at least 7 digits and only phone characters. */
export const contactPhone = z
  .string()
  .max(20)
  .refine((v) => /^[+\d\s()-]+$/.test(v) && v.replace(/\D/g, "").length >= 7);
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const dateTime = z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)));
export const governorate = z.enum([
  "NORTH_GAZA",
  "GAZA",
  "MIDDLE_AREA",
  "KHAN_YUNIS",
  "RAFAH",
]);

/** Non-negative finite number; accepts numeric strings, treats "" as absent. */
export const amount = z.preprocess(
  (v) => (typeof v === "string" ? (v.trim() === "" ? undefined : Number(v)) : v),
  z.number().finite().min(0).max(1_000_000),
);

export const address = z.strictObject({
  governorate,
  city: text(80),
  area: text(120),
  neighborhood: text(120),
  details: text(300),
});

export const party = z.strictObject({ name: text(120), phone: contactPhone, address });
export const contact = z.strictObject({ name: text(120), phone });
export const receiptUrl = z.string().max(3_000_000).nullish();

export const idParams = <K extends string>(key: K) =>
  z.strictObject({ [key]: id } as Record<K, typeof id>);
