import crypto from "node:crypto";
import http from "node:http";

export const GATEWAY_SECRET = "test-gateway-secret";
export const ATHLETE_ID = "a0000000-0000-4000-8000-000000000003";
export const OTHER_ATHLETE_ID = "a0000000-0000-4000-8000-000000000004";
export const ATHLETE = { "X-User-Id": ATHLETE_ID, "X-User-Role": "athlete" };
export const OTHER_ATHLETE = { "X-User-Id": OTHER_ATHLETE_ID, "X-User-Role": "athlete" };
export const OPERATOR = { "X-User-Id": "a0000000-0000-4000-8000-000000000001", "X-User-Role": "operator" };

export const GROUND = {
  court1: "d0000000-0000-4000-8000-000000000001",
  court2: "d0000000-0000-4000-8000-000000000002",
};

export const NOW = "2026-11-23T10:30:00+01:00";
export const TODAY = "2026-11-23";

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function startFakeBooking() {
  const reservations = new Map();
  const requestList = [];
  const state = { failure: null };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://booking.test");
    requestList.push({ path: url.pathname, id: url.searchParams.get("id"), headers: req.headers });

    if (state.failure === "network") {
      req.socket.destroy();
      return;
    }
    if (state.failure === "error") {
      sendJson(res, 500, { code: "reservation/get/failed" });
      return;
    }
    if (req.headers["x-gateway-secret"] !== GATEWAY_SECRET) {
      sendJson(res, 403, { code: "user/forbidden" });
      return;
    }

    const reservation = reservations.get(url.searchParams.get("id"));
    if (url.pathname !== "/reservation/get" || !reservation) {
      sendJson(res, 404, { code: "reservation/notFound" });
      return;
    }
    if (req.headers["x-user-role"] === "athlete" && reservation.athleteId !== req.headers["x-user-id"]) {
      sendJson(res, 403, { code: "user/forbidden" });
      return;
    }
    sendJson(res, 200, { reservation });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    reservations,
    requestList,
    state,
    reset() {
      reservations.clear();
      requestList.length = 0;
      state.failure = null;
    },
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

async function startFakeVenue() {
  const sportsGrounds = new Map([
    [GROUND.court1, { id: GROUND.court1, status: "active", venueId: "c0000000-0000-4000-8000-000000000001" }],
    [GROUND.court2, { id: GROUND.court2, status: "active", venueId: "c0000000-0000-4000-8000-000000000001" }],
  ]);
  const venues = new Map([
    [
      "c0000000-0000-4000-8000-000000000001",
      { id: "c0000000-0000-4000-8000-000000000001", operatorId: OPERATOR["X-User-Id"] },
    ],
  ]);

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://venue.test");
    if (req.headers["x-gateway-secret"] !== GATEWAY_SECRET) {
      sendJson(res, 403, { code: "user/forbidden" });
      return;
    }
    if (url.pathname !== "/sportsGround/get") {
      sendJson(res, 404, { code: "sportsGround/notFound" });
      return;
    }

    const sportsGround = sportsGrounds.get(url.searchParams.get("id"));
    if (!sportsGround) {
      sendJson(res, 404, { code: "sportsGround/notFound", message: "Sportoviště neexistuje." });
      return;
    }

    if (sportsGround.status !== "active") {
      const venue = venues.get(sportsGround.venueId);
      const isOwner =
        req.headers["x-user-role"] === "operator" && venue?.operatorId === req.headers["x-user-id"];
      if (!isOwner) {
        sendJson(res, 404, { code: "sportsGround/notFound", message: "Sportoviště neexistuje." });
        return;
      }
    }

    sendJson(res, 200, { sportsGround });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${server.address().port}`,
    sportsGrounds,
    venues,
    reset() {
      sportsGrounds.set(GROUND.court1, {
        id: GROUND.court1,
        status: "active",
        venueId: "c0000000-0000-4000-8000-000000000001",
      });
      sportsGrounds.set(GROUND.court2, {
        id: GROUND.court2,
        status: "active",
        venueId: "c0000000-0000-4000-8000-000000000001",
      });
    },
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

export async function startReview() {
  const booking = await startFakeBooking();
  const venue = await startFakeVenue();
  process.env.REVIEW_MEMORY_DB = "1";
  process.env.GATEWAY_INTERNAL_SECRET = GATEWAY_SECRET;
  process.env.BOOKING_URL = booking.url;
  process.env.VENUE_URL = venue.url;

  const { default: app } = await import("../src/app.js");
  const { default: clock } = await import("../src/utils/clock.js");
  const { default: memoryStore } = await import("../src/dao/memory-store.js");

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function call(path, { headers = ATHLETE, gatewaySecret = GATEWAY_SECRET, body } = {}) {
    const requestHeaders = { ...headers };
    if (gatewaySecret) requestHeaders["X-Gateway-Secret"] = gatewaySecret;
    const options = { headers: requestHeaders };
    if (body !== undefined) {
      options.method = "POST";
      requestHeaders["Content-Type"] = "application/json";
      options.body = JSON.stringify(body);
    }
    const res = await fetch(`${baseUrl}${path}`, options);
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  function addReservation({
    athleteId = ATHLETE_ID,
    sportsGroundId = GROUND.court1,
    state = "completed",
    date = "2026-11-20",
    startTime = "10:00",
  } = {}) {
    const id = crypto.randomUUID();
    booking.reservations.set(id, { id, sportsGroundId, athleteId, date, startTime, price: 300, state });
    return id;
  }

  function addRating({
    sportsGroundId = GROUND.court1,
    athleteId = OTHER_ATHLETE_ID,
    stars,
    comment = null,
    createdAt,
  }) {
    const row = {
      id: crypto.randomUUID(),
      reservationId: crypto.randomUUID(),
      athleteId,
      sportsGroundId,
      rating: stars,
      comment,
      createdAt: new Date(createdAt).toISOString(),
    };
    memoryStore.state.ratings.set(row.id, row);
    return row;
  }

  function reset() {
    memoryStore.reset();
    booking.reset();
    venue.reset();
    clock.setNow(NOW);
  }

  async function close() {
    clock.setNow(null);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
    await booking.close();
    await venue.close();
  }

  reset();
  return { call, addReservation, addRating, reset, close, booking, venue, clock, memoryStore };
}
