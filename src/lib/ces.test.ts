import { test } from "node:test";
import assert from "node:assert/strict";
import { lerNotaCes, resumoCes } from "./ces.ts";

test("lê a nota do CES de 1 a 7", () => {
  assert.equal(lerNotaCes("6"), 6);
  assert.equal(lerNotaCes(" 7 muito fácil"), 7);
  assert.equal(lerNotaCes("Nota 2"), 2);
  assert.equal(lerNotaCes("8"), null);
  assert.equal(lerNotaCes("10"), null);
  assert.equal(lerNotaCes("bom dia"), null);
});

test("resumo do CES", () => {
  const r = resumoCes([{ ces_score: 7 }, { ces_score: 6 }, { ces_score: 2 }, { ces_score: null }]);
  assert.equal(r.total, 3);
  assert.equal(r.media, 5);
  assert.ok(Math.abs((r.pctFacil ?? 0) - 2 / 3) < 1e-9);
  assert.ok(Math.abs((r.pctDificil ?? 0) - 1 / 3) < 1e-9);
  assert.equal(resumoCes([]).media, null);
});
