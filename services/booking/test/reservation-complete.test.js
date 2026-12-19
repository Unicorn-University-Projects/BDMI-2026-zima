import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { GROUND, startBooking } from "./helpers.js";

const booking = await startBooking();
const { default: reservationDao } = await import("../src/dao/reservation-dao.js");
const { default: startCompleteReservationsJob } = await import("../src/jobs/complete-reservations-job.js");
const { hasSlotEnded } = await import("../src/utils/slot.js");

after(() => booking.close());
beforeEach(() => booking.reset());

function stateOf(date, startTime) {
  const reservation = [...booking.memoryStore.state.reservations.values()].find(
    (item) => item.date === date && item.startTime === startTime,
  );
  return reservation?.state;
}

function completeAt(isoTime) {
  return reservationDao.updateStateToCompleted(new Date(isoTime));
}

async function waitFor(condition) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (condition()) return;
    await sleep(20);
  }
  assert.fail("condition was not met in time");
}

test("updateStateToCompleted moves confirmed reservations whose slot has ended to completed", async () => {
  booking.reserve(GROUND.lipaCourt1, "2026-11-22", ["23:00"], "confirmed");
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["09:00", "10:00"], "confirmed");
  booking.reserve(GROUND.lipaCourt1, "2026-11-24", ["09:00"], "confirmed");

  const completedCount = await completeAt("2026-11-23T10:30:00+01:00");

  assert.equal(completedCount, 2);
  assert.equal(stateOf("2026-11-22", "23:00"), "completed");
  assert.equal(stateOf("2026-11-23", "09:00"), "completed");
  assert.equal(stateOf("2026-11-23", "10:00"), "confirmed");
  assert.equal(stateOf("2026-11-24", "09:00"), "confirmed");
});

test("updateStateToCompleted leaves created, cancelled and completed reservations unchanged", async () => {
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["07:00"], "created");
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["08:00"], "cancelled");
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["09:00"], "completed");

  assert.equal(await completeAt("2026-11-23T10:30:00+01:00"), 0);
  assert.equal(stateOf("2026-11-23", "07:00"), "created");
  assert.equal(stateOf("2026-11-23", "08:00"), "cancelled");
  assert.equal(stateOf("2026-11-23", "09:00"), "completed");
});

test("updateStateToCompleted completes a slot exactly when it ends and only once", async () => {
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["10:00"], "confirmed");

  assert.equal(await completeAt("2026-11-23T10:59:00+01:00"), 0);
  assert.equal(stateOf("2026-11-23", "10:00"), "confirmed");

  assert.equal(await completeAt("2026-11-23T11:00:00+01:00"), 1);
  assert.equal(stateOf("2026-11-23", "10:00"), "completed");

  assert.equal(await completeAt("2026-11-23T11:30:00+01:00"), 0);
});

test("updateStateToCompleted uses Prague summer time", async () => {
  booking.reserve(GROUND.lipaCourt1, "2026-07-01", ["17:00", "18:00"], "confirmed");

  assert.equal(await completeAt("2026-07-01T16:30:00Z"), 1);
  assert.equal(stateOf("2026-07-01", "17:00"), "completed");
  assert.equal(stateOf("2026-07-01", "18:00"), "confirmed");
});

test("hasSlotEnded ends the last slot of the day at midnight", () => {
  assert.equal(hasSlotEnded("2026-11-23", "23:00", new Date("2026-11-23T23:59:00+01:00")), false);
  assert.equal(hasSlotEnded("2026-11-23", "23:00", new Date("2026-11-24T00:00:00+01:00")), true);
});

test("the job completes ended reservations right after start and then on every tick", async (t) => {
  t.mock.method(console, "log", () => {});
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["08:00"], "confirmed");

  const job = startCompleteReservationsJob(20);
  try {
    await job.firstRun;
    assert.equal(stateOf("2026-11-23", "08:00"), "completed");

    booking.reserve(GROUND.lipaCourt2, "2026-11-23", ["09:00"], "confirmed");
    await waitFor(() => stateOf("2026-11-23", "09:00") === "completed");
  } finally {
    job.stop();
  }
});

