import assert from "node:assert/strict";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { ATHLETE, GROUND, OPERATOR, startBooking } from "./helpers.js";

let booking;

before(async () => {
  booking = await startBooking();
});

beforeEach(() => {
  booking.reset();
});

after(async () => {
  await booking.close();
});

function seedReservation({
  sportsGroundId = GROUND.lipaCourt1,
  date,
  startTime,
  state = "created",
  athleteId = ATHLETE["X-User-Id"],
} = {}) {
  const id = randomUUID();
  booking.memoryStore.state.reservations.set(id, {
    id,
    sportsGroundId,
    athleteId,
    date,
    startTime,
    startTimeList: [startTime],
    slotList: [{ startTime, price: 300 }],
    price: 300,
    state,
    note: null,
    rejectionReason: null,
    cancelledBy: null,
    cancelledAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: null,
  });
  return id;
}

test("athlete can cancel exactly 24h before slot start and gets cancelledAt", async () => {
  booking.clock.setNow("2026-11-23T10:00:00+01:00");
  const id = seedReservation({ date: "2026-11-24", startTime: "10:00", state: "confirmed" });

  const result = await booking.call("/reservation/cancel", { body: { id } });

  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.reservation.state, "cancelled");
  assert.equal(result.body.reservation.rejectionReason, null);
  assert.equal(result.body.reservation.cancelledBy, "athlete");
  assert.ok(result.body.reservation.cancelledAt);
  assert.match(result.body.reservation.cancelledAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(booking.memoryStore.state.reservations.get(id).cancelledAt, result.body.reservation.cancelledAt);

  const loaded = await booking.call(`/reservation/get?id=${id}`);
  assert.equal(loaded.status, 200);
  assert.equal(loaded.body.reservation.cancelledAt, result.body.reservation.cancelledAt);
  assert.equal(result.body.reservation.sportsGroundName, "Tenisový kurt č. 1");
  assert.ok(result.body.reservation.venueContact?.venueId);
});

test("cancellation audit records status changes and does not block on audit errors", async (t) => {
  const records = [];
  const auditState = { status: 201 };
  const auditServer = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    records.push({ path: req.url, systemKey: req.headers["x-system-key"], body: JSON.parse(body) });
    res.writeHead(auditState.status, { "Content-Type": "application/json" });
    res.end("{}");
  });
  await new Promise((resolve) => auditServer.listen(0, "127.0.0.1", resolve));

  const previousAuditUrl = process.env.AUDIT_URL;
  const previousSystemKey = process.env.SYSTEM_KEY;
  booking.clock.setNow("2026-11-23T10:00:00+01:00");
  process.env.AUDIT_URL = `http://127.0.0.1:${auditServer.address().port}`;
  process.env.SYSTEM_KEY = "booking-test-system-key";
  const errorLog = t.mock.method(console, "error", () => {});
  try {
    const id = seedReservation({ date: "2026-11-24", startTime: "10:00", state: "confirmed" });
    const first = await booking.call("/reservation/cancel", { body: { id } });

    assert.equal(first.status, 200);
    assert.deepEqual(records[0], {
      path: "/audit/create",
      systemKey: "booking-test-system-key",
      body: {
        entityType: "reservation",
        entityId: id,
        action: "status_change",
        userId: ATHLETE["X-User-Id"],
        changes: { status: { from: "confirmed", to: "cancelled" }, cancelledBy: "athlete" },
      },
    });

    auditState.status = 500;
    const secondId = seedReservation({ date: "2026-11-24", startTime: "11:00", state: "confirmed" });
    const second = await booking.call("/reservation/cancel", { body: { id: secondId } });

    assert.equal(second.status, 200);
    assert.equal(booking.memoryStore.state.reservations.get(secondId).state, "cancelled");
    assert.equal(records.length, 2);
    assert.equal(errorLog.mock.calls.length, 1);
  } finally {
    auditServer.closeAllConnections();
    await new Promise((resolve) => auditServer.close(resolve));
    if (previousAuditUrl === undefined) delete process.env.AUDIT_URL;
    else process.env.AUDIT_URL = previousAuditUrl;
    if (previousSystemKey === undefined) delete process.env.SYSTEM_KEY;
    else process.env.SYSTEM_KEY = previousSystemKey;
  }
});

