import { test } from "node:test";
import assert from "node:assert/strict";
import { ehAssuntoComercial, lerValor, validarOportunidade, tituloOportunidade, notasOportunidadeFinalizacao, FORM_OPORTUNIDADE_VAZIO } from "./oportunidade-finalizacao";

test("reconhece a categoria Assuntos comerciais em qualquer grafia", () => {
  assert.equal(ehAssuntoComercial("Assuntos Comerciais"), true);
  assert.equal(ehAssuntoComercial("ASSUNTOS COMERCIAIS"), true);
  assert.equal(ehAssuntoComercial("Assunto comercial"), true);
  assert.equal(ehAssuntoComercial("08 - Assuntos comerciais"), true);
  assert.equal(ehAssuntoComercial("Suporte técnico"), false);
  assert.equal(ehAssuntoComercial("Despesas comerciais"), false);
  assert.equal(ehAssuntoComercial(null), false);
});

test("lê valores em reais", () => {
  assert.equal(lerValor("R$ 1.250,50"), 1250.5);
  assert.equal(lerValor("450"), 450);
  assert.equal(lerValor("89,9"), 89.9);
  assert.equal(lerValor("1.500"), 1500);
  assert.equal(lerValor(""), null);
  assert.equal(lerValor("0"), null);
});

test("valida o formulário", () => {
  assert.match(validarOportunidade(FORM_OPORTUNIDADE_VAZIO)!, /título/);
  assert.equal(validarOportunidade({ ...FORM_OPORTUNIDADE_VAZIO, titulo: "Mais 3 veículos" }), null);
  assert.match(validarOportunidade({ ...FORM_OPORTUNIDADE_VAZIO, titulo: "x", valorMensal: "abc" })!, /inválido/);
});

test("monta título e observações", () => {
  assert.equal(tituloOportunidade("Mais 3 veículos", "Transportes ABC"), "Mais 3 veículos — Transportes ABC");
  assert.equal(tituloOportunidade("Câmera para Transportes ABC", "Transportes ABC"), "Câmera para Transportes ABC");
  const n = notasOportunidadeFinalizacao({ observacao: "Ligar sexta", protocolo: "#01234", atendente: "Ana" });
  assert.match(n, /protocolo #01234\) por Ana/);
  assert.match(n, /Ligar sexta$/);
});
