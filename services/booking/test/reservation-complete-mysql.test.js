import assert from "node:assert/strict";
import { after, test } from "node:test";

delete process.env.BOOKING_MEMORY_DB;

const { default: pool } = await import("../src/db.js");
const { default: reservationDao } = await import("../src/dao/reservation-dao.js");

const originalGetConnection = pool.getConnection;

after(async () => {
  pool.getConnection = originalGetConnection;
  await pool.end();
});

function captureCompletedIds(ids) {
  const calls = [];
  pool.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql, params) => {
      calls.push({ sql, params });
      if (String(sql).includes("SELECT r.id")) {
        return [ids.map((id) => ({ id }))];
      }
      return [{ affectedRows: 1 }];
    },
  });
  return calls;
}

test("updateStateToCompleted sends the current Prague date and time to MySQL", async () => {
  const ids = ["r1", "r2", "r3"];
  const calls = captureCompletedIds(ids);

  const completedCount = await reservationDao.updateStateToCompleted(new Date("2026-07-01T16:05:00Z"));

  assert.equal(completedCount, 3);
  assert.deepEqual(calls[0].params, ["2026-07-01", "2026-07-01", "18:05"]);
  assert.match(calls[0].sql, /SELECT r\.id/);
  assert.equal(calls.filter((call) => /SET state = 'completed'/.test(call.sql)).length, 3);
});

test("updateStateToCompleted switches to the next Prague day after midnight", async () => {
  const calls = captureCompletedIds([]);

  assert.equal(await reservationDao.updateStateToCompleted(new Date("2026-11-23T23:30:00Z")), 0);
  assert.deepEqual(calls[0].params, ["2026-11-24", "2026-11-24", "00:30"]);
});
