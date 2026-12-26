import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";

const gatewaySecret = "integration-2026-12-16-gateway-secret";
const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const servers = [];
let gatewayUrl;
let bookingUrl;
let venueId;
let sportsGroundId;
let venueServer;
let bookingServer;
let bookingClock;
let startCompleteReservationsJob;
let reviewReservationId;

const athleteId = "integration-2026-12-16-athlete";
const operatorId = "integration-2026-12-16-operator";
const otherAthleteId = "integration-2026-12-16-other-athlete";

function createToken(role, userId) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: userId, role })).toString("base64url");
  const unsignedToken = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsignedToken);
  signer.end();
  return `${unsignedToken}.${signer.sign(keyPair.privateKey).toString("base64url")}`;
}

async function listen(app, onServer) {
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  servers.push(server);
  onServer?.(server);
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

function futurePragueDate(daysAhead) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Prague",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000))
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

async function createActiveGround(operatorHeaders) {
  const venue = await request("/venue/venue/create", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      name: "Integrační test validace",
      street: "Testovací",
      streetNumber: "16",
      city: "Praha",
      emailAddress: "validation.integration@example.test",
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
      name: "Validační testovací kurt",
      surface: "clay",
      coverType: "outdoor",
    },
  });
  assert.equal(ground.status, 201, JSON.stringify(ground.body));

  const activated = await request("/venue/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      sportsGroundId: ground.body.sportsGround.id,
      openingHours: Array.from({ length: 7 }, (_, index) => ({
        dayOfWeek: index + 1,
        openFrom: "08:00",
        openTo: "22:00",
        isClosed: false,
      })),
      priceList: { basePrice: 300, hasPeak: false },
    },
  });
  assert.equal(activated.status, 200, JSON.stringify(activated.body));

  return { venueId: venue.body.venue.id, sportsGroundId: ground.body.sportsGround.id };
}

