import assert from "node:assert/strict";
import { after, test } from "node:test";

delete process.env.REVIEW_MEMORY_DB;

const { default: pool } = await import("../src/db.js");
const { default: ratingDao, AlreadyRatedError } = await import("../src/dao/rating-dao.js");

const originalExecute = pool.execute;

after(async () => {
  pool.execute = originalExecute;
  await pool.end();
});

const RESERVATION_ID = "e0000000-0000-4000-8000-000000000001";
const SPORTS_GROUND_ID = "d0000000-0000-4000-8000-000000000001";
const ATHLETE_ID = "a0000000-0000-4000-8000-000000000003";

function stubExecute(resultList) {
  const calls = [];
  pool.execute = async (sql, params) => {
    calls.push({ sql, params });
    const result = resultList.shift();
    if (result instanceof Error) throw result;
    return result;
  };
  return calls;
}

function newRating(createdAt = new Date("2026-11-23T23:30:00Z")) {
  return {
    id: "f0000000-0000-4000-8000-000000000009",
    reservationId: RESERVATION_ID,
    athleteId: ATHLETE_ID,
    sportsGroundId: SPORTS_GROUND_ID,
    stars: 4,
    comment: null,
    createdAt,
  };
}

test("create stores the stars in the rating column with the time in UTC", async () => {
  const calls = stubExecute([[{ affectedRows: 1 }]]);

  const rating = await ratingDao.create(newRating());

  assert.match(calls[0].sql, /INSERT INTO ratings \(id, reservationId, rating, comment, createdAt\)/);
  assert.deepEqual(calls[0].params, [
    "f0000000-0000-4000-8000-000000000009",
    RESERVATION_ID,
    4,
    null,
    "2026-11-23 23:30:00",
  ]);
  assert.deepEqual(rating, {
    id: "f0000000-0000-4000-8000-000000000009",
    reservationId: RESERVATION_ID,
    athleteId: ATHLETE_ID,
    sportsGroundId: SPORTS_GROUND_ID,
    stars: 4,
    date: "2026-11-24",
    comment: null,
  });
});

test("a second rating of the same reservation becomes AlreadyRatedError", async () => {
  const duplicate = Object.assign(new Error("Duplicate entry"), {
    code: "ER_DUP_ENTRY",
    sqlMessage: `Duplicate entry '${RESERVATION_ID}' for key 'ratings.uq_ratings_reservation'`,
  });
  const otherError = Object.assign(new Error("Cannot add or update a child row"), {
    code: "ER_NO_REFERENCED_ROW_2",
  });

  stubExecute([duplicate]);
  await assert.rejects(ratingDao.create(newRating()), AlreadyRatedError);

  stubExecute([otherError]);
  await assert.rejects(ratingDao.create(newRating()), (error) => error === otherError);
});

test("ratings of a sports ground are read through the reservation, newest first and paged", async () => {
  const calls = stubExecute([
    [[{ total: 7 }]],
    [
      [
        {
          id: "f0000000-0000-4000-8000-000000000002",
          reservationId: RESERVATION_ID,
          athleteId: ATHLETE_ID,
          sportsGroundId: SPORTS_GROUND_ID,
          rating: 5,
          comment: "Výborně připravená antuka.",
          createdAt: new Date("2026-11-07T10:00:00Z"),
        },
      ],
    ],
  ]);

  const page = await ratingDao.listBySportsGround(SPORTS_GROUND_ID, { pageIndex: 2, pageSize: 3 });

  assert.match(calls[1].sql, /JOIN reservations r ON r\.id = rt\.reservationId/);
  assert.match(calls[1].sql, /WHERE r\.sportsGroundId = \?/);
  assert.match(calls[1].sql, /ORDER BY rt\.createdAt DESC, rt\.id DESC/);
  assert.deepEqual(calls[1].params, [SPORTS_GROUND_ID, "3", "6"]);
  assert.deepEqual(page, {
    itemList: [
      {
        id: "f0000000-0000-4000-8000-000000000002",
        reservationId: RESERVATION_ID,
        athleteId: ATHLETE_ID,
        sportsGroundId: SPORTS_GROUND_ID,
        stars: 5,
        date: "2026-11-07",
        comment: "Výborně připravená antuka.",
      },
    ],
    pageInfo: { pageIndex: 2, pageSize: 3, total: 7 },
  });
});

test("the average is rounded to one decimal and is null without ratings", async () => {
  stubExecute([[[{ averageRating: "4.3333", ratingCount: 3 }]]]);
  assert.deepEqual(await ratingDao.getAverageBySportsGround(SPORTS_GROUND_ID), {
    averageRating: 4.3,
    ratingCount: 3,
  });

  stubExecute([[[{ averageRating: null, ratingCount: 0 }]]]);
  assert.deepEqual(await ratingDao.getAverageBySportsGround(SPORTS_GROUND_ID), {
    averageRating: null,
    ratingCount: 0,
  });
});
