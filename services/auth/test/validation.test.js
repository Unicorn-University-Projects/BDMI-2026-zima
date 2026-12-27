// Validace vstupů auth služby. Všechny tyto chyby vznikají dřív, než se služba
// zeptá databáze, takže testy nepotřebují MySQL.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { startAuth, USER_ID } from "./helpers.js";

const auth = await startAuth();
after(() => auth.close());

const userHeader = { "X-User-Id": USER_ID };

function assertInvalidDtoIn(res, command) {
  assert.equal(res.status, 400);
  assert.equal(res.body.code, `user/${command}/invalidDtoIn`);
  assert.ok(Array.isArray(res.body.params.validationErrors) && res.body.params.validationErrors.length > 0);
}

function assertUnauthenticated(res) {
  assert.equal(res.status, 401);
  assert.equal(res.body.code, "user/unauthenticated");
}

describe("POST /user/register", () => {
  const validDtoIn = {
    firstName: "Petra",
    surName: "Dvořáková",
    email: "petra@test.cz",
    password: "Heslo123!",
    role: "athlete",
    termsAccepted: true,
  };

  const invalidCases = [
    ["prázdné tělo", {}],
    ["chybí jméno", { ...validDtoIn, firstName: undefined }],
    ["prázdné jméno", { ...validDtoIn, firstName: "" }],
    ["chybí příjmení", { ...validDtoIn, surName: undefined }],
    ["neplatný e-mail", { ...validDtoIn, email: "neni-email" }],
    ["heslo kratší než 8 znaků", { ...validDtoIn, password: "Kratke1" }],
    ["heslo delší než 72 znaků", { ...validDtoIn, password: "a".repeat(73) }],
    ["neznámá role", { ...validDtoIn, role: "admin" }],
    ["nesouhlas s podmínkami", { ...validDtoIn, termsAccepted: false }],
    ["chybí souhlas s podmínkami", { ...validDtoIn, termsAccepted: undefined }],
    ["jméno není text", { ...validDtoIn, firstName: 123 }],
  ];

  for (const [name, body] of invalidCases) {
    test(`${name} → 400`, async () => {
      assertInvalidDtoIn(await auth.call("/user/register", { body }), "register");
    });
  }

  test("platná data projdou validací (bez databáze pak skončí 500, ne 400)", async () => {
    const res = await auth.call("/user/register", { body: validDtoIn });
    assert.equal(res.status, 500);
    assert.equal(res.body.code, "user/register/failed");
  });

  test("jméno nebo příjmení jen z mezer → 400 s názvem pole", async () => {
    for (const [body, invalidFields] of [
      [{ ...validDtoIn, firstName: "   " }, ["firstName"]],
      [{ ...validDtoIn, surName: "\t \n" }, ["surName"]],
      [{ ...validDtoIn, firstName: " ", surName: "  " }, ["firstName", "surName"]],
    ]) {
      const res = await auth.call("/user/register", { body });
      assertInvalidDtoIn(res, "register");
      assert.deepEqual(res.body.params.invalidFields, invalidFields);
    }
  });

  test("jméno a příjmení se uloží bez mezer na okrajích", async (t) => {
    const { default: userDao } = await import("../src/dao/user-dao.js");
    t.mock.method(userDao, "getByEmail", async () => null);
    const create = t.mock.method(userDao, "create", async (user) => user);

    const res = await auth.call("/user/register", {
      body: { ...validDtoIn, firstName: "  Petra ", surName: " Dvořáková  " },
    });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(create.mock.calls[0].arguments[0].firstName, "Petra");
    assert.equal(create.mock.calls[0].arguments[0].surName, "Dvořáková");
    assert.equal(res.body.user.firstName, "Petra");
    assert.equal(res.body.user.surName, "Dvořáková");
  });
});

