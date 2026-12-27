import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, beforeEach, test } from "node:test";
import jwt from "jsonwebtoken";
import { startAuth, USER_ID } from "./helpers.js";

const CLIENT_ID = "google-client-test";
const MICROSOFT_CLIENT_ID = "microsoft-client-test";
const NONCE = "test-nonce";
const TEST_ISSUER = "https://accounts.google.com";
const MICROSOFT_ISSUER = "https://login.microsoftonline.com/common/v2.0";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const MICROSOFT_TOKEN_ENDPOINT = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const GOOGLE_CLAIMS = {
  sub: "google-user-123",
  email: "Petra@Test.cz",
  email_verified: true,
  given_name: "Petra",
  family_name: "Nováková",
};
const tokenState = {
  claims: { ...GOOGLE_CLAIMS },
  nonce: NONCE,
  issuer: TEST_ISSUER,
  audience: CLIENT_ID,
  signingKey: null,
};
const signingKeys = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const publicJwk = crypto.createPublicKey(signingKeys.publicKey).export({ format: "jwk" });
const originalFetch = globalThis.fetch;
const auditRecords = [];
const SYSTEM_KEY = "provider-login-test-key";
const auditServer = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  auditRecords.push({
    path: req.url,
    systemKey: req.headers["x-system-key"],
    body: JSON.parse(body),
  });
  res.writeHead(201, { "Content-Type": "application/json" });
  res.end("{}");
});
await new Promise((resolve) => auditServer.listen(0, "127.0.0.1", resolve));
const auditUrl = `http://127.0.0.1:${auditServer.address().port}`;
process.env.AUDIT_URL = auditUrl;
process.env.SYSTEM_KEY = SYSTEM_KEY;

const auth = await startAuth({
  providerConfig: {
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: "google-secret-test",
    GOOGLE_REDIRECT_URI: "https://app.example.test/auth/google/callback",
    MICROSOFT_CLIENT_ID,
    MICROSOFT_CLIENT_SECRET: "microsoft-secret-test",
    MICROSOFT_REDIRECT_URI: "https://app.example.test/auth/microsoft/callback",
  },
});
const { default: userDao } = await import("../src/dao/user-dao.js");
tokenState.signingKey = signingKeys.privateKey;

async function fakeFetch(input, init = {}) {
  const url = new URL(input);
  if (url.origin === auditUrl && url.pathname === "/audit/create") {
    return originalFetch(input, init);
  }

  if (url.href === `${TEST_ISSUER}/.well-known/openid-configuration`) {
    return Response.json({
      issuer: TEST_ISSUER,
      authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      token_endpoint: GOOGLE_TOKEN_ENDPOINT,
      jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: ["RS256"],
      token_endpoint_auth_methods_supported: ["client_secret_basic"],
      grant_types_supported: ["authorization_code"],
    });
  }

  if (url.href === `${MICROSOFT_ISSUER}/.well-known/openid-configuration`) {
    return Response.json({
      issuer: MICROSOFT_ISSUER,
      authorization_endpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
      token_endpoint: MICROSOFT_TOKEN_ENDPOINT,
      jwks_uri: "https://login.microsoftonline.com/common/discovery/v2.0/keys",
      response_types_supported: ["code"],
      subject_types_supported: ["public"],
      id_token_signing_alg_values_supported: ["RS256"],
      token_endpoint_auth_methods_supported: ["client_secret_basic"],
      grant_types_supported: ["authorization_code"],
    });
  }

  if (
    url.href === "https://www.googleapis.com/oauth2/v3/certs" ||
    url.href === "https://login.microsoftonline.com/common/discovery/v2.0/keys"
  ) {
    return Response.json({
      keys: [{ ...publicJwk, kid: "test-signing-key", use: "sig", alg: "RS256" }],
    });
  }

  if (url.href === GOOGLE_TOKEN_ENDPOINT || url.href === MICROSOFT_TOKEN_ENDPOINT) {
    const now = Math.floor(Date.now() / 1000);
    const idToken = jwt.sign(
      {
        iss: tokenState.issuer,
        sub: tokenState.claims.sub,
        aud: tokenState.audience,
        iat: now,
        exp: now + 3600,
        nonce: tokenState.nonce,
        ...tokenState.claims,
      },
      tokenState.signingKey,
      { algorithm: "RS256", keyid: "test-signing-key" },
    );
    return Response.json({
      access_token: "test-access-token",
      token_type: "Bearer",
      expires_in: 3600,
      id_token: idToken,
    });
  }

  throw new Error(`Unexpected OIDC request: ${init.method ?? "GET"} ${url.href}`);
}

