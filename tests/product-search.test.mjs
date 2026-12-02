import assert from "node:assert/strict";
import { test } from "node:test";
import { searchScore } from "../src/lib/product-search.ts";

test("variaciones tecnológicas y prioridad exacta", () => {
  for (const [query, product] of [
    ["celualr", "Celulares"], ["laptos", "Laptop"], ["notebook", "Laptops"],
    ["tablet", "Tablets"], ["audifono", "Audífonos"], ["periferico", "Periféricos"],
    ["smartfone", "Smartphones"], ["lap", "Laptop"],
  ]) assert.ok(searchScore(query, [product]), query);
  assert.ok(searchScore("laptop", ["Laptop"]) > searchScore("laptop", ["Laptops"]));
  assert.ok(searchScore("laptop", ["Laptops"]) > searchScore("laptop", ["Notebook"]));
  assert.equal(searchScore("laptop", ["Audífonos"]), null);
  assert.equal(searchScore("Galaxy S24", ["Galaxy S25"]), null);
});
