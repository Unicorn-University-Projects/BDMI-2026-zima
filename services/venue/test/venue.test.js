import assert from "node:assert/strict";
import http from "node:http";
import { after, before, beforeEach, test } from "node:test";

const GATEWAY_SECRET = "venue-tests-gateway-secret";
const SYSTEM_KEY = "venue-tests-system-key";
const OPERATOR = {
  "X-User-Id": "a0000000-0000-4000-8000-000000000001",
  "X-User-Role": "operator",
};
const ATHLETE = {
  "X-User-Id": "a0000000-0000-4000-8000-000000000002",
  "X-User-Role": "athlete",
};
const VENUE_INPUT = {
  name: "Testovací areál",
  street: "Testovací",
  streetNumber: "1",
  city: "Praha",
  emailAddress: "venue@example.test",
  phoneNumber: "+420777000111",
};

const auditRecords = [];
const auditState = { status: 201 };
const auditServer = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  auditRecords.push({
    path: req.url,
    systemKey: req.headers["x-system-key"],
    body: JSON.parse(body),
  });
  res.writeHead(auditState.status, { "Content-Type": "application/json" });
  res.end("{}");
});
await new Promise((resolve) => auditServer.listen(0, "127.0.0.1", resolve));

process.env.AUDIT_URL = `http://127.0.0.1:${auditServer.address().port}`;
process.env.SYSTEM_KEY = SYSTEM_KEY;
process.env.VENUE_MEMORY_DB = "1";
process.env.GATEWAY_INTERNAL_SECRET = GATEWAY_SECRET;

const { default: app } = await import("../src/app.js");
const { default: memoryStore } = await import("../src/dao/memory-store.js");
const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}`;

beforeEach(() => {
  memoryStore.reset();
  auditRecords.length = 0;
  auditState.status = 201;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  auditServer.closeAllConnections();
  await new Promise((resolve) => auditServer.close(resolve));
});

async function call(path, { method = "GET", headers = OPERATOR, body } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "X-Gateway-Secret": GATEWAY_SECRET,
      ...headers,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function createVenue(body = VENUE_INPUT, headers = OPERATOR) {
  return call("/venue/create", { method: "POST", headers, body });
}

test("provozovatel vytvoří areál, vypíše své areály a načte veřejný detail", async () => {
  const created = await createVenue({ ...VENUE_INPUT, name: "  Testovací   areál ", extra: true });

  assert.equal(created.status, 201);
  assert.equal(created.body.venue.name, "Testovací areál");
  assert.deepEqual(created.body.warnings[0].params.unsupportedKeyList, ["extra"]);

  const [record] = auditRecords;
  assert.equal(record.path, "/audit/create");
  assert.equal(record.systemKey, SYSTEM_KEY);
  assert.equal(record.body.entityType, "venue");
  assert.equal(record.body.entityId, created.body.venue.id);
  assert.equal(record.body.action, "create");
  assert.deepEqual(record.body.changes, { name: "Testovací areál" });

  const list = await call("/venue/list");
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.itemList.map((venue) => venue.id), [created.body.venue.id]);

  const detail = await call(`/venue/get?id=${created.body.venue.id}&extra=true`, {
    headers: ATHLETE,
  });
  assert.equal(detail.status, 200);
  assert.equal(detail.body.venue.id, created.body.venue.id);
  assert.deepEqual(detail.body.warnings[0].params.unsupportedKeyList, ["extra"]);
});

test("úprava a smazání vlastního areálu zaznamenají změny do auditu", async () => {
  const created = await createVenue();
  const id = created.body.venue.id;

  const updated = await call("/venue/update", {
    method: "PUT",
    body: { ...VENUE_INPUT, id, name: "Upravený areál" },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.venue.name, "Upravený areál");
  assert.deepEqual(auditRecords[1].body.changes, {
    name: { from: "Testovací areál", to: "Upravený areál" },
  });

  const deleted = await call("/venue/delete", { method: "DELETE", body: { id } });
  assert.equal(deleted.status, 200);
  assert.equal(auditRecords[2].body.action, "delete");
  assert.equal(auditRecords[2].body.entityId, id);
  assert.deepEqual(auditRecords[2].body.changes, { name: "Upravený areál" });

  const missing = await call(`/venue/get?id=${id}`, { headers: ATHLETE });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.code, "venue/notFound");
});

test("chyba auditní služby nezabrání vytvoření areálu", async (t) => {
  auditState.status = 500;
  t.mock.method(console, "error", () => {});

  const created = await createVenue();

  assert.equal(created.status, 201);
  assert.equal(memoryStore.state.venues.size, 1);
  assert.equal(auditRecords.length, 1);
});

test("seznam, detail a změny areálů odmítnou nepovolené role a vstupy", async () => {
  const created = await createVenue();
  const id = created.body.venue.id;

  assert.equal((await call("/venue/list", { headers: ATHLETE })).status, 403);
  assert.equal((await call("/venue/list", { headers: {} })).status, 401);
  assert.equal((await call("/venue/get", { headers: ATHLETE })).status, 400);
  assert.equal((await call("/venue/get?id=not-a-uuid", { headers: ATHLETE })).status, 400);

  const foreignOperator = {
    "X-User-Id": "a0000000-0000-4000-8000-000000000003",
    "X-User-Role": "operator",
  };
  const update = await call("/venue/update", {
    method: "PUT",
    headers: foreignOperator,
    body: { ...VENUE_INPUT, id },
  });
  assert.equal(update.status, 403);

  const remove = await call("/venue/delete", {
    method: "DELETE",
    headers: foreignOperator,
    body: { id },
  });
  assert.equal(remove.status, 403);
  assert.equal(auditRecords.length, 1);
});

test("duplicitní areál a neplatné telefonní číslo se odmítnou", async () => {
  assert.equal((await createVenue()).status, 201);

  const duplicate = await createVenue();
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.code, "venue/create/venueAlreadyExists");

  const invalidPhone = await createVenue({ ...VENUE_INPUT, phoneNumber: "123" });
  assert.equal(invalidPhone.status, 400);
  assert.ok(invalidPhone.body.params.invalidFields.includes("phoneNumber"));
  assert.equal(auditRecords.length, 1);
});
