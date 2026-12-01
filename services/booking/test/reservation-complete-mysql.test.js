import assert from "node:assert/strict";
import { after, test } from "node:test";

delete process.env.BOOKING_MEMORY_DB;

const { default: pool } = await import("../src/db.js");
const { default: reservationDao } = await import("../src/dao/reservation-dao.js");

const originalExecute = pool.execute;

after(async () => {
  pool.execute = originalExecute;
  await pool.end();
});

function captureExecute(affectedRows) {
  const calls = [];
  pool.execute = async (sql, params) => {
    calls.push({ sql, params });
    return [{ affectedRows }];
  };
  return calls;
}

test("updateStateToCompleted sends the current Prague date and time to MySQL", async () => {
  const calls = captureExecute(3);

  const completedCount = await reservationDao.updateStateToCompleted(new Date("2026-07-01T16:05:00Z"));

  assert.equal(completedCount, 3);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, ["2026-07-01", "2026-07-01", "18:05"]);
  assert.match(calls[0].sql, /SET state = 'completed'/);
  assert.match(calls[0].sql, /WHERE state = 'confirmed'/);
});

test("updateStateToCompleted switches to the next Prague day after midnight", async () => {
  const calls = captureExecute(0);

  assert.equal(await reservationDao.updateStateToCompleted(new Date("2026-11-23T23:30:00Z")), 0);
  assert.deepEqual(calls[0].params, ["2026-11-24", "2026-11-24", "00:30"]);
});
