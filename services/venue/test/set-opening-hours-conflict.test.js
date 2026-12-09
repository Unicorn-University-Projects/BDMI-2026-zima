import assert from "node:assert/strict";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

const GATEWAY_SECRET = "venue-conflict-gateway-secret";
const OPERATOR = {
  "X-User-Id": "a0000000-0000-4000-8000-000000000001",
  "X-User-Role": "operator",
};

function weekOpeningHours({ openFrom = "08:00", openTo = "22:00", closedDays = [] } = {}) {
  return Array.from({ length: 7 }, (_, index) => {
    const dayOfWeek = index + 1;
    const isClosed = closedDays.includes(dayOfWeek);
    return {
      dayOfWeek,
      isClosed,
      openFrom: isClosed ? null : openFrom,
      openTo: isClosed ? null : openTo,
    };
  });
}

let server;
let baseUrl;
let memoryStore;

before(async () => {
  process.env.VENUE_MEMORY_DB = "1";
  process.env.GATEWAY_INTERNAL_SECRET = GATEWAY_SECRET;

  const { default: app } = await import("../src/app.js");
  memoryStore = (await import("../src/dao/memory-store.js")).default;

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  memoryStore.reset();
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(() => resolve()));
});

async function call(path, { method = "GET", body, headers = OPERATOR } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "X-Gateway-Secret": GATEWAY_SECRET,
      "Content-Type": "application/json",
      ...headers,
    },
    body: body == null ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function createActiveGround() {
  const venue = await call("/venue/create", {
    method: "POST",
    body: {
      name: "Konflikt Areál",
      street: "Testovací",
      streetNumber: "1",
      city: "Praha",
      emailAddress: "conflict@example.com",
      phoneNumber: "+420777000111",
    },
  });
  assert.equal(venue.status, 201, JSON.stringify(venue.body));

  const ground = await call("/sportsGround/create", {
    method: "POST",
    body: {
      venueId: venue.body.venue.id,
      sportCode: "tennis",
      name: "Konflikt Kurt",
      surface: "antuka",
      coverType: "outdoor",
    },
  });
  assert.equal(ground.status, 201, JSON.stringify(ground.body));

  const activated = await call("/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    body: {
      sportsGroundId: ground.body.sportsGround.id,
      openingHours: weekOpeningHours(),
      priceList: { basePrice: 400, hasPeak: false },
    },
  });
  assert.equal(activated.status, 200, JSON.stringify(activated.body));
  return ground.body.sportsGround.id;
}

function seedReservation(sportsGroundId, { date, startTime, state }) {
  const id = randomUUID();
  memoryStore.state.reservations.set(id, {
    id,
    sportsGroundId,
    date,
    startTime,
    state,
  });
  return id;
}

test("closing a day with future created reservation returns 409", async () => {
  const sportsGroundId = await createActiveGround();
  const date = "2099-06-01"; // pondělí
  seedReservation(sportsGroundId, { date, startTime: "10:00", state: "created" });

  const result = await call("/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    body: {
      sportsGroundId,
      openingHours: weekOpeningHours({ closedDays: [1] }),
      priceList: { basePrice: 400, hasPeak: false },
    },
  });

  assert.equal(result.status, 409, JSON.stringify(result.body));
  assert.equal(result.body.code, "sportsGround/setOpeningHoursAndPriceList/hasActiveReservations");
  assert.equal(result.body.conflictingReservations.length, 1);
  assert.equal(result.body.conflictingReservations[0].date, date);
  assert.equal(result.body.conflictingReservations[0].startTime, "10:00");
});

test("shortening hours with future confirmed reservation returns 409", async () => {
  const sportsGroundId = await createActiveGround();
  const date = "2099-06-02"; // úterý
  seedReservation(sportsGroundId, { date, startTime: "20:00", state: "confirmed" });

  const result = await call("/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    body: {
      sportsGroundId,
      openingHours: weekOpeningHours({ openFrom: "08:00", openTo: "18:00" }),
      priceList: { basePrice: 400, hasPeak: false },
    },
  });

  assert.equal(result.status, 409);
  assert.equal(result.body.conflictingReservations[0].state, "confirmed");
});

test("cancelled and completed reservations do not block opening hours change", async () => {
  const sportsGroundId = await createActiveGround();
  seedReservation(sportsGroundId, {
    date: "2099-06-03",
    startTime: "10:00",
    state: "cancelled",
  });
  seedReservation(sportsGroundId, {
    date: "2099-06-03",
    startTime: "11:00",
    state: "completed",
  });

  const result = await call("/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    body: {
      sportsGroundId,
      openingHours: weekOpeningHours({ closedDays: [3] }),
      priceList: { basePrice: 450, hasPeak: false },
    },
  });

  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.sportsGround.priceList.regularPrice, 450);
});

test("price list change without hours conflict succeeds", async () => {
  const sportsGroundId = await createActiveGround();
  seedReservation(sportsGroundId, {
    date: "2099-06-04",
    startTime: "10:00",
    state: "created",
  });

  const result = await call("/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    body: {
      sportsGroundId,
      openingHours: weekOpeningHours(),
      priceList: { basePrice: 500, hasPeak: false },
    },
  });

  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.sportsGround.priceList.regularPrice, 500);
});