test("the job survives a database error and tries again on the next tick", async (t) => {
  const errorLog = t.mock.method(console, "error", () => {});
  let calls = 0;
  t.mock.method(reservationDao, "updateStateToCompleted", async () => {
    calls += 1;
    if (calls === 1) throw new Error("connect ECONNREFUSED");
    return 0;
  });

  const job = startCompleteReservationsJob(20);
  try {
    await job.firstRun;
    assert.equal(errorLog.mock.callCount(), 1);
    await waitFor(() => calls >= 2);
  } finally {
    job.stop();
  }
});

test("the job never runs two passes at the same time", async (t) => {
  let calls = 0;
  t.mock.method(reservationDao, "updateStateToCompleted", async () => {
    calls += 1;
    await sleep(150);
    return 0;
  });

  const job = startCompleteReservationsJob(10);
  try {
    await sleep(100);
    assert.equal(calls, 1);
  } finally {
    job.stop();
    await job.firstRun;
  }
});

function reservationAt(date, startTime) {
  return [...booking.memoryStore.state.reservations.values()].find(
    (item) => item.date === date && item.startTime === startTime,
  );
}

function cancelUnconfirmedAt(isoTime) {
  return reservationDao.cancelUnconfirmedAfterEnd(new Date(isoTime));
}

test("cancelUnconfirmedAfterEnd cancels created reservations whose slot has ended", async () => {
  booking.reserve(GROUND.lipaCourt1, "2026-11-22", ["23:00"], "created");
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["09:00"], "created");
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["10:00"], "created");
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["08:00"], "confirmed");
  booking.reserve(GROUND.lipaCourt1, "2026-11-24", ["09:00"], "created");

  assert.equal(await cancelUnconfirmedAt("2026-11-23T10:30:00+01:00"), 2);

  for (const [date, startTime] of [["2026-11-22", "23:00"], ["2026-11-23", "09:00"]]) {
    const reservation = reservationAt(date, startTime);
    assert.equal(reservation.state, "cancelled");
    assert.equal(reservation.cancelledBy, "system_unconfirmed");
    assert.equal(reservation.rejectionReason, "Provozovatel rezervaci nepotvrdil do konce termínu.");
    assert.ok(reservation.cancelledAt);
  }
  assert.equal(stateOf("2026-11-23", "10:00"), "created");
  assert.equal(stateOf("2026-11-23", "08:00"), "confirmed");
  assert.equal(stateOf("2026-11-24", "09:00"), "created");
});

test("cancelUnconfirmedAfterEnd cancels a slot exactly when it ends and only once", async () => {
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["10:00"], "created");

  assert.equal(await cancelUnconfirmedAt("2026-11-23T10:59:00+01:00"), 0);
  assert.equal(stateOf("2026-11-23", "10:00"), "created");

  assert.equal(await cancelUnconfirmedAt("2026-11-23T11:00:00+01:00"), 1);
  assert.equal(stateOf("2026-11-23", "10:00"), "cancelled");

  assert.equal(await cancelUnconfirmedAt("2026-11-23T11:30:00+01:00"), 0);
});

test("the job also cancels unconfirmed reservations after their slot", async (t) => {
  t.mock.method(console, "log", () => {});
  booking.reserve(GROUND.lipaCourt1, "2026-11-23", ["08:00"], "created");
  booking.reserve(GROUND.lipaCourt2, "2026-11-23", ["08:00"], "confirmed");

  const job = startCompleteReservationsJob(60_000);
  try {
    await job.firstRun;
    const cancelled = [...booking.memoryStore.state.reservations.values()].find(
      (item) => item.sportsGroundId === GROUND.lipaCourt1,
    );
    const completed = [...booking.memoryStore.state.reservations.values()].find(
      (item) => item.sportsGroundId === GROUND.lipaCourt2,
    );
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.cancelledBy, "system_unconfirmed");
    assert.equal(completed.state, "completed");
  } finally {
    job.stop();
  }
});
