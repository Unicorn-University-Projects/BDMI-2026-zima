import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidPrice } from "../src/utils/price.js";

test("cena v povoleném rozsahu projde", () => {
  for (const price of ["1", "280", "350.5", "19.99", "1.15", "99999"]) {
    assert.equal(isValidPrice(price), true, price);
  }
});

test("prázdná, příliš nízká, vysoká nebo příliš přesná cena neprojde", () => {
  for (const price of ["", " ", "0", "-5", "0.001", "0.99", "10.555", "99999.01", "10000000", "abc"]) {
    assert.equal(isValidPrice(price), false, price);
  }
});
