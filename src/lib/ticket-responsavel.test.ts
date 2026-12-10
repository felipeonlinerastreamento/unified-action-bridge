import { test } from "node:test";
import assert from "node:assert/strict";
import { chamadoDoOperador, responsavelDoChamado } from "./ticket-responsavel.ts";

test("responsável: atribuído, senão quem abriu, senão agente", () => {
  assert.equal(responsavelDoChamado({ assigned_to: "a", opened_by: "b" }), "a");
  assert.equal(responsavelDoChamado({ assigned_to: null, opened_by: "b" }), "b");
  assert.equal(responsavelDoChamado({ agent_user_ids: ["c"] }), "c");
  assert.equal(responsavelDoChamado({}), null);
});

test("filtro do operador inclui chamado sem atribuição aberto por ele (ex.: #12108)", () => {
  assert.ok(chamadoDoOperador({ assigned_to: null, opened_by: "luiz", closed_by: "outro" }, "luiz"));
  assert.ok(chamadoDoOperador({ assigned_to: "x", closed_by: "luiz" }, "luiz"));
  assert.ok(chamadoDoOperador({ assigned_to: "x", agent_user_ids: ["luiz"] }, "luiz"));
  assert.ok(!chamadoDoOperador({ assigned_to: "x", opened_by: "luiz" }, "luiz"));
});