before(async () => {
  process.env.GATEWAY_INTERNAL_SECRET = gatewaySecret;
  process.env.VENUE_MEMORY_DB = "1";
  process.env.FRONTEND_URL = "http://localhost:5173";

  const { default: venueApp } = await import("../services/venue/src/app.js");
  const venueUrl = await listen(venueApp, (server) => {
    venueServer = server;
  });

  process.env.VENUE_URL = venueUrl;
  process.env.BOOKING_MEMORY_DB = "1";
  const { default: bookingApp } = await import("../services/booking/src/app.js");
  bookingUrl = await listen(bookingApp, (server) => {
    bookingServer = server;
  });

  const { default: clock } = await import("../services/booking/src/utils/clock.js");
  bookingClock = clock;
  ({ default: startCompleteReservationsJob } = await import(
    "../services/booking/src/jobs/complete-reservations-job.js"
  ));

  process.env.BOOKING_URL = bookingUrl;
  process.env.REVIEW_MEMORY_DB = "1";
  const { default: reviewApp } = await import("../services/review/src/app.js");
  process.env.REVIEW_URL = await listen(reviewApp);

  const { default: authApp } = await import("../services/auth/src/app.js");
  process.env.AUTH_URL = await listen(authApp);

  process.env.JWT_PUBLIC_KEY = Buffer.from(
    keyPair.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");
  const { default: gatewayApp } = await import("../gateway/src/app.js");
  gatewayUrl = await listen(gatewayApp);

  ({ venueId, sportsGroundId } = await createActiveGround(
    authorization("operator", operatorId),
  ));
});

after(async () => {
  bookingClock?.setNow(null);
  for (const server of [...servers].reverse()) {
    server.closeAllConnections();
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test("2026-12-16 acceptance: booking validation and cancellation honor user-facing boundaries", async () => {
  const athleteHeaders = authorization("athlete", athleteId);
  const date = futurePragueDate(3);

  const invalidId = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId: "not-a-uuid", date, startTime: "10:00" },
  });
  assert.equal(invalidId.status, 400);
  assert.equal(invalidId.body.code, "reservation/invalidDtoIn");
  assert.deepEqual(invalidId.body.params.invalidFields, ["sportsGroundId"]);

  const invalidDate = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: "2027-02-30", startTime: "10:00" },
  });
  assert.equal(invalidDate.status, 400);
  assert.equal(invalidDate.body.code, "reservation/invalidDtoIn");
  assert.deepEqual(invalidDate.body.params.invalidFields, ["date"]);

  const trimmedInput = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: {
      sportsGroundId,
      date: ` ${date} `,
      startTime: " 15:00 ",
      note: "  whitespace   is   normalized  ",
    },
  });
  assert.equal(trimmedInput.status, 201, JSON.stringify(trimmedInput.body));
  assert.equal(trimmedInput.body.reservation.startTime, "15:00");
  assert.equal(trimmedInput.body.reservation.note, "whitespace is normalized");

  const maximumNote = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTime: "16:00", note: "x".repeat(200) },
  });
  assert.equal(maximumNote.status, 201, JSON.stringify(maximumNote.body));
  assert.equal(maximumNote.body.reservation.note.length, 200);

  const oversizedNote = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTime: "17:00", note: "x".repeat(201) },
  });
  assert.equal(oversizedNote.status, 400);
  assert.equal(oversizedNote.body.code, "reservation/invalidDtoIn");
  assert.deepEqual(oversizedNote.body.params.invalidFields, ["note"]);

  const emptySlotList = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTimeList: [] },
  });
  assert.equal(emptySlotList.status, 400);
  assert.equal(emptySlotList.body.code, "reservation/invalidDtoIn");
  assert.deepEqual(emptySlotList.body.params.invalidFields, ["startTimeList"]);

  const nonHourlyTime = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTime: "10:30" },
  });
  assert.equal(nonHourlyTime.status, 400);
  assert.deepEqual(nonHourlyTime.body.params.invalidFields, ["startTime"]);

  const beforeOpening = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTime: "07:00" },
  });
  assert.equal(beforeOpening.status, 400);
  assert.equal(beforeOpening.body.code, "reservation/create/outsideOpeningHours");

  const atClosingTime = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTime: "22:00" },
  });
  assert.equal(atClosingTime.status, 400);
  assert.equal(atClosingTime.body.code, "reservation/create/outsideOpeningHours");

  const inPast = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: "2020-01-01", startTime: "10:00" },
  });
  assert.equal(inPast.status, 400);
  assert.equal(inPast.body.code, "reservation/create/slotInPast");

  const nonexistentPragueTime = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: "2027-03-28", startTime: "02:00" },
  });
  assert.equal(nonexistentPragueTime.status, 400);
  assert.equal(nonexistentPragueTime.body.code, "reservation/create/invalidLocalTime");

  const boundaryDate = "2099-06-01";
  const exactly24Hours = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: boundaryDate, startTime: "10:00" },
  });
  assert.equal(exactly24Hours.status, 201, JSON.stringify(exactly24Hours.body));

  bookingClock.setNow("2099-05-31T10:00:00+02:00");
  try {
    const allowedAtBoundary = await request("/booking/reservation/cancel", {
      method: "POST",
      headers: athleteHeaders,
      body: { id: exactly24Hours.body.reservation.id },
    });
    assert.equal(allowedAtBoundary.status, 200, JSON.stringify(allowedAtBoundary.body));

    const repeatedCancellation = await request("/booking/reservation/cancel", {
      method: "POST",
      headers: athleteHeaders,
      body: { id: exactly24Hours.body.reservation.id },
    });
    assert.equal(repeatedCancellation.status, 409);
    assert.equal(repeatedCancellation.body.code, "reservation/cancel/invalidState");

    const lessThan24Hours = await request("/booking/reservation/create", {
      method: "POST",
      headers: athleteHeaders,
      body: { sportsGroundId, date: boundaryDate, startTime: "10:00" },
    });
    assert.equal(lessThan24Hours.status, 201, JSON.stringify(lessThan24Hours.body));

    bookingClock.setNow("2099-05-31T10:01:00+02:00");
    const deniedAtBoundary = await request("/booking/reservation/cancel", {
      method: "POST",
      headers: athleteHeaders,
      body: { id: lessThan24Hours.body.reservation.id },
    });
    assert.equal(deniedAtBoundary.status, 409);
    assert.equal(deniedAtBoundary.body.code, "reservation/cancel/tooLate");
    assert.ok(deniedAtBoundary.body.venueContact?.venueId);
  } finally {
    bookingClock.setNow(null);
  }
});

