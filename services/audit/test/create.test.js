import { test, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const SYSTEM_KEY = "testovaci-systemovy-klic";
const USER_ID = "a0000000-0000-4000-8000-000000000003";

process.env.SYSTEM_KEY = SYSTEM_KEY;
process.env.AUDIT_MEMORY_DB = "1";
const { default: app } = await import("../src/app.js");
const { default: memoryStore } = await import("../src/dao/memory-store.js");

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/audit/create`;

after(() => {
  server.closeAllConnections();
  server.close();
});

async function create(dtoIn) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-System-Key": SYSTEM_KEY },
    body: JSON.stringify(dtoIn),
  });
  return { status: res.status, body: await res.json() };
}

test("přihlášení se uloží", async () => {
  memoryStore.reset();
  const { status, body } = await create({
    entityType: "user",
    entityId: USER_ID,
    action: "sign_in",
    userId: USER_ID,
    changes: { method: "password" },
  });

  assert.equal(status, 201);
  assert.equal(body.auditLog.action, "sign_in");
  assert.equal(memoryStore.state.auditLogs.length, 1);
});

test("neúspěšné přihlášení se uloží i bez entityId", async () => {
  memoryStore.reset();
  const { status, body } = await create({ entityType: "user", entityId: null, action: "sign_in_failed" });

  assert.equal(status, 201);
  assert.equal(body.auditLog.entityId, null);
  assert.equal(body.auditLog.userId, null);
});

test("ostatní akce bez entityId → 400", async () => {
  memoryStore.reset();
  for (const action of ["create", "update", "delete", "status_change", "sign_in"]) {
    const { status, body } = await create({ entityType: "user", entityId: null, action });
    assert.equal(status, 400, action);
    assert.deepEqual(body.params.invalidFields, ["entityId"]);
  }
  assert.equal(memoryStore.state.auditLogs.length, 0);
});

test("neznámá akce → 400", async () => {
  const { status, body } = await create({ entityType: "user", entityId: USER_ID, action: "login" });
  assert.equal(status, 400);
  assert.ok(body.params.invalidFields.includes("action"));
});
