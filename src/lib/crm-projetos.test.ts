import { test } from "node:test";
import assert from "node:assert/strict";
import { diasNaEtapa, ehOnline360, foraDoPrazo } from "./crm-projetos.ts";

const agora = new Date("2026-12-01T12:00:00Z");
test("dias na etapa", () => {
  assert.equal(diasNaEtapa("2026-11-01T12:00:00Z", agora), 30);
  assert.equal(diasNaEtapa("2026-12-02T12:00:00Z", agora), 0);
  assert.equal(diasNaEtapa(null, agora), 0);
});
test("fora do prazo só com prazo definido", () => {
  assert.equal(foraDoPrazo("2026-10-30T12:00:00Z", 30, agora), true);
  assert.equal(foraDoPrazo("2026-11-01T12:00:00Z", 30, agora), false);
  assert.equal(foraDoPrazo("2026-01-01T12:00:00Z", 0, agora), false);
});
test("produto Online 360", () => {
  assert.equal(ehOnline360("Online 360"), true);
  assert.equal(ehOnline360(null, "Implantação ONLINE360 frota"), true);
  assert.equal(ehOnline360("Rastreamento"), false);
});
