import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adicionarPlacas,
  normalizarPlaca,
  notasComPlacas,
  placaValida,
  protocolosTexto,
  removerPlaca,
  separarPlacas,
} from "./placas-chamado.ts";

test("normaliza e valida placa antiga e Mercosul", () => {
  assert.equal(normalizarPlaca(" abc-1234 "), "ABC1234");
  assert.equal(placaValida("ABC-1234"), true);
  assert.equal(placaValida("abc1d23"), true);
  assert.equal(placaValida("AB1234"), false);
  assert.equal(placaValida("ABCD123"), false);
});

test("separa placas coladas com vírgula, ponto e vírgula, quebra de linha e espaço no meio", () => {
  assert.deepEqual(separarPlacas("ABC1234, def-5678; ghi1j23\nABC1234"), ["ABC1234", "DEF5678", "GHI1J23"]);
  assert.deepEqual(separarPlacas("ABC 1234 DEF 5G78"), ["ABC1234", "DEF5G78"]);
  assert.deepEqual(separarPlacas(""), []);
});

test("acrescenta sem repetir e remove", () => {
  const l = adicionarPlacas(["ABC1234"], "abc-1234, DEF5678");
  assert.deepEqual(l, ["ABC1234", "DEF5678"]);
  assert.deepEqual(removerPlaca(l, "abc-1234"), ["DEF5678"]);
});

test("um chamado só: lista das placas na observação", () => {
  assert.equal(notasComPlacas("Troca de chip", ["ABC1234"]), "Troca de chip");
  assert.equal(notasComPlacas("Troca de chip", ["ABC1234", "DEF5678"]), "Troca de chip\n\nPlacas: ABC1234, DEF5678");
  assert.equal(notasComPlacas("", ["ABC1234", "DEF5678"]), "Placas: ABC1234, DEF5678");
  assert.equal(notasComPlacas("x\n\nPlacas: ABC1234, DEF5678", ["ABC1234", "DEF5678"]), "x\n\nPlacas: ABC1234, DEF5678");
});

test("protocolos na mensagem de encerramento", () => {
  assert.equal(protocolosTexto(["01234"]), "01234");
  assert.equal(protocolosTexto(["01234", "01235"]), "01234 e 01235");
  assert.equal(protocolosTexto(["1", "2", "3"]), "1, 2 e 3");
  assert.equal(protocolosTexto([]), "");
});
