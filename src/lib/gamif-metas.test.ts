import { test } from "node:test";
import assert from "node:assert/strict";
import { percentualMeta, resultadoMeta, textoRegrasMeta, validarOpcaoMeta, type RegraMeta } from "./gamif-metas.ts";

const base: RegraMeta = { indicador: "resolvidos", alvo: 100, recompensa_moedas: 50, recompensa_xp: 20, parcial_minimo_pct: 80, penalidade_moedas: 10, penalidade_abaixo_pct: 50 };

test("percentual: maior é melhor e menor é melhor", () => {
  assert.equal(percentualMeta(base, 90), 90);
  assert.equal(percentualMeta(base, 150), 100);
  assert.equal(percentualMeta({ indicador: "tmpr", alvo: 5 }, 10), 50);
  assert.equal(percentualMeta({ indicador: "tmpr", alvo: 5 }, 4), 100);
  assert.equal(percentualMeta(base, null), 0);
});

test("resultado: cheia, parcial, nada e desconto", () => {
  assert.deepEqual(resultadoMeta(base, 100), { percentual: 100, situacao: "atingida", moedas: 50, xp: 20 });
  assert.deepEqual(resultadoMeta(base, 90), { percentual: 90, situacao: "parcial", moedas: 45, xp: 18 });
  assert.deepEqual(resultadoMeta(base, 60), { percentual: 60, situacao: "nao_atingida", moedas: 0, xp: 0 });
  assert.deepEqual(resultadoMeta(base, 30), { percentual: 30, situacao: "nao_atingida", moedas: -10, xp: 0 });
  assert.equal(resultadoMeta(base, 30, 4).moedas, -4);   // saldo não fica negativo
  assert.equal(resultadoMeta({ ...base, parcial_minimo_pct: null }, 90).moedas, 0);
});

test("regras em texto e validação", () => {
  assert.ok(textoRegrasMeta({ ...base, prazo_dias: 7 }).some((l) => l.includes("perde 10 moedas")));
  assert.equal(validarOpcaoMeta({ titulo: "Meta", indicador: "resolvidos", alvo: 10, prazo_dias: 7, recompensa_moedas: 10, penalidade_moedas: 20, penalidade_abaixo_pct: 50 }), "A penalidade não pode ser maior que a recompensa em moedas.");
  assert.equal(validarOpcaoMeta({ titulo: "Meta", indicador: "resolvidos", alvo: 10, prazo_dias: 7, recompensa_moedas: 10 }), null);
});