describe("POST /user/signIn", () => {
  test("chybí heslo → 400", async () => {
    assertInvalidDtoIn(await auth.call("/user/signIn", { body: { email: "petra@test.cz" } }), "signIn");
  });

  test("neplatný e-mail → 400", async () => {
    assertInvalidDtoIn(
      await auth.call("/user/signIn", { body: { email: "neni-email", password: "Heslo123!" } }),
      "signIn",
    );
  });

  test("po 5 neúspěšných pokusech pro stejný e-mail → 429", async () => {
    const body = { email: "limit@test.cz" };
    for (let attempt = 1; attempt <= 5; attempt++) {
      assert.equal((await auth.call("/user/signIn", { body })).status, 400, `pokus ${attempt}`);
    }

    const res = await auth.call("/user/signIn", { body });
    assert.equal(res.status, 429);
    assert.equal(res.body.code, "user/signIn/tooManyAttempts");
  });

  test("limit pro jeden e-mail neblokuje jiný e-mail", async () => {
    const res = await auth.call("/user/signIn", { body: { email: "jiny@test.cz" } });
    assert.equal(res.status, 400);
  });
});

describe("Příkazy přihlášeného uživatele bez X-User-Id → 401", () => {
  for (const [method, path] of [
    ["GET", "/user/getMe"],
    ["POST", "/user/setRole"],
    ["POST", "/user/setPassword"],
  ]) {
    test(`${method} ${path}`, async () => {
      assertUnauthenticated(await auth.call(path, { method, body: method === "POST" ? {} : undefined }));
    });
  }
});

describe("POST /user/setRole", () => {
  test("neznámá role → 400", async () => {
    const res = await auth.call("/user/setRole", { headers: userHeader, body: { role: "admin", termsAccepted: true } });
    assertInvalidDtoIn(res, "setRole");
  });

  test("bez souhlasu s podmínkami → 400", async () => {
    const res = await auth.call("/user/setRole", { headers: userHeader, body: { role: "athlete" } });
    assertInvalidDtoIn(res, "setRole");
  });
});

describe("POST /user/setPassword", () => {
  test("chybí nové heslo → 400", async () => {
    assertInvalidDtoIn(await auth.call("/user/setPassword", { headers: userHeader, body: {} }), "setPassword");
  });

  test("nové heslo kratší než 8 znaků → 400", async () => {
    const res = await auth.call("/user/setPassword", { headers: userHeader, body: { newPassword: "Kratke1" } });
    assertInvalidDtoIn(res, "setPassword");
  });

  test("po změně hesla vrátí nový token vydaný až po změně", async (t) => {
    const { default: jwt } = await import("jsonwebtoken");
    const { default: bcrypt } = await import("bcryptjs");
    const { default: userDao } = await import("../src/dao/user-dao.js");
    const passwordHash = await bcrypt.hash("StareHeslo1", 4);
    const changedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
    t.mock.method(userDao, "get", async () => ({ id: USER_ID, role: "athlete", passwordHash }));
    t.mock.method(userDao, "updatePassword", async () => ({ id: USER_ID, role: "athlete", passwordChangedAt: changedAt }));

    const res = await auth.call("/user/setPassword", {
      headers: userHeader,
      body: { currentPassword: "StareHeslo1", newPassword: "NoveHeslo1" },
    });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.hasPassword, true);
    const payload = jwt.verify(res.body.token, auth.keys.publicKey, { algorithms: ["RS256"] });
    assert.equal(payload.sub, USER_ID);
    assert.equal(payload.role, "athlete");
    assert.ok(payload.iat * 1000 >= changedAt.getTime());
  });
});

