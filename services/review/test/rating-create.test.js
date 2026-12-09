import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import {
  ATHLETE_ID,
  GATEWAY_SECRET,
  GROUND,
  OPERATOR,
  OTHER_ATHLETE,
  TODAY,
  startReview,
} from "./helpers.js";

const review = await startReview();

after(() => review.close());
beforeEach(() => review.reset());

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function rate(reservationId, extra = {}, options = {}) {
  return review.call("/rating/create", { body: { reservationId, stars: 4, ...extra }, ...options });
}

function storedRatings() {
  return [...review.memoryStore.state.ratings.values()];
}

test("athlete rates own completed reservation and gets the recalculated average", async () => {
  review.addRating({ stars: 5, createdAt: "2026-11-10T10:00:00Z" });
  const reservationId = review.addReservation();

  const result = await rate(reservationId, { stars: 4, comment: "  Kurt v pořádku, rádi přijdeme znovu.  " });

  assert.equal(result.status, 201, JSON.stringify(result.body));
  const { id, ...rating } = result.body.rating;
  assert.match(id, UUID);
  assert.deepEqual(rating, {
    reservationId,
    athleteId: ATHLETE_ID,
    sportsGroundId: GROUND.court1,
    stars: 4,
    date: TODAY,
    comment: "Kurt v pořádku, rádi přijdeme znovu.",
  });
  assert.equal(result.body.averageRating, 4.5);
  assert.equal(result.body.ratingCount, 2);
  assert.equal(result.body.warnings, undefined);
  assert.equal(storedRatings().length, 2);
});

test("review asks booking for the reservation as the signed-in athlete", async () => {
  const reservationId = review.addReservation();

  await rate(reservationId);

  assert.equal(review.booking.requestList.length, 1);
  const [request] = review.booking.requestList;
  assert.equal(request.path, "/reservation/get");
  assert.equal(request.id, reservationId);
  assert.equal(request.headers["x-user-id"], ATHLETE_ID);
  assert.equal(request.headers["x-user-role"], "athlete");
  assert.equal(request.headers["x-gateway-secret"], GATEWAY_SECRET);
});

test("the rating date is the Prague date of the moment it was given", async () => {
  review.clock.setNow("2026-11-23T23:30:00Z");

  const result = await rate(review.addReservation());

  assert.equal(result.status, 201);
  assert.equal(result.body.rating.date, "2026-11-24");
});

test("the comment is optional and an empty comment is stored as null", async () => {
  for (const extra of [{}, { comment: null }, { comment: "   " }]) {
    const result = await rate(review.addReservation(), extra);

    assert.equal(result.status, 201, JSON.stringify(extra));
    assert.equal(result.body.rating.comment, null);
  }
});

test("a comment of exactly 500 characters is accepted", async () => {
  const result = await rate(review.addReservation(), { comment: "x".repeat(500) });

  assert.equal(result.status, 201);
  assert.equal(result.body.rating.comment.length, 500);
});

test("invalid stars, comment or reservationId are rejected before booking is asked", async () => {
  const reservationId = review.addReservation();
  const cases = [
    [{ reservationId, stars: 0 }, ["stars"]],
    [{ reservationId, stars: 6 }, ["stars"]],
    [{ reservationId, stars: 3.5 }, ["stars"]],
    [{ reservationId, stars: "5" }, ["stars"]],
    [{ reservationId }, ["stars"]],
    [{ reservationId, stars: 4, comment: "x".repeat(501) }, ["comment"]],
    [{ reservationId, stars: 4, comment: 42 }, ["comment"]],
    [{ reservationId: "neni-uuid", stars: 4 }, ["reservationId"]],
    [{ stars: 4 }, ["reservationId"]],
  ];

  for (const [body, invalidFields] of cases) {
    const result = await review.call("/rating/create", { body });

    assert.equal(result.status, 400, JSON.stringify(body));
    assert.equal(result.body.code, "rating/invalidDtoIn");
    assert.deepEqual(result.body.params.invalidFields, invalidFields, JSON.stringify(body));
  }
  assert.equal(review.booking.requestList.length, 0);
  assert.equal(storedRatings().length, 0);
});