test("2026-12-16 acceptance: venue occupancy includes 31 days and rejects 32", async () => {
  const operatorHeaders = authorization("operator", operatorId);
  const accepted = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}&dateFrom=2099-01-01&dateTo=2099-01-31`,
    { headers: operatorHeaders },
  );
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  const acceptedGround = accepted.body.occupancy.sportsGroundList.find(
    (item) => item.id === sportsGroundId,
  );
  assert.equal(acceptedGround.dayList.length, 31);
  assert.equal(accepted.body.warnings, undefined);

  const rejected = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}&dateFrom=2099-01-01&dateTo=2099-02-01`,
    { headers: operatorHeaders },
  );
  assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
  assert.equal(rejected.body.occupancy, undefined);
  assert.equal(rejected.body.warnings[0].code, "reservation/listByVenue/occupancyRangeInvalid");
  assert.equal(rejected.body.warnings[0].params.maxDayCount, 31);
});

test("2026-12-16 integration: gateway permissions and consistent validation errors", async () => {
  const athleteHeaders = authorization("athlete", athleteId);
  const operatorHeaders = authorization("operator", operatorId);

  const unauthenticated = await request("/booking/reservation/create", {
    method: "POST",
    body: {},
  });
  assert.equal(unauthenticated.status, 401);
  assert.equal(unauthenticated.body.code, "user/unauthenticated");

  const invalidToken = await request("/booking/reservation/create", {
    method: "POST",
    headers: {
      Authorization: "Bearer not-a-valid-jwt",
      "Content-Type": "application/json",
    },
    body: {},
  });
  assert.equal(invalidToken.status, 401);
  assert.equal(invalidToken.body.code, "user/unauthenticated");

  const roleNotSet = await request("/booking/reservation/create", {
    method: "POST",
    headers: authorization(null, "integration-2026-12-16-no-role"),
    body: {},
  });
  assert.equal(roleNotSet.status, 403);
  assert.equal(roleNotSet.body.code, "user/roleNotSet");

  const forbidden = await request("/booking/reservation/create", {
    method: "POST",
    headers: operatorHeaders,
    body: {},
  });
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.body.code, "user/forbidden");
  assert.equal(forbidden.body.params.command, "booking/reservation/create");

  const athleteCannotListVenue = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}`,
    { headers: athleteHeaders },
  );
  assert.equal(athleteCannotListVenue.status, 403);
  assert.equal(athleteCannotListVenue.body.code, "user/forbidden");

  const foreignOperatorCannotListVenue = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}`,
    { headers: authorization("operator", "integration-2026-12-16-foreign-operator") },
  );
  assert.equal(foreignOperatorCannotListVenue.status, 403);
  assert.equal(foreignOperatorCannotListVenue.body.code, "user/forbidden");

  const authValidation = await request("/auth/user/signIn", {
    method: "POST",
    body: {},
  });
  assert.equal(authValidation.status, 400);
  assert.equal(authValidation.body.code, "user/signIn/invalidDtoIn");
  assert.deepEqual(authValidation.body.params.invalidFields, ["email", "password"]);

  const date = futurePragueDate(3);

  const invalidDtoIn = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date },
  });
  assert.equal(invalidDtoIn.status, 400);
  assert.equal(invalidDtoIn.body.code, "reservation/invalidDtoIn");
  assert.deepEqual(invalidDtoIn.body.params.invalidFields, ["startTime"]);

  const duplicateSlots = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTimeList: ["10:00", "10:00"] },
  });
  assert.equal(duplicateSlots.status, 400);
  assert.equal(duplicateSlots.body.code, "reservation/invalidDtoIn");
  assert.deepEqual(duplicateSlots.body.params.invalidFields, ["startTimeList"]);

  const invalidJsonResponse = await fetch(`${gatewayUrl}/booking/reservation/create`, {
    method: "POST",
    headers: athleteHeaders,
    body: "{",
  });
  assert.equal(invalidJsonResponse.status, 400);
  assert.equal((await invalidJsonResponse.json()).code, "app/invalidJson");

  const invalidDateRange = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}&dateFrom=2027-01-02&dateTo=2027-01-01`,
    { headers: operatorHeaders },
  );
  assert.equal(invalidDateRange.status, 400);
  assert.equal(invalidDateRange.body.code, "reservation/listByVenue/invalidDtoIn");
  assert.deepEqual(invalidDateRange.body.params.invalidFields, ["dateTo"]);

  const oversizedOccupancyRange = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}&dateFrom=2027-01-01&dateTo=2027-02-01`,
    { headers: operatorHeaders },
  );
  assert.equal(oversizedOccupancyRange.status, 200);
  assert.equal(oversizedOccupancyRange.body.occupancy, undefined);
  assert.equal(
    oversizedOccupancyRange.body.warnings[0].code,
    "reservation/listByVenue/occupancyRangeInvalid",
  );

  const directServiceNotFound = await fetch(`${bookingUrl}/not-a-route`, {
    headers: { "X-Gateway-Secret": gatewaySecret },
  });
  assert.equal(directServiceNotFound.status, 404);
  assert.equal((await directServiceNotFound.json()).code, "app/notFound");

  const directServiceWithWrongSecret = await fetch(`${bookingUrl}/reservation/create`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Gateway-Secret": `${gatewaySecret.slice(0, -1)}x`,
      "X-User-Id": "spoofed-athlete",
      "X-User-Role": "athlete",
    },
    body: JSON.stringify({ sportsGroundId, date, startTime: "18:00" }),
  });
  assert.equal(directServiceWithWrongSecret.status, 403);
  assert.equal((await directServiceWithWrongSecret.json()).code, "user/forbidden");
});

