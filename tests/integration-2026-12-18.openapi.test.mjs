import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createSign, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";

const requireGateway = createRequire(new URL("../gateway/package.json", import.meta.url));
const requireBooking = createRequire(new URL("../services/booking/package.json", import.meta.url));
const { parse: parseYaml } = requireGateway("yaml");
const Ajv2020 = requireBooking("ajv/dist/2020");
const addFormats = requireBooking("ajv-formats");
const specification = parseYaml(
  readFileSync(new URL("../gateway/src/openapi.yaml", import.meta.url), "utf8"),
);
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);

const gatewaySecret = "integration-2026-12-18-contract-secret";
const keyPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const servers = [];
const operatorId = "a39b64e6-77dd-42be-8eec-aab2c3b9c661";
const athleteId = "d1f913e0-f678-4676-b1e1-4275c649cf2e";
let gatewayUrl;
let bookingUrl;
let bookingServer;
let sportsGroundId;
let venueId;

function resolveReference(reference) {
  assert.ok(reference.startsWith("#/"), `Only local OpenAPI references are supported: ${reference}`);
  return reference
    .slice(2)
    .split("/")
    .map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
    .reduce((current, part) => current?.[part], specification);
}

function dereference(value, referenceStack = []) {
  if (Array.isArray(value)) return value.map((item) => dereference(item, referenceStack));
  if (!value || typeof value !== "object") return value;

  if (value.$ref) {
    assert.ok(!referenceStack.includes(value.$ref), `Circular OpenAPI reference: ${value.$ref}`);
    const resolved = dereference(resolveReference(value.$ref), [...referenceStack, value.$ref]);
    const siblings = Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => key !== "$ref")
        .map(([key, child]) => [key, dereference(child, referenceStack)]),
    );
    return { ...resolved, ...siblings };
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, dereference(child, referenceStack)]),
  );
}

function getOperation(path, method) {
  const operation = specification.paths[path]?.[method.toLowerCase()];
  assert.ok(operation, `OpenAPI does not define ${method.toUpperCase()} ${path}`);
  return operation;
}

function assertMatchesSchema(schema, value, context) {
  const validate = ajv.compile(dereference(schema));
  assert.ok(validate(value), `${context} does not match OpenAPI:\n${JSON.stringify(validate.errors, null, 2)}`);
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
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: userId, role })).toString("base64url");
  const unsignedToken = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsignedToken);
  signer.end();
  const token = `${unsignedToken}.${signer.sign(keyPair.privateKey).toString("base64url")}`;
  return { Authorization: `Bearer ${token}` };
}

