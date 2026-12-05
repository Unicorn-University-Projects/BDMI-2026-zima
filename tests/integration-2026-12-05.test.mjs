import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";

const gatewaySecret = "integration-2026-12-05-gateway-secret";
const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const servers = [];
let gatewayUrl;
let venueUrl;
let bookingUrl;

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
  return { Authorization: `Bearer ${createToken(role, userId)}` };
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

function futureWeekday() {
  const date = new Date(Date.now() + 72 * 60 * 60 * 1000);
  date.setUTCHours(12, 0, 0, 0);
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6) {
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return date.toISOString().slice(0, 10);
}

function openingHours() {
  return Array.from({ length: 7 }, (_, index) => ({
    dayOfWeek: index + 1,
    openFrom: "08:00",
    openTo: "22:00",
    isClosed: false,
  }));
}

before(async () => {
  process.env.GATEWAY_INTERNAL_SECRET = gatewaySecret;
  process.env.VENUE_MEMORY_DB = "1";
  process.env.FRONTEND_URL = "http://localhost:5173";

  const { default: venueApp } = await import("../services/venue/src/app.js");
  venueUrl = await listen(venueApp);

  process.env.VENUE_URL = venueUrl;
  process.env.BOOKING_MEMORY_DB = "1";
  const { default: bookingApp } = await import("../services/booking/src/app.js");
  bookingUrl = await listen(bookingApp);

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

// Exercises the operator-to-athlete workflow across gateway, venue and booking services.
test("2026-12-05: operator configures a venue and athlete books, views, and operator confirms a slot", async () => {
  const operatorId = "operator-integration-2026-12-05";
  const athleteId = "athlete-integration-2026-12-05";
  const operatorHeaders = {
    ...authorization("operator", operatorId),
  };

  const venueResult = await request("/venue/venue/create", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      name: "Integration Test Venue",
      street: "Test Street",
      streetNumber: "15",
      city: "Olomouc",
      emailAddress: "venue.integration@example.test",
      phoneNumber: "+420 777 123 456",
    },
  });
  assert.equal(venueResult.status, 201, JSON.stringify(venueResult.body));
  const venueId = venueResult.body.venue.id;
  assert.equal(venueResult.body.venue.operatorId, operatorId);

  const groundResult = await request("/venue/sportsGround/create", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      venueId,
      sportCode: "tennis",
      name: "Integration Court",
      surface: "clay",
      coverType: "outdoor",
      status: "active",
    },
  });
  assert.equal(groundResult.status, 201, JSON.stringify(groundResult.body));
  const sportsGroundId = groundResult.body.sportsGround.id;
  assert.equal(groundResult.body.sportsGround.status, "inactive");

  const scheduleResult = await request("/venue/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      sportsGroundId,
      openingHours: openingHours(),
      priceList: {
        basePrice: 300,
        hasPeak: true,
        peakPrice: 450,
        peakDays: [1, 2, 3, 4, 5],
        peakFrom: "17:00",
        peakTo: "21:00",
      },
    },
  });
  assert.equal(scheduleResult.status, 200, JSON.stringify(scheduleResult.body));
  assert.equal(scheduleResult.body.sportsGround.status, "active");

  const date = futureWeekday();
  const availabilityPath =
    `/booking/sportsGround/getAvailability?sportsGroundId=${sportsGroundId}&date=${date}`;
  const beforeBooking = await request(availabilityPath, {
    headers: authorization("athlete", athleteId),
  });
  assert.equal(beforeBooking.status, 200, JSON.stringify(beforeBooking.body));
  const peakSlot = beforeBooking.body.slotList.find((slot) => slot.startTime === "18:00");
  assert.deepEqual(
    { status: peakSlot?.status, price: peakSlot?.price, isPeak: peakSlot?.isPeak },
    { status: "free", price: 450, isPeak: true },
  );

  const bookingResult = await request("/booking/reservation/create", {
    method: "POST",
    headers: authorization("athlete", athleteId),
    body: { sportsGroundId, date, startTime: "18:00", note: "Integration booking" },
  });
  assert.equal(bookingResult.status, 201, JSON.stringify(bookingResult.body));
  const reservationId = bookingResult.body.reservation.id;
  assert.equal(bookingResult.body.reservation.price, 450);
  assert.equal(bookingResult.body.reservation.state, "created");
  assert.equal(bookingResult.body.reservation.athleteId, athleteId);

  const athleteView = await request(`/booking/reservation/get?id=${reservationId}`, {
    headers: authorization("athlete", athleteId),
  });
  assert.equal(athleteView.status, 200, JSON.stringify(athleteView.body));
  assert.equal(athleteView.body.reservation.id, reservationId);

  const otherAthleteView = await request(`/booking/reservation/get?id=${reservationId}`, {
    headers: authorization("athlete", "different-athlete"),
  });
  assert.equal(otherAthleteView.status, 403);
  assert.equal(otherAthleteView.body.code, "user/forbidden");

  const createdList = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}&state=created`,
    { headers: operatorHeaders },
  );
  assert.equal(createdList.status, 200, JSON.stringify(createdList.body));
  assert.deepEqual(createdList.body.itemList.map((item) => item.id), [reservationId]);

  const confirmedResult = await request("/booking/reservation/confirm", {
    method: "POST",
    headers: operatorHeaders,
    body: { id: reservationId },
  });
  assert.equal(confirmedResult.status, 200, JSON.stringify(confirmedResult.body));
  assert.equal(confirmedResult.body.reservation.state, "confirmed");

  const confirmedList = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}&state=confirmed`,
    { headers: operatorHeaders },
  );
  assert.equal(confirmedList.status, 200, JSON.stringify(confirmedList.body));
  assert.deepEqual(confirmedList.body.itemList.map((item) => item.id), [reservationId]);

  const afterBooking = await request(availabilityPath, {
    headers: authorization("athlete", athleteId),
  });
  const occupiedSlot = afterBooking.body.slotList.find((slot) => slot.startTime === "18:00");
  assert.equal(occupiedSlot?.status, "occupied");
});

// Internal booking and venue APIs reject direct requests that bypass gateway authentication.
test("2026-12-05: internal services reject requests without the gateway secret", async () => {
  const bookingResponse = await fetch(`${bookingUrl}/reservation/create`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-User-Id": "spoofed-athlete",
      "X-User-Role": "athlete",
    },
    body: JSON.stringify({}),
  });
  assert.equal(bookingResponse.status, 403);
  assert.equal((await bookingResponse.json()).code, "user/forbidden");

  const venuePort = new URL(venueUrl).port;
  const venueResponse = await fetch(`http://127.0.0.1:${venuePort}/venue/list`);
  assert.equal(venueResponse.status, 403);
  assert.equal((await venueResponse.json()).code, "user/forbidden");
});