test("a reservation that does not exist cannot be rated", async () => {
  const reservationId = "e0000000-0000-4000-8000-000000000099";

  const result = await rate(reservationId);

  assert.equal(result.status, 404);
  assert.equal(result.body.code, "rating/create/reservationNotFound");
  assert.deepEqual(result.body.params, { reservationId });
});

test("only the author of the reservation can rate it", async () => {
  const reservationId = review.addReservation();

  const result = await rate(reservationId, {}, { headers: OTHER_ATHLETE });

  assert.equal(result.status, 403);
  assert.equal(result.body.code, "user/forbidden");
  assert.equal(result.body.message, "Hodnotit může jen autor rezervace.");
  assert.equal(storedRatings().length, 0);
});

test("only a completed reservation can be rated", async () => {
  for (const state of ["created", "confirmed", "cancelled"]) {
    const reservationId = review.addReservation({ state });

    const result = await rate(reservationId);

    assert.equal(result.status, 409, state);
    assert.equal(result.body.code, "rating/create/reservationNotCompleted");
    assert.deepEqual(result.body.params, { reservationId, state });
  }
  assert.equal(storedRatings().length, 0);
});

test("a reservation can be rated only once and the first rating stays", async () => {
  const reservationId = review.addReservation();

  const first = await rate(reservationId, { stars: 5, comment: "První" });
  const second = await rate(reservationId, { stars: 1, comment: "Druhé" });

  assert.equal(first.status, 201);
  assert.equal(second.status, 409);
  assert.equal(second.body.code, "rating/create/alreadyRated");
  assert.deepEqual(second.body.params, { reservationId });
  const [stored] = storedRatings();
  assert.equal(storedRatings().length, 1);
  assert.equal(stored.rating, 5);
  assert.equal(stored.comment, "První");
});

test("parallel attempts to rate one reservation store exactly one rating", async () => {
  const reservationId = review.addReservation();

  const results = await Promise.all(
    Array.from({ length: 10 }, (unused, index) => rate(reservationId, { stars: (index % 5) + 1 })),
  );

  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(
    results.filter((result) => result.status === 409 && result.body.code === "rating/create/alreadyRated").length,
    9,
  );
  assert.equal(storedRatings().length, 1);
});

test("only a signed-in athlete can rate", async () => {
  const reservationId = review.addReservation();

  const anonymous = await rate(reservationId, {}, { headers: {} });
  const operator = await rate(reservationId, {}, { headers: OPERATOR });

  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.code, "user/unauthenticated");
  assert.equal(operator.status, 403);
  assert.equal(operator.body.code, "user/forbidden");
  assert.equal(review.booking.requestList.length, 0);
});

test("requests that do not come through the gateway are refused", async () => {
  const reservationId = review.addReservation();

  for (const gatewaySecret of [null, "spatny-klic"]) {
    const result = await rate(reservationId, {}, { gatewaySecret });

    assert.equal(result.status, 403);
    assert.equal(result.body.code, "user/forbidden");
  }
  assert.equal(storedRatings().length, 0);
});

test("when booking cannot verify the reservation nothing is saved", async (t) => {
  t.mock.method(console, "error", () => {});
  const reservationId = review.addReservation();

  for (const failure of ["error", "network"]) {
    review.booking.state.failure = failure;

    const result = await rate(reservationId);

    assert.equal(result.status, 502, failure);
    assert.equal(result.body.code, "rating/create/bookingUnavailable");
  }
  assert.equal(storedRatings().length, 0);
});

test("unknown input keys are reported as a warning", async () => {
  const result = await rate(review.addReservation(), { mood: "super" });

  assert.equal(result.status, 201);
  assert.deepEqual(result.body.warnings, [
    {
      code: "rating/create/unsupportedKeys",
      message: "Vstup obsahuje nepodporované klíče.",
      params: { unsupportedKeyList: ["mood"] },
    },
  ]);
});