globalThis.fetch = fakeFetch;

after(async () => {
  globalThis.fetch = originalFetch;
  await auth.close();
  auditServer.closeAllConnections();
  await new Promise((resolve) => auditServer.close(resolve));
});

beforeEach(() => {
  auditRecords.length = 0;
  tokenState.claims = { ...GOOGLE_CLAIMS };
  tokenState.nonce = NONCE;
  tokenState.issuer = TEST_ISSUER;
  tokenState.audience = CLIENT_ID;
  tokenState.signingKey = signingKeys.privateKey;
});

function dtoIn(extra = {}) {
  return {
    provider: "google",
    code: "authorization-code",
    codeVerifier: "v".repeat(43),
    nonce: NONCE,
    ...extra,
  };
}

function assertAuditRecord({ action, entityId = null, userId = null, provider = "google" }) {
  assert.equal(auditRecords.length, 1);
  const [record] = auditRecords;
  assert.equal(record.path, "/audit/create");
  assert.equal(record.systemKey, SYSTEM_KEY);
  assert.deepEqual(record.body, {
    entityType: "user",
    entityId,
    action,
    userId,
    changes: { method: provider },
  });
}

test("successful Google login creates an account and returns a verifiable JWT", async (t) => {
  let createdUser;
  const linkProvider = t.mock.method(userDao, "getByAuthProvider", async () => null);
  const findEmail = t.mock.method(userDao, "getByEmail", async () => null);
  const createAccount = t.mock.method(userDao, "createWithAuthProvider", async (user, provider) => {
    createdUser = {
      ...user,
      phoneNumber: null,
      role: null,
      termsAcceptedAt: null,
    };
    return createdUser;
  });

  const res = await auth.call("/user/signInWithProvider", { body: dtoIn({ unsupported: true }) });

  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(linkProvider.mock.calls.length, 1);
  assert.deepEqual(linkProvider.mock.calls[0].arguments, ["google", "google-user-123"]);
  assert.equal(findEmail.mock.calls[0].arguments[0], "petra@test.cz");
  assert.equal(createAccount.mock.calls.length, 1);
  assert.deepEqual(createAccount.mock.calls[0].arguments[1], {
    provider: "google",
    providerUserId: "google-user-123",
    email: "petra@test.cz",
  });
  assert.equal(createdUser.firstName, "Petra");
  assert.equal(createdUser.surName, "Nováková");
  assert.equal(res.body.user.id, createdUser.id);
  assert.deepEqual(res.body.warnings[0].params.unsupportedKeyList, ["unsupported"]);

  const payload = jwt.verify(res.body.token, auth.keys.publicKey, { algorithms: ["RS256"] });
  assert.equal(payload.sub, createdUser.id);
  assert.equal(payload.role, null);
  assertAuditRecord({ action: "create", entityId: createdUser.id, userId: createdUser.id });
});

test("successful Google login reuses the account linked to the provider identity", async (t) => {
  const existingUser = {
    id: USER_ID,
    email: "petra@test.cz",
    firstName: "Petra",
    surName: "Nováková",
    phoneNumber: null,
    role: "athlete",
    termsAcceptedAt: new Date("2026-01-01T00:00:00Z"),
  };
  tokenState.claims = { ...tokenState.claims, sub: "google-user-existing" };
  const findLinkedUser = t.mock.method(userDao, "getByAuthProvider", async () => existingUser);
  const findEmail = t.mock.method(userDao, "getByEmail", async () => {
    assert.fail("An already-linked identity must not trigger email account lookup");
  });
  const createAccount = t.mock.method(userDao, "createWithAuthProvider", async () => {
    assert.fail("An already-linked identity must not create another account");
  });

  const res = await auth.call("/user/signInWithProvider", { body: dtoIn() });

  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(findLinkedUser.mock.calls.length, 1);
  assert.equal(findLinkedUser.mock.calls[0].arguments[1], "google-user-existing");
  assert.equal(findEmail.mock.calls.length, 0);
  assert.equal(createAccount.mock.calls.length, 0);
  assert.equal(res.body.user.id, USER_ID);
  const payload = jwt.verify(res.body.token, auth.keys.publicKey, { algorithms: ["RS256"] });
  assert.equal(payload.sub, USER_ID);
  assert.equal(payload.role, "athlete");
  assertAuditRecord({ action: "sign_in", entityId: USER_ID, userId: USER_ID });
});

