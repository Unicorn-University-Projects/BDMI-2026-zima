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

function captureCompletedIds(ids, affectedRows = () => 1) {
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
      return [{ affectedRows: String(sql).startsWith("UPDATE reservations") ? affectedRows(params) : 1 }];
    },
  });
  return calls;
}

test("updateStateToCompleted sends the current Prague date and time to MySQL", async () => {
  const ids = ["r1", "r2", "r3"];
  const calls = captureCompletedIds(ids);

  const completedCount = await reservationDao.updateStateToCompleted(new Date("2026-07-01T16:05:00Z"));

  assert.equal(completedCount, 3);
  assert.deepEqual(calls[0].params, ["confirmed", "2026-07-01", "2026-07-01", "18:05"]);
  assert.match(calls[0].sql, /SELECT r\.id/);
  const updates = calls.filter((call) => String(call.sql).startsWith("UPDATE reservations "));
  assert.match(updates[0].sql, /^UPDATE reservations SET state = \? WHERE id = \? AND state = \?$/);
  assert.deepEqual(updates.map((call) => call.params), ids.map((id) => ["completed", id, "confirmed"]));
});

test("updateStateToCompleted switches to the next Prague day after midnight", async () => {
  const calls = captureCompletedIds([]);

  assert.equal(await reservationDao.updateStateToCompleted(new Date("2026-11-23T23:30:00Z")), 0);
  assert.deepEqual(calls[0].params, ["confirmed", "2026-11-24", "2026-11-24", "00:30"]);
});

test("cancelUnconfirmedAfterEnd cancels ended created reservations with reason and frees their slots", async () => {
  const calls = captureCompletedIds(["r1", "r2"], (params) => (params.includes("r2") ? 0 : 1));

  const cancelledCount = await reservationDao.cancelUnconfirmedAfterEnd(new Date("2026-11-23T10:00:00Z"));

  assert.equal(cancelledCount, 1);
  assert.deepEqual(calls[0].params, ["created", "2026-11-23", "2026-11-23", "11:00"]);
  const updates = calls.filter((call) => String(call.sql).startsWith("UPDATE reservations "));
  assert.equal(updates.length, 2);
  assert.match(
    updates[0].sql,
    /^UPDATE reservations SET state = \?, rejectionReason = \?, cancelledBy = \?, cancelledAt = \? WHERE id = \? AND state = \?$/,
  );
  const [state, reason, cancelledBy, cancelledAt, id, fromState] = updates[0].params;
  assert.deepEqual([state, reason, cancelledBy, id, fromState], [
    "cancelled",
    "Provozovatel rezervaci nepotvrdil do konce termínu.",
    "system_unconfirmed",
    "r1",
    "created",
  ]);
  assert.match(cancelledAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  const slotUpdates = calls.filter((call) => String(call.sql).includes("UPDATE reservation_slots"));
  assert.deepEqual(slotUpdates.map((call) => call.params), [[null, "r1"]]);
});
