import assert from "node:assert/strict";
import { test } from "node:test";
import { accountFieldErrors } from "../src/utils/account.js";

test("chybná pole dostanou vlastní hlášku v pořadí formuláře", () => {
  const errors = accountFieldErrors(["email", "firstName"]);
  assert.deepEqual(Object.keys(errors), ["firstName", "email"]);
  assert.match(errors.email, /petra@email\.cz/);
});

test("neznámé nebo chybějící pole nevytvoří žádnou hlášku", () => {
  assert.deepEqual(accountFieldErrors(["role"]), {});
  assert.deepEqual(accountFieldErrors(), {});
});