describe("Obnova hesla", () => {
  test("requestPasswordReset s neplatným e-mailem → 400", async () => {
    const res = await auth.call("/user/requestPasswordReset", { body: { email: "neni-email" } });
    assertInvalidDtoIn(res, "requestPasswordReset");
  });

  test("requestPasswordReset uloží jen hash odkazu a neodhalí, zda účet existuje", async (t) => {
    const { default: userDao } = await import("../src/dao/user-dao.js");
    const email = "reset@test.cz";
    const user = { id: USER_ID, email };
    const findUser = t.mock.method(userDao, "getByEmail", async (value) => (value === email ? user : null));
    const saveReset = t.mock.method(userDao, "updatePasswordReset", async () => {});
    const log = t.mock.method(console, "log", () => {});

    const existing = await auth.call("/user/requestPasswordReset", { body: { email } });
    const missing = await auth.call("/user/requestPasswordReset", { body: { email: "missing@test.cz" } });

    assert.equal(existing.status, 200);
    assert.equal(missing.status, 200);
    assert.equal(existing.body.message, missing.body.message);
    assert.equal(findUser.mock.calls.length, 2);
    assert.equal(saveReset.mock.calls.length, 1);
    assert.equal(saveReset.mock.calls[0].arguments[0], USER_ID);

    const [savedUserId, reset] = saveReset.mock.calls[0].arguments;
    assert.equal(savedUserId, USER_ID);
    assert.match(reset.tokenHash, /^[0-9a-f]{64}$/);
    assert.ok(reset.expiresAt.getTime() > Date.now());
    assert.ok(reset.expiresAt.getTime() <= Date.now() + 60 * 60 * 1000);

    const resetToken = /\/obnova-hesla\/([0-9a-f]{64})$/.exec(log.mock.calls[0].arguments[0])?.[1];
    assert.ok(resetToken);
    assert.notEqual(reset.tokenHash, resetToken);
  });

  test("resetPassword s tokenem v chybném formátu → 400", async () => {
    const res = await auth.call("/user/resetPassword", { body: { token: "abc", newPassword: "Heslo123!" } });
    assertInvalidDtoIn(res, "resetPassword");
  });

  test("resetPassword s krátkým heslem → 400", async () => {
    const res = await auth.call("/user/resetPassword", { body: { token: "a".repeat(64), newPassword: "Kratke1" } });
    assertInvalidDtoIn(res, "resetPassword");
  });
});

describe("PUT /user/update", () => {
  const validDtoIn = { firstName: "Petra", surName: "Dvořáková", phoneNumber: "+420 777 123 456" };
  const update = (body, headers = userHeader) => auth.call("/user/update", { method: "PUT", headers, body });

  test("bez přihlášení → 401", async () => {
    assertUnauthenticated(await update(validDtoIn, {}));
  });

  for (const [name, change, field] of [
    ["chybí jméno", { firstName: undefined }, "firstName"],
    ["jméno jen z mezer", { firstName: "   " }, "firstName"],
    ["příjmení delší než 100 znaků", { surName: "a".repeat(101) }, "surName"],
    ["telefon s písmeny", { phoneNumber: "zavolejte mi" }, "phoneNumber"],
    ["telefon s méně než 9 číslicemi", { phoneNumber: "777 123 45" }, "phoneNumber"],
    ["telefon delší než 21 znaků", { phoneNumber: "+420 777 123 456 789 000" }, "phoneNumber"],
    ["telefon jako číslo", { phoneNumber: 777123456 }, "phoneNumber"],
  ]) {
    test(`${name} → 400 s názvem pole`, async () => {
      const res = await update({ ...validDtoIn, ...change });
      assertInvalidDtoIn(res, "update");
      assert.deepEqual(res.body.params.invalidFields, [field]);
    });
  }
});

describe("POST /user/signInWithProvider", () => {
  const validDtoIn = {
    provider: "google",
    code: "autorizacni-kod",
    codeVerifier: "v".repeat(43),
    nonce: "nahodny-nonce",
  };

  test("chybí povinné údaje → 400", async () => {
    assertInvalidDtoIn(await auth.call("/user/signInWithProvider", { body: {} }), "signInWithProvider");
  });

  test("nepodporovaný poskytovatel → 400", async () => {
    const res = await auth.call("/user/signInWithProvider", { body: { ...validDtoIn, provider: "facebook" } });
    assertInvalidDtoIn(res, "signInWithProvider");
  });

  test("příliš krátký codeVerifier (PKCE) → 400", async () => {
    const res = await auth.call("/user/signInWithProvider", { body: { ...validDtoIn, codeVerifier: "kratky" } });
    assertInvalidDtoIn(res, "signInWithProvider");
  });

  test("nenakonfigurovaný poskytovatel → 400 providerNotSupported (bez volání Googlu)", async () => {
    const res = await auth.call("/user/signInWithProvider", { body: validDtoIn });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, "user/signInWithProvider/providerNotSupported");
  });
});
