import assert from "node:assert/strict";
import { test } from "node:test";
import { validateProfile } from "../src/utils/profile.js";

const valid = { firstName: "Petra", surName: "Dvořáková", phoneNumber: "" };

test("profil bez telefonu i s telefonem je v pořádku", () => {
  for (const phoneNumber of ["", "  ", "777123456", "+420 777 123 456", "(02) 2210-0001"]) {
    assert.deepEqual(validateProfile({ ...valid, phoneNumber }), {}, phoneNumber);
  }
});

test("profil bez jména nebo příjmení neprojde", () => {
  assert.deepEqual(Object.keys(validateProfile({ ...valid, firstName: "  ", surName: "" })), ["firstName", "surName"]);
});

test("neplatný telefon neprojde", () => {
  for (const phoneNumber of ["zavolejte mi", "12345678", "+420 777 123 456 789 000", "777-123-45x"]) {
    assert.deepEqual(Object.keys(validateProfile({ ...valid, phoneNumber })), ["phoneNumber"], phoneNumber);
  }
});