test("2026-12-16 integration: multi-slot cancellation releases slots and venue occupancy tracks reservation states", async () => {
  const athleteHeaders = authorization("athlete", athleteId);
  const operatorHeaders = authorization("operator", operatorId);
  const multiSlotDate = futurePragueDate(3);

  const multiSlotReservation = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: multiSlotDate, startTimeList: ["11:00", "10:00"] },
  });
  assert.equal(multiSlotReservation.status, 201, JSON.stringify(multiSlotReservation.body));
  assert.deepEqual(multiSlotReservation.body.reservation.startTimeList, ["10:00", "11:00"]);
  assert.equal(multiSlotReservation.body.reservation.endTime, "12:00");
  assert.equal(multiSlotReservation.body.reservation.price, 600);
  assert.deepEqual(
    multiSlotReservation.body.reservation.slotList.map(({ startTime, price }) => ({
      startTime,
      price,
    })),
    [
      { startTime: "10:00", price: 300 },
      { startTime: "11:00", price: 300 },
    ],
  );

  const cancelledMultiSlot = await request("/booking/reservation/cancel", {
    method: "POST",
    headers: athleteHeaders,
    body: { id: multiSlotReservation.body.reservation.id },
  });
  assert.equal(cancelledMultiSlot.status, 200, JSON.stringify(cancelledMultiSlot.body));
  assert.equal(cancelledMultiSlot.body.reservation.cancelledBy, "athlete");
  assert.equal(cancelledMultiSlot.body.reservation.state, "cancelled");

  const rebookedEleven = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: multiSlotDate, startTime: "11:00" },
  });
  assert.equal(rebookedEleven.status, 201, JSON.stringify(rebookedEleven.body));
  const conflict = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: multiSlotDate, startTimeList: ["10:00", "11:00"] },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.code, "reservation/create/slotUnavailable");
  assert.equal(conflict.body.params.startTime, "11:00");
  const rebookedTen = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: multiSlotDate, startTime: "10:00" },
  });
  assert.equal(rebookedTen.status, 201, JSON.stringify(rebookedTen.body));

  const occupancyDate = futurePragueDate(4);
  const createdMultiSlot = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: occupancyDate, startTimeList: ["11:00", "10:00"] },
  });
  const confirmed = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: occupancyDate, startTime: "12:00" },
  });
  const rejected = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: occupancyDate, startTime: "13:00" },
  });
  const operatorCancelled = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: occupancyDate, startTime: "14:00" },
  });
  for (const reservation of [createdMultiSlot, confirmed, rejected, operatorCancelled]) {
    assert.equal(reservation.status, 201, JSON.stringify(reservation.body));
  }

  const confirmation = await request("/booking/reservation/confirm", {
    method: "POST",
    headers: operatorHeaders,
    body: { id: confirmed.body.reservation.id },
  });
  assert.equal(confirmation.status, 200, JSON.stringify(confirmation.body));

  const rejection = await request("/booking/reservation/reject", {
    method: "POST",
    headers: operatorHeaders,
    body: { id: rejected.body.reservation.id, rejectionReason: "Testovací důvod" },
  });
  assert.equal(rejection.status, 200, JSON.stringify(rejection.body));
  assert.equal(rejection.body.reservation.cancelledBy, "operator_reject");

  const operatorCancellation = await request("/booking/reservation/cancel", {
    method: "POST",
    headers: operatorHeaders,
    body: { id: operatorCancelled.body.reservation.id, rejectionReason: "Testovací údržba" },
  });
  assert.equal(operatorCancellation.status, 200, JSON.stringify(operatorCancellation.body));
  assert.equal(operatorCancellation.body.reservation.cancelledBy, "operator_cancel");

  const query = new URLSearchParams({
    venueId,
    state: "created",
    dateFrom: occupancyDate,
    dateTo: occupancyDate,
  });
  const venueReservations = await request(`/booking/reservation/listByVenue?${query}`, {
    headers: operatorHeaders,
  });
  assert.equal(venueReservations.status, 200, JSON.stringify(venueReservations.body));
  assert.deepEqual(
    venueReservations.body.itemList.map((item) => item.id),
    [createdMultiSlot.body.reservation.id],
  );
  const unboundedReservations = await request(
    `/booking/reservation/listByVenue?venueId=${venueId}&state=created`,
    { headers: operatorHeaders },
  );
  assert.equal(unboundedReservations.status, 200);
  assert.equal(unboundedReservations.body.occupancy, undefined);

  const occupancy = venueReservations.body.occupancy;
  assert.equal(occupancy.dateFrom, occupancyDate);
  assert.equal(occupancy.dateTo, occupancyDate);
  const ground = occupancy.sportsGroundList.find((item) => item.id === sportsGroundId);
  assert.ok(ground);
  const day = ground.dayList.find((item) => item.date === occupancyDate);
  assert.ok(day);
  assert.equal(day.slotList.find((slot) => slot.startTime === "10:00").status, "created");
  assert.equal(day.slotList.find((slot) => slot.startTime === "11:00").status, "created");
  assert.equal(day.slotList.find((slot) => slot.startTime === "12:00").status, "confirmed");
  assert.equal(day.slotList.find((slot) => slot.startTime === "13:00").status, "free");
  assert.equal(day.slotList.find((slot) => slot.startTime === "14:00").status, "free");
  assert.equal(day.summary.slotCount, 14);
  assert.equal(day.summary.occupiedCount, 3);
  assert.equal(day.summary.reservationCount, 3);
  assert.equal(day.summary.occupancyRate, 0.21);
  assert.equal(ground.summary.occupiedCount, 3);
  assert.equal(occupancy.summary.occupiedCount, 3);
});

