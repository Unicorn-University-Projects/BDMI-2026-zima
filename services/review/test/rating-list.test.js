import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { ATHLETE, ATHLETE_ID, GROUND, OPERATOR, OTHER_ATHLETE_ID, startReview } from "./helpers.js";

const review = await startReview();

after(() => review.close());
beforeEach(() => review.reset());

const DEFAULT_PAGE_INFO = { pageIndex: 0, pageSize: 50, total: 0 };

test("lists ratings of a sports ground newest first with the average and count", async () => {
  const older = review.addRating({ stars: 5, comment: "Super antuka", createdAt: "2026-11-01T09:00:00Z" });
  const newer = review.addRating({ stars: 4, createdAt: "2026-11-05T09:00:00Z" });
  const newest = review.addRating({ stars: 4, createdAt: "2026-11-20T09:00:00Z" });
  review.addRating({ sportsGroundId: GROUND.court2, stars: 1, createdAt: "2026-11-21T09:00:00Z" });

  const result = await review.call(`/rating/list?sportsGroundId=${GROUND.court1}`, { headers: OPERATOR });

  assert.equal(result.status, 200);
  assert.deepEqual(
    result.body.itemList.map((item) => item.id),
    [newest.id, newer.id, older.id],
  );
  assert.deepEqual(result.body.itemList[2], {
    id: older.id,
    sportsGroundId: GROUND.court1,
    stars: 5,
    date: "2026-11-01",
    comment: "Super antuka",
    isMine: false,
  });
  assert.equal(result.body.itemList[2].athleteId, undefined);
  assert.equal(result.body.averageRating, 4.3);
  assert.equal(result.body.ratingCount, 3);
  assert.deepEqual(result.body.pageInfo, { ...DEFAULT_PAGE_INFO, total: 3 });
});

test("a sports ground without ratings has no average", async () => {
  const result = await review.call(`/rating/list?sportsGroundId=${GROUND.court2}`);

  assert.equal(result.status, 200);
  assert.deepEqual(result.body, {
    itemList: [],
    pageInfo: DEFAULT_PAGE_INFO,
    averageRating: null,
    ratingCount: 0,
  });
});

test("ratings of a sports ground can be paged with GET and POST", async () => {
  ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"].forEach((day, index) =>
    review.addRating({ stars: index + 1, createdAt: `${day}T09:00:00Z` }),
  );

  const get = await review.call(`/rating/list?sportsGroundId=${GROUND.court1}&pageIndex=1&pageSize=2`);
  const post = await review.call("/rating/list", {
    body: { sportsGroundId: GROUND.court1, pageIndex: 2, pageSize: 2 },
  });

  assert.deepEqual(get.body.itemList.map((item) => item.date), ["2026-11-03", "2026-11-02"]);
  assert.deepEqual(get.body.pageInfo, { pageIndex: 1, pageSize: 2, total: 5 });
  assert.equal(get.body.averageRating, 3);
  assert.equal(get.body.ratingCount, 5);
  assert.deepEqual(post.body.itemList.map((item) => item.date), ["2026-11-01"]);
  assert.deepEqual(post.body.pageInfo, { pageIndex: 2, pageSize: 2, total: 5 });
});

test("a new rating appears in the list and changes the average", async () => {
  review.addRating({ stars: 2, createdAt: "2026-11-01T09:00:00Z" });
  const reservationId = review.addReservation();

  const created = await review.call("/rating/create", { body: { reservationId, stars: 5 } });
  const list = await review.call(`/rating/list?sportsGroundId=${GROUND.court1}`);

  assert.equal(created.status, 201);
  assert.equal(list.body.itemList[0].id, created.body.rating.id);
  assert.equal(list.body.averageRating, 3.5);
  assert.equal(list.body.ratingCount, 2);
});

test("ratings of chosen reservations show which ones are already rated", async () => {
  const rated = review.addRating({ athleteId: ATHLETE_ID, stars: 5, createdAt: "2026-11-21T09:00:00Z" });
  const ratedLater = review.addRating({ athleteId: ATHLETE_ID, stars: 2, createdAt: "2026-11-22T09:00:00Z" });
  const notRated = "e0000000-0000-4000-8000-000000000077";

  const commaSeparated = await review.call(`/rating/list?reservationIdList=${rated.reservationId},${notRated}`);
  const repeated = await review.call(
    `/rating/list?reservationIdList=${rated.reservationId}&reservationIdList=${ratedLater.reservationId}`,
  );
  const post = await review.call("/rating/list", {
    body: { reservationIdList: [rated.reservationId, ratedLater.reservationId, notRated] },
  });

  assert.equal(commaSeparated.status, 200);
  assert.deepEqual(commaSeparated.body, {
    itemList: [
      {
        id: rated.id,
        reservationId: rated.reservationId,
        athleteId: ATHLETE_ID,
        sportsGroundId: GROUND.court1,
        stars: 5,
        date: "2026-11-21",
        comment: null,
        isMine: true,
      },
    ],
  });
  assert.deepEqual(
    repeated.body.itemList.map((item) => item.reservationId),
    [ratedLater.reservationId, rated.reservationId],
  );
  assert.deepEqual(
    post.body.itemList.map((item) => item.reservationId),
    [ratedLater.reservationId, rated.reservationId],
  );
});