async function request(pathWithQuery, { method = "GET", headers = {}, body, expectedStatus } = {}) {
  const url = new URL(pathWithQuery, "http://localhost");
  const operation = getOperation(url.pathname, method);

  if (body !== undefined) {
    const requestSchema = dereference(operation.requestBody)?.content?.["application/json"]?.schema;
    assert.ok(requestSchema, `OpenAPI does not define a JSON request body for ${method} ${url.pathname}`);
    assertMatchesSchema(requestSchema, body, `${method.toUpperCase()} ${url.pathname} request`);
  }

  const response = await fetch(`${gatewayUrl}${pathWithQuery}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const responseBody = await response.json();
  assert.equal(response.status, expectedStatus, `${method.toUpperCase()} ${url.pathname}: ${JSON.stringify(responseBody)}`);

  const responseSpec = operation.responses[String(response.status)] ?? operation.responses.default;
  assert.ok(responseSpec, `OpenAPI does not define HTTP ${response.status} for ${method} ${url.pathname}`);
  const responseSchema = dereference(responseSpec).content?.["application/json"]?.schema;
  assert.ok(responseSchema, `OpenAPI does not define a JSON response body for ${method} ${url.pathname} (${response.status})`);
  assertMatchesSchema(responseSchema, responseBody, `${response.status} ${method.toUpperCase()} ${url.pathname} response`);
  return { status: response.status, body: responseBody };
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

before(async () => {
  process.env.GATEWAY_INTERNAL_SECRET = gatewaySecret;
  process.env.VENUE_MEMORY_DB = "1";
  process.env.BOOKING_MEMORY_DB = "1";
  process.env.REVIEW_MEMORY_DB = "1";
  process.env.FRONTEND_URL = "http://localhost:5173";

  const { default: venueApp } = await import("../services/venue/src/app.js");
  const venueUrl = await listen(venueApp);
  process.env.VENUE_URL = venueUrl;

  const { default: bookingApp } = await import("../services/booking/src/app.js");
  bookingUrl = await listen(bookingApp, (server) => {
    bookingServer = server;
  });
  process.env.BOOKING_URL = bookingUrl;

  const { default: reviewApp } = await import("../services/review/src/app.js");
  process.env.REVIEW_URL = await listen(reviewApp);

  const { default: authApp } = await import("../services/auth/src/app.js");
  process.env.AUTH_URL = await listen(authApp);

  process.env.JWT_PUBLIC_KEY = Buffer.from(
    keyPair.publicKey.export({ type: "spki", format: "pem" }),
  ).toString("base64");
  const { default: gatewayApp } = await import("../gateway/src/app.js");
  gatewayUrl = await listen(gatewayApp);
});

after(async () => {
  for (const server of [...servers].reverse()) {
    server.closeAllConnections();
    if (server.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  }
});

test("2026-12-18 integration: exercised venue, booking, and review contracts match OpenAPI 3.1", async () => {
  const operatorHeaders = authorization("operator", operatorId);
  const athleteHeaders = authorization("athlete", athleteId);
  const date = futurePragueDate(5);

  await request("/booking/reservation/create", {
    method: "POST",
    body: { sportsGroundId: "00000000-0000-4000-8000-000000000001", date, startTime: "16:00" },
    expectedStatus: 401,
  });

  const forbiddenVenue = await request("/venue/venue/create", {
    method: "POST",
    headers: athleteHeaders,
    body: {
      name: "Contract test",
      street: "Test",
      streetNumber: "18",
      city: "Praha",
      emailAddress: "contract.forbidden@example.test",
      phoneNumber: "+420777123456",
    },
    expectedStatus: 403,
  });
  assert.equal(forbiddenVenue.body.code, "user/forbidden");

  const createdVenue = await request("/venue/venue/create", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      name: "OpenAPI contract test",
      street: "Testovací",
      streetNumber: "18",
      city: "Praha",
      emailAddress: "contract@example.test",
      phoneNumber: "+420777123456",
    },
    expectedStatus: 201,
  });
  venueId = createdVenue.body.venue.id;

  const createdGround = await request("/venue/sportsGround/create", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      venueId,
      sportCode: "tennis",
      name: "OpenAPI contract court",
      surface: "clay",
      coverType: "outdoor",
    },
    expectedStatus: 201,
  });
  sportsGroundId = createdGround.body.sportsGround.id;

  await request("/venue/sportsGround/setOpeningHoursAndPriceList", {
    method: "POST",
    headers: operatorHeaders,
    body: {
      sportsGroundId,
      openingHours: Array.from({ length: 7 }, (_, index) => ({
        dayOfWeek: index + 1,
        openFrom: "08:00",
        openTo: "22:00",
        isClosed: false,
      })),
      priceList: { basePrice: 300, hasPeak: false },
    },
    expectedStatus: 200,
  });

  const outsideHours = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTime: "22:00" },
    expectedStatus: 400,
  });
  assert.equal(outsideHours.body.code, "reservation/create/outsideOpeningHours");

  const createdReservation = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTime: "16:00", note: "OpenAPI contract flow" },
    expectedStatus: 201,
  });
  const reservationId = createdReservation.body.reservation.id;

  const conflict = await request("/booking/reservation/create", {
    method: "POST",
    headers: athleteHeaders,
    body: { sportsGroundId, date, startTime: "16:00" },
    expectedStatus: 409,
  });
  assert.equal(conflict.body.code, "reservation/create/slotUnavailable");

  await request("/booking/reservation/confirm", {
    method: "POST",
    headers: operatorHeaders,
    body: { id: reservationId },
    expectedStatus: 200,
  });

  await request(`/booking/reservation/get?id=${reservationId}`, {
    headers: athleteHeaders,
    expectedStatus: 200,
  });

  await request(`/booking/reservation/listByVenue?venueId=${venueId}&dateFrom=${date}&dateTo=${date}`, {
    headers: operatorHeaders,
    expectedStatus: 200,
  });

  await request(`/review/rating/list?sportsGroundId=${sportsGroundId}`, {
    headers: athleteHeaders,
    expectedStatus: 200,
  });

  await request("/booking/reservation/cancel", {
    method: "POST",
    headers: athleteHeaders,
    body: { id: reservationId },
    expectedStatus: 200,
  });

  const repeatedCancellation = await request("/booking/reservation/cancel", {
    method: "POST",
    headers: athleteHeaders,
    body: { id: reservationId },
    expectedStatus: 409,
  });
  assert.equal(repeatedCancellation.body.code, "reservation/cancel/invalidState");

  const missingReservation = await request(
    "/booking/reservation/get?id=00000000-0000-4000-8000-000000000002",
    { headers: athleteHeaders, expectedStatus: 404 },
  );
  assert.equal(missingReservation.body.code, "reservation/notFound");

  bookingServer.closeAllConnections();
  await new Promise((resolve, reject) => {
    bookingServer.close((error) => (error ? reject(error) : resolve()));
  });
  try {
    await request("/review/rating/create", {
      method: "POST",
      headers: athleteHeaders,
      body: { reservationId, stars: 4 },
      expectedStatus: 502,
    });
  } finally {
    await new Promise((resolve, reject) => {
      bookingServer.once("error", reject);
      bookingServer.listen(new URL(bookingUrl).port, "127.0.0.1", resolve);
    });
  }
});
