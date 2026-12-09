import assert from "node:assert/strict";
import { after, test } from "node:test";

delete process.env.BOOKING_MEMORY_DB;

const { default: pool } = await import("../src/db.js");
const ensureSchemaModule = await import("../src/dao/ensure-schema.js");
const ensureSchema = ensureSchemaModule.default;
const { hasCancelledAtColumn } = ensureSchemaModule;

const originalExecute = pool.execute;

after(async () => {
  pool.execute = originalExecute;
  await pool.end();
});

test("ensureSchema falls back when ALTER is denied and column is missing", async () => {
  let alterAttempted = false;
  pool.execute = async (sql) => {
    const text = sql.trim();
    if (text.includes("information_schema.COLUMNS")) return [[]];
    if (text.startsWith("ALTER TABLE reservations")) {
      alterAttempted = true;
      throw Object.assign(new Error("ALTER denied"), {
        code: "ER_TABLEACCESS_DENIED_ERROR",
        errno: 1142,
      });
    }
    throw new Error(`Unexpected query: ${sql}`);
  };

  // Modul si cacheuje ready – v tomto souboru běží jen tento scénář jako první.
  const result = await ensureSchema();
  assert.equal(alterAttempted, true);
  assert.equal(result.hasCancelledAt, false);
  assert.equal(hasCancelledAtColumn(), false);
});
