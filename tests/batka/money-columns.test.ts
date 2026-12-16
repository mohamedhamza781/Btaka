import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const schema = readFileSync(new URL("../../prisma/schema.prisma", import.meta.url), "utf8");
const client = readFileSync(
  new URL("../../server/adapters/prisma/client.ts", import.meta.url),
  "utf8",
);

const lower = (name: string) => name[0].toLowerCase() + name.slice(1);

describe("Story 21: exact money", () => {
  it("ac_21_1 every money column is an exact decimal that the client returns as a number", () => {
    const money = /(fee|amount|rate|price)/i;
    let found = 0;
    for (const [, model, body] of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
      for (const [, field, type] of body.matchAll(/^\s+(\w+)\s+(Float|Decimal)\??/gm)) {
        if (!money.test(field)) continue;
        found += 1;
        assert.equal(type, "Decimal", `${model}.${field} must be Decimal`);
        const block = client.slice(client.indexOf(`      ${lower(model)}: {`));
        assert.ok(
          block.includes(`${field}: { needs: { ${field}: true }`) ||
            block.includes(`${field}: {\n          needs: { ${field}: true }`) ||
            block.includes(`${field}: {\r\n          needs: { ${field}: true }`),
          `${model}.${field} has no number conversion in client.ts`,
        );
      }
    }
    assert.ok(found >= 13, `only ${found} money columns were checked`);
  });
});
