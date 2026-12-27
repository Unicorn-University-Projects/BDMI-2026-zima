import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createEchoService, startGateway } from "./helpers.js";

const accounts = new Map();
const getMeCalls = [];
const echo = createEchoService("auth");

function fakeAuth(req, res) {
  if (req.method === "GET" && req.url === "/user/getMe") {
    const userId = req.headers["x-user-id"];
    getMeCalls.push(userId);
    const account = accounts.get(userId);
    if (account === "down") {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ code: "user/getMe/failed" }));
    }
    if (account === "network") return req.socket.destroy();
    if (account === "invalid-json") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end("{");
    }
    if (account === "slow") {
      const timer = setTimeout(() => {
        if (res.destroyed) return;
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ id: userId, passwordChangedAt: null }));
      }, 3500);
      res.on("close", () => clearTimeout(timer));
      return;
    }
    if (!account) {
      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ code: "user/notFound" }));
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify({ id: userId, passwordChangedAt: account.passwordChangedAt }));
  }
  return echo(req, res);
}

const gateway = await startGateway({ authService: fakeAuth });
after(() => gateway.close());

const nowSeconds = () => Math.floor(Date.now() / 1000);

function tokenIssuedAt(userId, iat) {
  return gateway.tokenFor("athlete", { iat }, userId);
}

function listReservations(token) {
  return gateway.call("/booking/reservation/listMine", { token, body: {} });
}

test("token vydaný před změnou hesla už neplatí", async () => {
  const userId = "a0000000-0000-4000-8000-000000000101";
  const changedAt = Date.now() - 60_000;
  accounts.set(userId, { passwordChangedAt: new Date(changedAt).toISOString() });

  const res = await listReservations(tokenIssuedAt(userId, Math.floor(changedAt / 1000) - 600));

  assert.equal(res.status, 401);
  assert.equal(res.body.code, "user/unauthenticated");
  assert.equal(res.body.message, "Heslo se změnilo, přihlaste se prosím znovu.");
});

test("token vydaný po změně hesla platí", async () => {
  const userId = "a0000000-0000-4000-8000-000000000102";
  accounts.set(userId, { passwordChangedAt: new Date(Date.now() - 60_000).toISOString() });

  const res = await listReservations(tokenIssuedAt(userId, nowSeconds()));

  assert.equal(res.status, 200);
  assert.equal(res.body.service, "booking");
  assert.equal(res.body.headers["x-user-id"], userId);
});

test("token vydaný ve stejné vteřině jako změna hesla platí", async () => {
  const userId = "a0000000-0000-4000-8000-000000000103";
  const changedAt = Math.ceil(Date.now() / 1000) * 1000;
  accounts.set(userId, { passwordChangedAt: new Date(changedAt).toISOString() });

  const res = await listReservations(tokenIssuedAt(userId, changedAt / 1000 - 1));

  assert.equal(res.status, 200);
});

test("uživatel, který heslo nikdy neměnil, zůstává přihlášený", async () => {
  const userId = "a0000000-0000-4000-8000-000000000104";
  accounts.set(userId, { passwordChangedAt: null });

  const res = await listReservations(tokenIssuedAt(userId, nowSeconds() - 1800));

  assert.equal(res.status, 200);
});

test("token smazaného uživatele neplatí", async () => {
  const res = await listReservations(tokenIssuedAt("a0000000-0000-4000-8000-000000000105", nowSeconds()));

  assert.equal(res.status, 401);
  assert.equal(res.body.code, "user/unauthenticated");
});

test("výpadek auth služby uživatele neodhlásí", async (t) => {
  t.mock.method(console, "error", () => {});
  const userId = "a0000000-0000-4000-8000-000000000106";
  accounts.set(userId, "down");

  const res = await listReservations(tokenIssuedAt(userId, nowSeconds()));

  assert.equal(res.status, 200);
});

test("nedostupná auth síťová služba neodhlásí uživatele", async (t) => {
  t.mock.method(console, "error", () => {});
  const userId = "a0000000-0000-4000-8000-000000000109";
  accounts.set(userId, "network");

  const res = await listReservations(tokenIssuedAt(userId, nowSeconds()));

  assert.equal(res.status, 200);
  assert.equal(getMeCalls.filter((id) => id === userId).length, 1);
});

test("chybný passwordChangedAt se považuje za neznámý čas změny hesla", async () => {
  const userId = "a0000000-0000-4000-8000-000000000110";
  accounts.set(userId, { passwordChangedAt: "not-a-date" });

  const res = await listReservations(tokenIssuedAt(userId, nowSeconds() - 60));

  assert.equal(res.status, 200);
  assert.equal(getMeCalls.filter((id) => id === userId).length, 1);
});

test("neparsovatelná odpověď auth služby nepřeruší požadavek", async (t) => {
  t.mock.method(console, "error", () => {});
  const userId = "a0000000-0000-4000-8000-000000000111";
  accounts.set(userId, "invalid-json");
  const token = tokenIssuedAt(userId, nowSeconds());

  assert.equal((await listReservations(token)).status, 200);
  assert.equal((await listReservations(token)).status, 200);
  assert.equal(getMeCalls.filter((id) => id === userId).length, 2);
});

test("timeout auth služby nepřeruší požadavek na chráněnou službu", async (t) => {
  t.mock.method(console, "error", () => {});
  const userId = "a0000000-0000-4000-8000-000000000112";
  accounts.set(userId, "slow");

  const res = await listReservations(tokenIssuedAt(userId, nowSeconds()));

  assert.equal(res.status, 200);
  assert.equal(getMeCalls.filter((id) => id === userId).length, 1);
});

test("stav hesla se krátce pamatuje, auth se neptá při každém požadavku", async () => {
  const userId = "a0000000-0000-4000-8000-000000000107";
  accounts.set(userId, { passwordChangedAt: null });
  const token = tokenIssuedAt(userId, nowSeconds());

  for (let index = 0; index < 3; index += 1) {
    assert.equal((await listReservations(token)).status, 200);
  }

  assert.equal(getMeCalls.filter((id) => id === userId).length, 1);
});

test("gateway použije stav hesla z cache a po expiraci odmítne starý token", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);

  const userId = "a0000000-0000-4000-8000-000000000108";
  accounts.set(userId, { passwordChangedAt: null });
  const token = tokenIssuedAt(userId, Math.floor(now / 1000) - 60);

  assert.equal((await listReservations(token)).status, 200);

  accounts.set(userId, { passwordChangedAt: new Date(now).toISOString() });

  assert.equal((await listReservations(token)).status, 200);
  assert.equal(getMeCalls.filter((id) => id === userId).length, 1);

  now += 10_001;
  const res = await listReservations(token);

  assert.equal(res.status, 401);
  assert.equal(res.body.code, "user/unauthenticated");
  assert.equal(getMeCalls.filter((id) => id === userId).length, 2);
});

test("veřejné příkazy se na heslo neptají", async () => {
  const before = getMeCalls.length;

  const res = await gateway.call("/auth/user/register", { body: {} });

  assert.equal(res.status, 200);
  assert.equal(getMeCalls.length, before);
});
