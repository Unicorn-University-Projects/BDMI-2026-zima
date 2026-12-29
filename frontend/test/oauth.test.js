import assert from "node:assert/strict";
import { test } from "node:test";
import {
  codeChallenge,
  parseProviderCallback,
  prepareProviderSignIn,
  providerErrorMessage,
  randomString,
} from "../src/utils/oauth.js";

test("code_challenge odpovídá příkladu z RFC 7636", async () => {
  assert.equal(
    await codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("náhodný řetězec má délku povolenou backendem a je URL-safe", () => {
  const value = randomString();
  assert.equal(value.length, 43);
  assert.match(value, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(value, randomString());
});

test("adresa poskytovatele obsahuje PKCE, state, nonce a adresu pro návrat", async () => {
  const { url, pending } = await prepareProviderSignIn("google", "client-123", "http://localhost:5173");
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  const p = parsed.searchParams;
  assert.equal(p.get("client_id"), "client-123");
  assert.equal(p.get("redirect_uri"), "http://localhost:5173/prihlaseni/google");
  assert.equal(p.get("response_type"), "code");
  assert.equal(p.get("scope"), "openid email profile");
  assert.equal(p.get("code_challenge_method"), "S256");
  assert.equal(p.get("code_challenge"), await codeChallenge(pending.codeVerifier));
  assert.equal(p.get("state"), pending.state);
  assert.equal(p.get("nonce"), pending.nonce);
  assert.equal(pending.provider, "google");
});

test("Microsoft používá svůj autorizační endpoint", async () => {
  const { url } = await prepareProviderSignIn("microsoft", "ms-1", "http://localhost:5173");
  assert.ok(url.startsWith("https://login.microsoftonline.com/common/oauth2/v2.0/authorize?"));
  assert.equal(new URL(url).searchParams.get("redirect_uri"), "http://localhost:5173/prihlaseni/microsoft");
});

const pending = { provider: "google", state: "s1", nonce: "n1", codeVerifier: "v1" };

test("platný návrat vrátí kód s uloženým verifierem a nonce", () => {
  assert.deepEqual(parseProviderCallback("google", "?code=abc&state=s1", pending), {
    code: "abc",
    codeVerifier: "v1",
    nonce: "n1",
  });
});

test("nesouhlasný state, chybějící kód nebo uložená data návrat odmítnou", () => {
  assert.ok(parseProviderCallback("google", "?code=abc&state=jiny", pending).error);
  assert.ok(parseProviderCallback("google", "?state=s1", pending).error);
  assert.ok(parseProviderCallback("google", "?code=abc&state=s1", null).error);
  assert.ok(parseProviderCallback("microsoft", "?code=abc&state=s1", pending).error);
});

test("zrušené přihlášení u poskytovatele má vlastní hlášku", () => {
  assert.equal(
    parseProviderCallback("google", "?error=access_denied&state=s1", pending).error,
    "Přihlášení přes Google bylo zrušeno.",
  );
});

test("chyby z backendu se převedou na hlášku", () => {
  assert.match(
    providerErrorMessage({ status: 409, code: "user/signInWithProvider/emailAlreadyRegistered", message: "x" }),
    /e-mailem a heslem/,
  );
  assert.equal(providerErrorMessage({ status: 401, message: "Přihlášení se nezdařilo." }), "Přihlášení se nezdařilo.");
  assert.equal(providerErrorMessage(new TypeError("Failed to fetch")), "Nelze se spojit se serverem.");
});