test("2026-12-16 acceptance: concurrent confirm and cancel leave one valid reservation state", async () => {
  const athleteHeaders = authorization("athlete", athleteId);
  const operatorHeaders = authorization("operator", operatorId);
  const created = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: futurePragueDate(8), startTime: "16:00" },
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));

  const [confirmed, cancelled] = await Promise.all([
    request("/booking/reservation/confirm", {
      method: "POST",
      headers: operatorHeaders,
      body: { id: created.body.reservation.id },
    }),
    request("/booking/reservation/cancel", {
      method: "POST",
      headers: athleteHeaders,
      body: { id: created.body.reservation.id },
    }),
  ]);
  assert.deepEqual([confirmed.status, cancelled.status].sort(), [200, 409]);
  const rejectedTransition = confirmed.status === 409 ? confirmed : cancelled;
  assert.match(rejectedTransition.body.code, /^reservation\/(confirm|cancel)\/invalidState$/);

  const finalState = await request(
    `/booking/reservation/get?id=${created.body.reservation.id}`,
    { headers: athleteHeaders },
  );
  assert.equal(finalState.status, 200, JSON.stringify(finalState.body));
  assert.ok(["confirmed", "cancelled"].includes(finalState.body.reservation.state));
  if (cancelled.status === 200) {
    assert.equal(finalState.body.reservation.state, "cancelled");
    assert.equal(finalState.body.reservation.cancelledBy, "athlete");
  } else {
    assert.equal(finalState.body.reservation.state, "confirmed");
  }
});