test("athlete cancel 23h59m before slot fails with venueContact", async () => {
  booking.clock.setNow("2026-11-23T10:01:00+01:00");
  const id = seedReservation({ date: "2026-11-24", startTime: "10:00", state: "created" });

  const result = await booking.call("/reservation/cancel", { body: { id } });

  assert.equal(result.status, 409);
  assert.equal(result.body.code, "reservation/cancel/tooLate");
  assert.equal(
    result.body.message,
    "Rezervaci lze zrušit nejpozději 24 hodin před začátkem slotu.",
  );
  assert.equal(result.body.venueContact?.name, "Sport Park Lípa");
  assert.equal(booking.memoryStore.state.reservations.get(id).state, "created");
});

test("cancelled slot is free in getAvailability and can be rebooked", async () => {
  booking.clock.setNow("2026-11-23T10:00:00+01:00");
  const date = "2099-06-01";
  const id = seedReservation({ date, startTime: "11:00", state: "confirmed" });

  const cancelled = await booking.call("/reservation/cancel", { body: { id } });
  assert.equal(cancelled.status, 200);

  const availability = await booking.call(
    `/sportsGround/getAvailability?sportsGroundId=${GROUND.lipaCourt1}&date=${date}`,
  );
  assert.equal(availability.status, 200);
  const slot = availability.body.slotList.find((item) => item.startTime === "11:00");
  assert.equal(slot.status, "free");

  const created = await booking.call("/reservation/create", {
    body: {
      sportsGroundId: GROUND.lipaCourt1,
      date,
      startTime: "11:00",
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
});

test("repeat cancel and completed cancel are rejected; foreign athlete forbidden", async () => {
  booking.clock.setNow("2026-11-23T10:00:00+01:00");
  const cancelledId = seedReservation({
    date: "2026-11-26",
    startTime: "12:00",
    state: "cancelled",
  });
  const repeat = await booking.call("/reservation/cancel", { body: { id: cancelledId } });
  assert.equal(repeat.status, 409);
  assert.equal(repeat.body.code, "reservation/cancel/invalidState");

  const completedId = seedReservation({
    date: "2026-11-26",
    startTime: "13:00",
    state: "completed",
  });
  const completed = await booking.call("/reservation/cancel", { body: { id: completedId } });
  assert.equal(completed.status, 409);

  const foreignId = seedReservation({
    sportsGroundId: GROUND.lipaCourt2,
    date: "2026-11-26",
    startTime: "14:00",
    athleteId: "other-athlete",
  });
  const foreign = await booking.call("/reservation/cancel", { body: { id: foreignId } });
  assert.equal(foreign.status, 403);

  const missing = await booking.call("/reservation/cancel", {
    body: { id: "00000000-0000-4000-8000-000000000099" },
  });
  assert.equal(missing.status, 404);
});

test("listMine returns enriched reservations for athlete", async () => {
  seedReservation({ date: "2026-11-25", startTime: "09:00" });
  const result = await booking.call("/reservation/listMine");
  assert.equal(result.status, 200);
  assert.equal(result.body.itemList.length, 1);
  assert.equal(result.body.itemList[0].sportsGroundName, "Tenisový kurt č. 1");
  assert.equal(result.body.itemList[0].venueName, "Sport Park Lípa");
  assert.ok(result.body.itemList[0].venueContact);

  const operatorForbidden = await booking.call("/reservation/listMine", {
    headers: OPERATOR,
  });
  assert.equal(operatorForbidden.status, 403);
});

test("operator cancel requires reason and skips 24h window", async () => {
  booking.clock.setNow("2026-11-23T20:00:00+01:00");
  const id = seedReservation({ date: "2026-11-23", startTime: "21:00", state: "confirmed" });

  const missing = await booking.call("/reservation/cancel", {
    headers: OPERATOR,
    body: { id },
  });
  assert.equal(missing.status, 400);

  const cancelled = await booking.call("/reservation/cancel", {
    headers: OPERATOR,
    body: { id, rejectionReason: "údržba" },
  });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  assert.equal(cancelled.body.reservation.rejectionReason, "údržba");
  assert.equal(cancelled.body.reservation.cancelledBy, "operator_cancel");
  assert.ok(cancelled.body.reservation.cancelledAt);
  assert.equal(
    booking.memoryStore.state.reservations.get(id).cancelledAt,
    cancelled.body.reservation.cancelledAt,
  );
});

test("listByVenue rejects dateFrom after dateTo", async () => {
  const venueId = "c0000000-0000-4000-8000-000000000001";
  const result = await booking.call(
    `/reservation/listByVenue?venueId=${venueId}&dateFrom=2026-11-30&dateTo=2026-11-23`,
    { headers: OPERATOR },
  );
  assert.equal(result.status, 400);
  assert.equal(result.body.code, "reservation/listByVenue/invalidDtoIn");
  assert.deepEqual(result.body.params.invalidFields, ["dateTo"]);
});

test("reject stores cancelledBy operator_reject", async () => {
  const id = seedReservation({ date: "2026-11-26", startTime: "15:00", state: "created" });
  const result = await booking.call("/reservation/reject", {
    headers: OPERATOR,
    body: { id, rejectionReason: "obsazeno" },
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.reservation.state, "cancelled");
  assert.equal(result.body.reservation.cancelledBy, "operator_reject");
});

test("create with startTimeList books multiple slots and sums price", async () => {
  booking.clock.setNow("2026-11-23T10:00:00+01:00");
  const date = "2099-06-02";
  const created = await booking.call("/reservation/create", {
    body: {
      sportsGroundId: GROUND.lipaCourt1,
      date,
      startTimeList: ["11:00", "10:00"],
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.deepEqual(created.body.reservation.startTimeList, ["10:00", "11:00"]);
  assert.equal(created.body.reservation.startTime, "10:00");
  assert.equal(created.body.reservation.endTime, "12:00");
  assert.equal(created.body.reservation.price, 600);

  const availability = await booking.call(
    `/sportsGround/getAvailability?sportsGroundId=${GROUND.lipaCourt1}&date=${date}`,
  );
  assert.equal(availability.body.slotList.find((item) => item.startTime === "10:00").status, "occupied");
  assert.equal(availability.body.slotList.find((item) => item.startTime === "11:00").status, "occupied");
  assert.equal(availability.body.slotList.find((item) => item.startTime === "12:00").status, "free");

  const cancelled = await booking.call("/reservation/cancel", {
    body: { id: created.body.reservation.id },
  });
  assert.equal(cancelled.status, 200);
  const freed = await booking.call(
    `/sportsGround/getAvailability?sportsGroundId=${GROUND.lipaCourt1}&date=${date}`,
  );
  assert.equal(freed.body.slotList.find((item) => item.startTime === "10:00").status, "free");
  assert.equal(freed.body.slotList.find((item) => item.startTime === "11:00").status, "free");
});

test("create with startTimeList rejects when any slot is taken", async () => {
  booking.clock.setNow("2026-11-23T10:00:00+01:00");
  const date = "2099-06-03";
  seedReservation({ date, startTime: "11:00", state: "confirmed" });
  const created = await booking.call("/reservation/create", {
    body: {
      sportsGroundId: GROUND.lipaCourt1,
      date,
      startTimeList: ["10:00", "11:00"],
    },
  });
  assert.equal(created.status, 409);
  assert.equal(created.body.code, "reservation/create/slotUnavailable");
  assert.equal(created.body.params.startTime, "11:00");
});

test("confirm and reject work only for a slot that has not started yet", async () => {
  // Pevný čas testů: pondělí 23. 11. 2026 10:30
  const future = seedReservation({ date: "2026-11-23", startTime: "11:00", state: "created" });
  const confirmed = await booking.call("/reservation/confirm", { headers: OPERATOR, body: { id: future } });
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.reservation.state, "confirmed");

  const futureReject = seedReservation({ date: "2026-11-24", startTime: "09:00", state: "created" });
  const rejected = await booking.call("/reservation/reject", {
    headers: OPERATOR,
    body: { id: futureReject, rejectionReason: "obsazeno" },
  });
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
});

test("confirm of a reservation in the past returns 409 and keeps the state", async () => {
  const pastDay = seedReservation({ date: "2026-11-22", startTime: "18:00", state: "created" });
  const startedToday = seedReservation({ date: "2026-11-23", startTime: "10:00", state: "created" });

  for (const id of [pastDay, startedToday]) {
    const result = await booking.call("/reservation/confirm", { headers: OPERATOR, body: { id } });
    assert.equal(result.status, 409, JSON.stringify(result.body));
    assert.equal(result.body.code, "reservation/confirm/slotInPast");
    assert.equal(result.body.message, "Termín už proběhl, rezervaci nelze potvrdit.");
    assert.equal(booking.memoryStore.state.reservations.get(id).state, "created");
  }
});

test("reject of a reservation in the past returns 409 and keeps the state", async () => {
  const id = seedReservation({ date: "2026-11-22", startTime: "18:00", state: "created" });
  const result = await booking.call("/reservation/reject", {
    headers: OPERATOR,
    body: { id, rejectionReason: "obsazeno" },
  });
  assert.equal(result.status, 409, JSON.stringify(result.body));
  assert.equal(result.body.code, "reservation/reject/slotInPast");
  assert.equal(booking.memoryStore.state.reservations.get(id).state, "created");
  assert.equal(booking.memoryStore.state.reservations.get(id).cancelledBy, null);
});