test("exactly one of sportsGroundId and reservationIdList must be given", async () => {
  for (const path of [
    "/rating/list",
    `/rating/list?sportsGroundId=${GROUND.court1}&reservationIdList=${GROUND.court2}`,
  ]) {
    const result = await review.call(path);

    assert.equal(result.status, 400, path);
    assert.equal(result.body.code, "rating/invalidDtoIn");
    assert.deepEqual(result.body.params.invalidFields, ["sportsGroundId", "reservationIdList"]);
  }
});

test("invalid list input is rejected", async () => {
  const cases = [
    ["/rating/list?sportsGroundId=abc", ["sportsGroundId"]],
    [`/rating/list?sportsGroundId=${GROUND.court1}&pageSize=1001`, ["pageSize"]],
    [`/rating/list?sportsGroundId=${GROUND.court1}&pageSize=0`, ["pageSize"]],
    [`/rating/list?sportsGroundId=${GROUND.court1}&pageIndex=-1`, ["pageIndex"]],
    ["/rating/list?reservationIdList=abc", ["reservationIdList"]],
    ["/rating/list?reservationIdList=", ["reservationIdList"]],
  ];

  for (const [path, invalidFields] of cases) {
    const result = await review.call(path);

    assert.equal(result.status, 400, path);
    assert.equal(result.body.code, "rating/invalidDtoIn");
    assert.deepEqual(result.body.params.invalidFields, invalidFields, path);
  }

  const tooMany = await review.call("/rating/list", {
    body: { reservationIdList: Array.from({ length: 1001 }, () => crypto.randomUUID()) },
  });
  assert.equal(tooMany.status, 400);
  assert.deepEqual(tooMany.body.params.invalidFields, ["reservationIdList"]);
});

test("every signed-in user can list ratings", async () => {
  const path = `/rating/list?sportsGroundId=${GROUND.court1}`;

  for (const headers of [ATHLETE, OPERATOR]) {
    const result = await review.call(path, { headers });
    assert.equal(result.status, 200);
  }

  const anonymous = await review.call(path, { headers: {} });
  const withoutRole = await review.call(path, { headers: { "X-User-Id": ATHLETE_ID } });
  const withoutGateway = await review.call(path, { gatewaySecret: null });

  assert.equal(anonymous.status, 401);
  assert.equal(withoutRole.status, 403);
  assert.equal(withoutRole.body.code, "user/forbidden");
  assert.equal(withoutGateway.status, 403);
});

test("sports ground listing returns athleteId and reservationId only for own rating", async () => {
  const mine = review.addRating({ athleteId: ATHLETE_ID, stars: 5, createdAt: "2026-11-21T09:00:00Z" });
  review.addRating({ athleteId: OTHER_ATHLETE_ID, stars: 1, createdAt: "2026-11-22T09:00:00Z" });
  const path = `/rating/list?sportsGroundId=${GROUND.court1}`;

  const [foreignItem, mineItem] = (await review.call(path)).body.itemList;
  assert.equal(mineItem.isMine, true);
  assert.equal(mineItem.athleteId, ATHLETE_ID);
  assert.equal(mineItem.reservationId, mine.reservationId);
  assert.equal(foreignItem.isMine, false);
  assert.equal("athleteId" in foreignItem, false);
  assert.equal("reservationId" in foreignItem, false);

  const forOperator = await review.call(path, { headers: OPERATOR });
  assert.ok(forOperator.body.itemList.every((item) => !("athleteId" in item) && !("reservationId" in item)));
});

test("athlete listing by reservationIdList keeps only own ratings", async () => {
  const mine = review.addRating({ athleteId: ATHLETE_ID, stars: 5, createdAt: "2026-11-21T09:00:00Z" });
  const foreign = review.addRating({ athleteId: OTHER_ATHLETE_ID, stars: 1, createdAt: "2026-11-22T09:00:00Z" });

  const result = await review.call(
    `/rating/list?reservationIdList=${mine.reservationId},${foreign.reservationId}`,
  );

  assert.equal(result.status, 200);
  assert.deepEqual(
    result.body.itemList.map((item) => item.reservationId),
    [mine.reservationId],
  );
  assert.equal(result.body.itemList[0].athleteId, ATHLETE_ID);
  assert.equal(result.body.itemList[0].isMine, true);
});

test("inactive sports ground is hidden from non-owners", async () => {
  review.venue.sportsGrounds.set(GROUND.court1, {
    id: GROUND.court1,
    status: "inactive",
    venueId: "c0000000-0000-4000-8000-000000000001",
  });
  review.addRating({ stars: 5, createdAt: "2026-11-21T09:00:00Z" });

  const athlete = await review.call(`/rating/list?sportsGroundId=${GROUND.court1}`);
  assert.equal(athlete.status, 404);
  assert.equal(athlete.body.code, "sportsGround/notFound");

  const owner = await review.call(`/rating/list?sportsGroundId=${GROUND.court1}`, { headers: OPERATOR });
  assert.equal(owner.status, 200);
  assert.equal(owner.body.itemList.length, 1);
});

test("missing sports ground returns 404", async () => {
  const result = await review.call("/rating/list?sportsGroundId=00000000-0000-4000-8000-000000000099");
  assert.equal(result.status, 404);
  assert.equal(result.body.code, "sportsGround/notFound");
});