test("Google login rejects an ID token with a mismatched nonce and audits the failure", async (t) => {
  tokenState.nonce = "different-nonce";
  t.mock.method(console, "error", () => {});
  const findLinkedUser = t.mock.method(userDao, "getByAuthProvider", async () => null);

  const res = await auth.call("/user/signInWithProvider", { body: dtoIn() });

  assert.equal(res.status, 401, JSON.stringify(res.body));
  assert.equal(res.body.code, "user/signInWithProvider/providerAuthFailed");
  assert.equal(findLinkedUser.mock.calls.length, 0);
  assertAuditRecord({ action: "sign_in_failed" });
});

test("Google login rejects an ID token with an unexpected audience", async (t) => {
  tokenState.audience = "different-client-id";
  t.mock.method(console, "error", () => {});

  const res = await auth.call("/user/signInWithProvider", { body: dtoIn() });

  assert.equal(res.status, 401, JSON.stringify(res.body));
  assert.equal(res.body.code, "user/signInWithProvider/providerAuthFailed");
  assertAuditRecord({ action: "sign_in_failed" });
});

test("Google login without a verified e-mail does not create an account", async (t) => {
  tokenState.claims = { ...GOOGLE_CLAIMS, sub: "google-unverified", email_verified: false };
  const findLinkedUser = t.mock.method(userDao, "getByAuthProvider", async () => null);
  const findEmail = t.mock.method(userDao, "getByEmail", async () => {
    assert.fail("An unverified email must not be used to find or link an account");
  });
  const createAccount = t.mock.method(userDao, "createWithAuthProvider", async () => {
    assert.fail("An account must not be created without a verified email");
  });

  const res = await auth.call("/user/signInWithProvider", { body: dtoIn() });

  assert.equal(res.status, 400);
  assert.equal(res.body.code, "user/signInWithProvider/emailNotAvailable");
  assert.equal(findLinkedUser.mock.calls.length, 1);
  assert.equal(findEmail.mock.calls.length, 0);
  assert.equal(createAccount.mock.calls.length, 0);
  assertAuditRecord({ action: "sign_in_failed" });
});

test("Google login refuses to link an identity to an already-registered email", async (t) => {
  const emailOwner = { id: USER_ID };
  t.mock.method(userDao, "getByAuthProvider", async () => null);
  const findEmail = t.mock.method(userDao, "getByEmail", async () => emailOwner);
  const createAccount = t.mock.method(userDao, "createWithAuthProvider", async () => {
    assert.fail("A provider identity must not create a duplicate email account");
  });

  const res = await auth.call("/user/signInWithProvider", { body: dtoIn() });

  assert.equal(res.status, 409);
  assert.equal(res.body.code, "user/signInWithProvider/emailAlreadyRegistered");
  assert.equal(findEmail.mock.calls[0].arguments[0], "petra@test.cz");
  assert.equal(createAccount.mock.calls.length, 0);
  assertAuditRecord({ action: "sign_in_failed", entityId: USER_ID });
});

test("Microsoft login uses tenant and object IDs as the provider identity", async (t) => {
  tokenState.claims = {
    sub: "microsoft-subject-123",
    tid: "tenant-456",
    oid: "object-789",
    preferred_username: "Marek@Example.test",
    name: "Marek Svoboda",
  };
  tokenState.issuer = MICROSOFT_ISSUER;
  tokenState.audience = MICROSOFT_CLIENT_ID;
  const findLinkedUser = t.mock.method(userDao, "getByAuthProvider", async () => null);
  t.mock.method(userDao, "getByEmail", async () => null);
  const createAccount = t.mock.method(userDao, "createWithAuthProvider", async (user, provider) => ({
    ...user,
    phoneNumber: null,
    role: null,
    termsAcceptedAt: null,
  }));

  const res = await auth.call("/user/signInWithProvider", { body: dtoIn({ provider: "microsoft" }) });

  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(findLinkedUser.mock.calls[0].arguments, ["microsoft", "tenant-456:object-789"]);
  assert.deepEqual(createAccount.mock.calls[0].arguments[1], {
    provider: "microsoft",
    providerUserId: "tenant-456:object-789",
    email: "marek@example.test",
  });
  assert.equal(res.body.user.firstName, "Marek");
  assert.equal(res.body.user.surName, "Svoboda");
  assertAuditRecord({
    action: "create",
    entityId: res.body.user.id,
    userId: res.body.user.id,
    provider: "microsoft",
  });
});