test("2026-12-16 integration: rating lists enforce sports-ground visibility and athlete privacy", async () => {
  const athleteHeaders = authorization("athlete", athleteId);
  const otherAthleteHeaders = authorization("athlete", otherAthleteId);
  const operatorHeaders = authorization("operator", operatorId);
  const ratingDate = futurePragueDate(6);

  const ownReservation = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date: ratingDate, startTime: "10:00" },
  });
  const otherReservation = await request("/booking/reservation/create", {
    method: "POST",
    headers: otherAthleteHeaders,
    body: { sportsGroundId, date: ratingDate, startTime: "11:00" },
  });
  assert.equal(ownReservation.status, 201, JSON.stringify(ownReservation.body));
  assert.equal(otherReservation.status, 201, JSON.stringify(otherReservation.body));
  reviewReservationId = ownReservation.body.reservation.id;

  for (const reservation of [ownReservation, otherReservation]) {
    const confirmed = await request("/booking/reservation/confirm", {
      method: "POST",
      headers: operatorHeaders,
      body: { id: reservation.body.reservation.id },
    });
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  }

  bookingClock.setNow(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000));
  const completionJob = startCompleteReservationsJob();
  try {
    await completionJob.firstRun;
  } finally {
    completionJob.stop();
    bookingClock.setNow(null);
  }

  const completed = await request(
    `/booking/reservation/get?id=${ownReservation.body.reservation.id}`,
    { headers: athleteHeaders },
  );
  assert.equal(completed.status, 200, JSON.stringify(completed.body));
  assert.equal(completed.body.reservation.state, "completed");

  const ownRating = await request("/review/rating/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { reservationId: ownReservation.body.reservation.id, stars: 5 },
  });
  const otherRating = await request("/review/rating/create", {
    method: "POST",
    headers: otherAthleteHeaders,
    body: { reservationId: otherReservation.body.reservation.id, stars: 3 },
  });
  assert.equal(ownRating.status, 201, JSON.stringify(ownRating.body));
  assert.equal(otherRating.status, 201, JSON.stringify(otherRating.body));

  const byGround = await request(`/review/rating/list?sportsGroundId=${sportsGroundId}`, {
    headers: athleteHeaders,
  });
  assert.equal(byGround.status, 200, JSON.stringify(byGround.body));
  assert.equal(byGround.body.ratingCount, 2);
  const ownListed = byGround.body.itemList.find(
    (item) => item.reservationId === ownReservation.body.reservation.id,
  );
  const otherListed = byGround.body.itemList.find(
    (item) => item.id === otherRating.body.rating.id,
  );
  assert.equal(ownListed.athleteId, athleteId);
  assert.equal(ownListed.isMine, true);
  assert.equal(otherListed.athleteId, undefined);
  assert.equal(otherListed.reservationId, undefined);
  assert.equal(otherListed.isMine, false);

  const byReservation = await request(
    `/review/rating/list?reservationIdList=${ownReservation.body.reservation.id},${otherReservation.body.reservation.id}`,
    { headers: athleteHeaders },
  );
  assert.equal(byReservation.status, 200, JSON.stringify(byReservation.body));
  assert.deepEqual(
    byReservation.body.itemList.map((item) => item.reservationId),
    [ownReservation.body.reservation.id],
  );
  assert.equal(byReservation.body.itemList[0].isMine, true);

  const operatorRatings = await request(
    `/review/rating/list?reservationIdList=${ownReservation.body.reservation.id},${otherReservation.body.reservation.id}`,
    { headers: operatorHeaders },
  );
  assert.equal(operatorRatings.status, 200, JSON.stringify(operatorRatings.body));
  assert.equal(operatorRatings.body.itemList.length, 2);
  assert.ok(operatorRatings.body.itemList.every((item) => item.athleteId === undefined && !item.isMine));

  const missingGround = await request(
    "/review/rating/list?sportsGroundId=00000000-0000-4000-8000-000000000099",
    { headers: athleteHeaders },
  );
  assert.equal(missingGround.status, 404);
  assert.equal(missingGround.body.code, "sportsGround/notFound");

  const deactivated = await request("/venue/sportsGround/update", {
    method: "PUT",
    headers: operatorHeaders,
    body: {
      id: sportsGroundId,
      sportCode: "tennis",
      name: "Validační testovací kurt",
      surface: "clay",
      coverType: "outdoor",
      status: "inactive",
    },
  });
  assert.equal(deactivated.status, 200, JSON.stringify(deactivated.body));

  const hiddenGroundRatings = await request(
    `/review/rating/list?sportsGroundId=${sportsGroundId}`,
    { headers: athleteHeaders },
  );
  assert.equal(hiddenGroundRatings.status, 404);
  assert.equal(hiddenGroundRatings.body.code, "sportsGround/notFound");

  const ownerGroundRatings = await request(
    `/review/rating/list?sportsGroundId=${sportsGroundId}`,
    { headers: operatorHeaders },
  );
  assert.equal(ownerGroundRatings.status, 200, JSON.stringify(ownerGroundRatings.body));
  assert.equal(ownerGroundRatings.body.ratingCount, 2);

  const venuePort = venueServer.address().port;
  venueServer.closeAllConnections();
  await new Promise((resolve, reject) => {
    venueServer.close((error) => (error ? reject(error) : resolve()));
  });
  try {
    const unavailableVenue = await request(
      `/review/rating/list?sportsGroundId=${sportsGroundId}`,
      { headers: operatorHeaders },
    );
    assert.equal(unavailableVenue.status, 500);
    assert.equal(unavailableVenue.body.code, "rating/list/failed");
  } finally {
    await new Promise((resolve, reject) => {
      venueServer.once("error", reject);
      venueServer.listen(venuePort, "127.0.0.1", resolve);
    });
  }
});

