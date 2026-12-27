import crypto from "node:crypto";
import http from "node:http";
import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { startAuth, USER_ID } from "./helpers.js";

const EMAIL = "petra@test.cz";
const PASSWORD = "Heslo123!";
const NEW_PASSWORD = "NoveHeslo456!";
const SYSTEM_KEY = "testovaci-systemovy-klic";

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
process.env.SYSTEM_KEY = SYSTEM_KEY;
const auth = await startAuth();
const { default: userDao } = await import("../src/dao/user-dao.js");

const passwordHash = bcrypt.hashSync(PASSWORD, 4);
let user;

function withNewPassword(hash) {
  return {
    ...user,
    passwordHash: hash,
    passwordChangedAt: new Date(),
    passwordResetTokenHash: null,
    passwordResetExpiresAt: null,
  };
}

Object.assign(userDao, {
  create: async (created) => (user = created),
  get: async (id) => (user?.id === id ? user : null),
  getByEmail: async (email) => (user?.email === email ? user : null),
  getByPasswordResetToken: async (tokenHash) => (user?.passwordResetTokenHash === tokenHash ? user : null),
  updateRole: async (id, role) => (user = { ...user, role }),
  update: async (id, profile) => (user = { ...user, ...profile }),
  updatePassword: async (id, hash) => (user = withNewPassword(hash)),
  updatePasswordByResetToken: async (id, tokenHash, hash) =>
    user.passwordResetTokenHash === tokenHash ? (user = withNewPassword(hash)) : null,
});

beforeEach(() => {
  audit.recordList.length = 0;
  audit.state.failure = false;
  user = {
    id: USER_ID,
    email: EMAIL,
    firstName: "Petra",
    surName: "Dvořáková",
    phoneNumber: null,
    role: "athlete",
    termsAcceptedAt: new Date(),
    passwordHash,
    passwordChangedAt: new Date("2026-12-01T10:00:00Z"),
  };
});

after(async () => {
  await auth.close();
  await audit.close();
});

function assertRecord(expected) {
  assert.equal(audit.recordList.length, 1);
  const [{ path, systemKey, body }] = audit.recordList;
  assert.equal(path, "/audit/create");
  assert.equal(systemKey, SYSTEM_KEY);
  assert.equal(body.entityType, "user");
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(body[key], value, key);
  const text = JSON.stringify(body);
  for (const secret of [PASSWORD, NEW_PASSWORD, EMAIL, "$2b$"]) assert.equal(text.includes(secret), false);
  return body;
}

test("registrace", async () => {
  user = null;
  const res = await auth.call("/user/register", {
    body: { firstName: "Petra", surName: "Nová", email: EMAIL, password: PASSWORD, role: "athlete", termsAccepted: true },
  });
  assert.equal(res.status, 200);
  assertRecord({
    action: "create",
    entityId: res.body.user.id,
    userId: res.body.user.id,
    changes: { role: "athlete", method: "password" },
  });
});

test("úspěšné přihlášení", async () => {
  const res = await auth.call("/user/signIn", { body: { email: EMAIL, password: PASSWORD } });
  assert.equal(res.status, 200);
  assertRecord({ action: "sign_in", entityId: USER_ID, userId: USER_ID, changes: { method: "password" } });
});

test("špatné heslo se zapíše k účtu, ale bez přihlášeného uživatele", async () => {
  const res = await auth.call("/user/signIn", { body: { email: EMAIL, password: NEW_PASSWORD } });
  assert.equal(res.status, 401);
  assertRecord({ action: "sign_in_failed", entityId: USER_ID, userId: null });
});

test("neexistující e-mail se zapíše bez účtu", async () => {
  const res = await auth.call("/user/signIn", { body: { email: "nikdo@test.cz", password: PASSWORD } });
  assert.equal(res.status, 401);
  assertRecord({ action: "sign_in_failed", entityId: null, userId: null });
});

test("volba role", async () => {
  user.role = null;
  const res = await auth.call("/user/setRole", {
    headers: { "X-User-Id": USER_ID },
    body: { role: "operator", termsAccepted: true },
  });
  assert.equal(res.status, 200);
  assertRecord({ action: "update", userId: USER_ID, changes: { role: { from: null, to: "operator" } } });
});

