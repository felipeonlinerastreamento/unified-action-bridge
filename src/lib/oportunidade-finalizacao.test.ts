import { test } from "node:test";
import assert from "node:assert/strict";
import { ehAssuntoComercial, tituloOportunidade, notasOportunidadeFinalizacao } from "./oportunidade-finalizacao";

test("reconhece a categoria Assuntos comerciais em qualquer grafia", () => {
  assert.equal(ehAssuntoComercial("Assuntos Comerciais"), true);
  assert.equal(ehAssuntoComercial("ASSUNTOS COMERCIAIS"), true);
  assert.equal(ehAssuntoComercial("Assunto comercial"), true);
  assert.equal(ehAssuntoComercial("08 - Assuntos comerciais"), true);
  assert.equal(ehAssuntoComercial("Suporte técnico"), false);
  assert.equal(ehAssuntoComercial("Despesas comerciais"), false);
  assert.equal(ehAssuntoComercial(null), false);
});

test("monta título e observações", () => {
  assert.equal(tituloOportunidade("Transportes ABC"), "Assuntos comerciais — Transportes ABC");
  assert.equal(tituloOportunidade(null), "Assuntos comerciais");
  const n = notasOportunidadeFinalizacao({ observacao: "Quer mais 3 veículos", protocolo: "#01234", atendente: "Ana" });
  assert.match(n, /protocolo #01234\) por Ana/);
  assert.match(n, /Quer mais 3 veículos$/);
  assert.doesNotMatch(notasOportunidadeFinalizacao({}), /\n/);
});