test("2026-12-16 integration: gateway and review retain error envelopes during booking outage", async () => {
  const athleteHeaders = authorization("athlete", athleteId);
  const bookingPort = bookingServer.address().port;
  bookingServer.closeAllConnections();
  await new Promise((resolve, reject) => {
    bookingServer.close((error) => (error ? reject(error) : resolve()));
  });

  try {
    const gatewayUnavailable = await request(
      `/booking/reservation/get?id=${reviewReservationId}`,
      { headers: athleteHeaders },
    );
    assert.equal(gatewayUnavailable.status, 502);
    assert.equal(gatewayUnavailable.body.code, "gateway/serviceUnavailable");
    assert.deepEqual(gatewayUnavailable.body.params, {});

    const reviewUnavailable = await request("/review/rating/create", {
      method: "POST",
      headers: athleteHeaders,
      body: { reservationId: reviewReservationId, stars: 4 },
    });
    assert.equal(reviewUnavailable.status, 502);
    assert.equal(reviewUnavailable.body.code, "rating/create/bookingUnavailable");
    assert.deepEqual(reviewUnavailable.body.params, {});
  } finally {
    await new Promise((resolve, reject) => {
      bookingServer.once("error", reject);
      bookingServer.listen(bookingPort, "127.0.0.1", resolve);
    });
  }
});