test("úprava profilu zapíše jen názvy změněných polí", async () => {
  const res = await auth.call("/user/update", {
    method: "PUT",
    headers: { "X-User-Id": USER_ID },
    body: { firstName: "Petra", surName: " Nová ", phoneNumber: "+420 777 123 456" },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(
    [res.body.user.firstName, res.body.user.surName, res.body.user.phoneNumber],
    ["Petra", "Nová", "+420 777 123 456"],
  );
  assertRecord({
    action: "update",
    entityId: USER_ID,
    userId: USER_ID,
    changes: { changedFields: ["surName", "phoneNumber"] },
  });
});

test("úprava profilu bez změny nic nezapíše", async () => {
  const res = await auth.call("/user/update", {
    method: "PUT",
    headers: { "X-User-Id": USER_ID },
    body: { firstName: "Petra", surName: "Dvořáková" },
  });
  assert.equal(res.status, 200);
  assert.equal(audit.recordList.length, 0);
});

test("prázdný telefon ho smaže, vynechaný ho nechá", async () => {
  const update = (body) =>
    auth.call("/user/update", { method: "PUT", headers: { "X-User-Id": USER_ID }, body });
  user.phoneNumber = "777123456";

  const kept = await update({ firstName: "Petra", surName: "Dvořáková" });
  assert.equal(kept.body.user.phoneNumber, "777123456");

  const removed = await update({ firstName: "Petra", surName: "Dvořáková", phoneNumber: " " });
  assert.equal(removed.body.user.phoneNumber, null);
});

test("úprava profilu nezmění e-mail, roli ani heslo", async () => {
  const res = await auth.call("/user/update", {
    method: "PUT",
    headers: { "X-User-Id": USER_ID },
    body: { firstName: "Petra", surName: "Nová", email: "jina@test.cz", role: "operator", passwordHash: "x" },
  });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.warnings[0].params.unsupportedKeyList, ["email", "role", "passwordHash"]);
  assert.deepEqual([user.email, user.role, user.passwordHash], [EMAIL, "athlete", passwordHash]);
});

test("změna hesla", async () => {
  const res = await auth.call("/user/setPassword", {
    headers: { "X-User-Id": USER_ID },
    body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
  });
  assert.equal(res.status, 200);
  const { changes } = assertRecord({ action: "update", entityId: USER_ID, userId: USER_ID });
  assert.deepEqual(changes, {
    passwordChangedAt: { from: "2026-12-01T10:00:00.000Z", to: res.body.passwordChangedAt },
  });
});

test("obnova hesla přes odkaz", async () => {
  const token = "a".repeat(64);
  user.passwordResetTokenHash = crypto.createHash("sha256").update(token).digest("hex");
  user.passwordResetExpiresAt = new Date(Date.now() + 60_000);
  const res = await auth.call("/user/resetPassword", { body: { token, newPassword: NEW_PASSWORD } });
  assert.equal(res.status, 200);
  const { changes } = assertRecord({ action: "update", entityId: USER_ID, userId: USER_ID });
  assert.equal(changes.method, "resetLink");
  assert.equal(JSON.stringify(changes).includes(token), false);
});

test("odkaz na obnovu hesla lze použít pouze jednou", async () => {
  const token = "c".repeat(64);
  user.passwordResetTokenHash = crypto.createHash("sha256").update(token).digest("hex");
  user.passwordResetExpiresAt = new Date(Date.now() + 60_000);

  const first = await auth.call("/user/resetPassword", { body: { token, newPassword: NEW_PASSWORD } });
  const second = await auth.call("/user/resetPassword", { body: { token, newPassword: NEW_PASSWORD } });

  assert.equal(first.status, 200);
  assert.equal(second.status, 400);
  assert.equal(second.body.code, "user/resetPassword/invalidResetLink");
  assert.equal(audit.recordList.length, 1);
});

test(
  "souběžná použití odkazu obnoví heslo pouze jednou",
  async (t) => {
    const token = "d".repeat(64);
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    user.passwordResetTokenHash = tokenHash;
    user.passwordResetExpiresAt = new Date(Date.now() + 60_000);

    let lookupCount = 0;
    let releaseLookups;
    const bothLookupsFinished = new Promise((resolve) => {
      releaseLookups = resolve;
    });
    t.mock.method(userDao, "getByPasswordResetToken", async (requestedHash) => {
      if (requestedHash !== tokenHash) return null;
      lookupCount += 1;
      if (lookupCount === 2) releaseLookups();
      await bothLookupsFinished;
      return user;
    });

    const results = await Promise.all([
      auth.call("/user/resetPassword", { body: { token, newPassword: NEW_PASSWORD } }),
      auth.call("/user/resetPassword", { body: { token, newPassword: NEW_PASSWORD } }),
    ]);

    assert.equal(results.filter((result) => result.status === 200).length, 1);
    const rejected = results.find((result) => result.status !== 200);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.code, "user/resetPassword/invalidResetLink");
    assert.equal(audit.recordList.length, 1);
  },
);

test("obnovení hesla s prošlým odkazem odmítne požadavek a nezapíše audit", async () => {
  const token = "b".repeat(64);
  user.passwordResetTokenHash = crypto.createHash("sha256").update(token).digest("hex");
  user.passwordResetExpiresAt = new Date(Date.now() - 1);

  const res = await auth.call("/user/resetPassword", { body: { token, newPassword: NEW_PASSWORD } });

  assert.equal(res.status, 400);
  assert.equal(res.body.code, "user/resetPassword/invalidResetLink");
  assert.equal(audit.recordList.length, 0);
});

test("odmítnutá změna hesla se jako změna nezapíše", async () => {
  const res = await auth.call("/user/setPassword", {
    headers: { "X-User-Id": USER_ID },
    body: { currentPassword: "spatne-heslo", newPassword: NEW_PASSWORD },
  });
  assert.equal(res.status, 400);
  assert.equal(audit.recordList.length, 0);
});

test("výpadek auditu přihlášení nezastaví", async () => {
  audit.state.failure = true;
  const failing = await auth.call("/user/signIn", { body: { email: EMAIL, password: PASSWORD } });
  assert.equal(failing.status, 200);

  process.env.AUDIT_URL = "http://127.0.0.1:1";
  const unreachable = await auth.call("/user/signIn", { body: { email: EMAIL, password: PASSWORD } });
  process.env.AUDIT_URL = audit.url;
  assert.equal(unreachable.status, 200);
});
