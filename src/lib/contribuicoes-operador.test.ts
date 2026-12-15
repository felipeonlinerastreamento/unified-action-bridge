import { test } from "node:test";
import assert from "node:assert/strict";
import { contarContribuicoes, sugestoesContribuicoes } from "./contribuicoes-operador.ts";

test("conta contribuições por tipo dentro do período", () => {
  const c = contarContribuicoes([
    { tipo: "robo", dia: "2026-12-09" }, { tipo: "robo", dia: "2026-12-10" },
    { tipo: "cadastro_cliente", dia: "2026-12-01" }, { tipo: "assistente_ia", dia: "2026-12-10" },
  ], "2026-12-09", "2026-12-10");
  assert.deepEqual(c, { robo: 2, cadastro_cliente: 0, assistente_ia: 1 });
});

test("sugestões: caiu = foco, zero = atenção, subiu = manter", () => {
  const s = sugestoesContribuicoes({ robo: 1, cadastro_cliente: 0, assistente_ia: 3 }, { robo: 4, cadastro_cliente: 0, assistente_ia: 1 });
  const porId = Object.fromEntries(s.map((x) => [x.id, x.tipo]));
  assert.deepEqual(porId, { robo: "foco", cadastro_cliente: "atencao", assistente_ia: "manter" });
  assert.equal(sugestoesContribuicoes({ robo: 2, cadastro_cliente: 1, assistente_ia: 1 }, null).length, 0);
});
