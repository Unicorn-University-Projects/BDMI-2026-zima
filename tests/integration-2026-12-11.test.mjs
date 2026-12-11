import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";

const gatewaySecret = "integration-2026-12-11-gateway-secret";
const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const servers = [];
let gatewayUrl;

function createToken(role, userId) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: userId, role })).toString("base64url");
  const unsignedToken = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsignedToken);
  signer.end();
  return `${unsignedToken}.${signer.sign(keyPair.privateKey).toString("base64url")}`;
}

async function listen(app) {
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

function authorization(role, userId) {
  return {
    Authorization: `Bearer ${createToken(role, userId)}`,
    "Content-Type": "application/json",
  };
}

async function request(path, { method = "GET", headers = {}, body } = {}) {
  const response = await fetch(`${gatewayUrl}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

function praguePartsFromDate(value) {
  return Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Prague",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(value)
      .map(({ type, value: part }) => [type, part]),
  );
}

function nextPragueSlotHoursAhead(hoursAhead) {
  const target = new Date(Date.now() + hoursAhead * 3600_000);
  target.setUTCMinutes(0, 0, 0);
  target.setUTCHours(target.getUTCHours() + 1);
  for (let index = 0; index < 48; index += 1) {
    const parts = praguePartsFromDate(target);
    const hour = Number(parts.hour);
    if (hour >= 8 && hour <= 21) {
      return {
        date: `${parts.year}-${parts.month}-${parts.day}`,
        startTime: `${parts.hour}:00`,
      };
    }
    target.setUTCHours(target.getUTCHours() + 1);
  }
  throw new Error(`No Prague slot found ~${hoursAhead}h ahead`);
}

async function createActiveGround(operatorId) {
  const operatorHeaders = authorization("operator", operatorId);
  const venue = await request("/venue/venue/create", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      name: "Integrační test storna",
      street: "Sportovní",
      streetNumber: "11",
      city: "Praha",
      emailAddress: "storno.integration@example.test",
      phoneNumber: "+420777123456",
    },
  });
  assert.equal(venue.status, 201, JSON.stringify(venue.body));

  const ground = await request("/venue/sportsGround/create", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      venueId: venue.body.venue.id,
      sportCode: "tennis",
      name: "Storno testovací kurt",
      surface: "clay",
      coverType: "outdoor",
    },
  });
  assert.equal(ground.status, 201, JSON.stringify(ground.body));

  const openingHours = Array.from({ length: 7 }, (_, index) => ({
    dayOfWeek: index + 1,
    openFrom: "08:00",
    openTo: "22:00",
    isClosed: false,
  }));
  const activated = await request("/venue/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      sportsGroundId: ground.body.sportsGround.id,
      openingHours,
      priceList: { basePrice: 300, hasPeak: false },
    },
  });
  assert.equal(activated.status, 200, JSON.stringify(activated.body));

  return {
    operatorHeaders,
    venueId: venue.body.venue.id,
    sportsGroundId: ground.body.sportsGround.id,
  };
}

async function createReservation(athleteId, sportsGroundId, slot) {
  return request("/booking/reservation/create", {
    method: "POST",
    headers: authorization("athlete", athleteId),
    body: { sportsGroundId, ...slot },
  });
}

before(async () => {
  process.env.GATEWAY_INTERNAL_SECRET = gatewaySecret;
  process.env.VENUE_MEMORY_DB = "1";
  process.env.FRONTEND_URL = "http://localhost:5173";

  const { default: venueApp } = await import("../services/venue/src/app.js");
  const venueUrl = await listen(venueApp);

  process.env.VENUE_URL = venueUrl;
  process.env.BOOKING_MEMORY_DB = "1";
  const { default: bookingApp } = await import("../services/booking/src/app.js");
  const bookingUrl = await listen(bookingApp);

  process.env.BOOKING_URL = bookingUrl;
  process.env.JWT_PUBLIC_KEY = Buffer.from(
    keyPair.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");
  const { default: gatewayApp } = await import("../gateway/src/app.js");
  gatewayUrl = await listen(gatewayApp);
});

after(async () => {
  for (const server of [...servers].reverse()) {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test("2026-12-11: reservation cancellation enforces actor rules and releases the slot", async () => {
  const operatorId = "integration-2026-12-11-operator";
  const athleteId = "integration-2026-12-11-athlete";
  const { operatorHeaders, sportsGroundId, venueId } = await createActiveGround(operatorId);

  const operatorSlot = nextPragueSlotHoursAhead(48);
  const operatorReservation = await createReservation(athleteId, sportsGroundId, operatorSlot);
  assert.equal(operatorReservation.status, 201, JSON.stringify(operatorReservation.body));
  const operatorReservationId = operatorReservation.body.reservation.id;

  const missingReason = await request("/booking/reservation/cancel", {
    method: "POST",
    headers: operatorHeaders,
    body: { id: operatorReservationId },
  });
  assert.equal(missingReason.status, 400);

  const operatorCancel = await request("/booking/reservation/cancel", {
    method: "POST",
    headers: operatorHeaders,
    body: { id: operatorReservationId, rejectionReason: "Údržba kurtu" },
  });
  assert.equal(operatorCancel.status, 200, JSON.stringify(operatorCancel.body));
  assert.equal(operatorCancel.body.reservation.state, "cancelled");
  assert.equal(operatorCancel.body.reservation.rejectionReason, "Údržba kurtu");
  assert.ok(operatorCancel.body.reservation.cancelledAt);

  const operatorRebook = await createReservation("integration-operator-rebook", sportsGroundId, operatorSlot);
  assert.equal(operatorRebook.status, 201, JSON.stringify(operatorRebook.body));

  const athleteSlot = nextPragueSlotHoursAhead(72);
  const athleteReservation = await createReservation(athleteId, sportsGroundId, athleteSlot);
  assert.equal(athleteReservation.status, 201, JSON.stringify(athleteReservation.body));
  const athleteCancel = await request("/booking/reservation/cancel", {
    method: "POST",
    headers: authorization("athlete", athleteId),
    body: { id: athleteReservation.body.reservation.id },
  });
  assert.equal(athleteCancel.status, 200, JSON.stringify(athleteCancel.body));
  assert.equal(athleteCancel.body.reservation.state, "cancelled");
  assert.equal(athleteCancel.body.reservation.rejectionReason, null);
  assert.ok(athleteCancel.body.reservation.cancelledAt);
  assert.equal((await createReservation("integration-athlete-rebook", sportsGroundId, athleteSlot)).status, 201);

  const soonSlot = nextPragueSlotHoursAhead(12);
  const soonReservation = await createReservation(athleteId, sportsGroundId, soonSlot);
  assert.equal(soonReservation.status, 201, JSON.stringify(soonReservation.body));
  const tooLate = await request("/booking/reservation/cancel", {
    method: "POST",
    headers: authorization("athlete", athleteId),
    body: { id: soonReservation.body.reservation.id },
  });
  assert.equal(tooLate.status, 409);
  assert.equal(tooLate.body.code, "reservation/cancel/tooLate");
  assert.equal(tooLate.body.venueContact?.venueId, venueId);

  const foreignAthlete = await request("/booking/reservation/cancel", {
    method: "POST",
    headers: authorization("athlete", "integration-2026-12-11-other-athlete"),
    body: { id: soonReservation.body.reservation.id },
  });
  assert.equal(foreignAthlete.status, 403);
});
