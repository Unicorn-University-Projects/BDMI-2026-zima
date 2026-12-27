import http from "node:http";
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ATHLETE_ID, GROUND, startReview } from "./helpers.js";

async function startFakeAudit() {
  const recordList = [];
  const state = { failure: false };
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    recordList.push({ path: req.url, systemKey: req.headers["x-system-key"], body: JSON.parse(body) });
    res.writeHead(state.failure ? 500 : 201, { "Content-Type": "application/json" });
    res.end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    recordList,
    state,
    close() {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

const audit = await startFakeAudit();
process.env.AUDIT_URL = audit.url;
process.env.SYSTEM_KEY = "testovaci-systemovy-klic";
const review = await startReview();

beforeEach(() => {
  review.reset();
  audit.recordList.length = 0;
  audit.state.failure = false;
});

after(async () => {
  await review.close();
  await audit.close();
});

test("nové hodnocení se zapíše do auditu bez komentáře", async () => {
  const reservationId = review.addReservation();
  const res = await review.call("/rating/create", { body: { reservationId, stars: 4, comment: "Dobrý kurt." } });

  assert.equal(res.status, 201);
  assert.deepEqual(audit.recordList, [
    {
      path: "/audit/create",
      systemKey: "testovaci-systemovy-klic",
      body: {
        entityType: "rating",
        entityId: res.body.rating.id,
        action: "create",
        userId: ATHLETE_ID,
        changes: { reservationId, sportsGroundId: GROUND.court1, stars: 4 },
      },
    },
  ]);
});

test("odmítnuté hodnocení se nezapíše", async () => {
  const reservationId = review.addReservation({ state: "confirmed" });
  const res = await review.call("/rating/create", { body: { reservationId, stars: 4 } });

  assert.equal(res.status, 409);
  assert.equal(audit.recordList.length, 0);
});

test("výpadek auditu hodnocení nezastaví", async () => {
  audit.state.failure = true;
  const res = await review.call("/rating/create", { body: { reservationId: review.addReservation(), stars: 5 } });
  assert.equal(res.status, 201);
});

test("nedostupný audit nezastaví uložení hodnocení", async (t) => {
  const unusedServer = http.createServer();
  await new Promise((resolve) => unusedServer.listen(0, "127.0.0.1", resolve));
  const unusedPort = unusedServer.address().port;
  await new Promise((resolve) => unusedServer.close(resolve));

  const previousAuditUrl = process.env.AUDIT_URL;
  process.env.AUDIT_URL = `http://127.0.0.1:${unusedPort}`;
  t.mock.method(console, "error", () => {});
  try {
    const res = await review.call("/rating/create", {
      body: { reservationId: review.addReservation(), stars: 5 },
    });

    assert.equal(res.status, 201);
    assert.equal(review.memoryStore.state.ratings.size, 1);
  } finally {
    process.env.AUDIT_URL = previousAuditUrl;
  }
});
