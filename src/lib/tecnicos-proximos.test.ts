import { test } from "node:test";
import assert from "node:assert/strict";
import linhas from "./municipios-br.json";
import {
  criarIndiceMunicipios,
  distanciaEdicao,
  mesmoMunicipio,
  municipioDoCadastro,
  resolverCidade,
  separarCidadeUf,
  tecnicosMaisProximos,
  type LinhaMunicipio,
} from "./tecnicos-proximos.ts";

const indice = criarIndiceMunicipios(linhas as LinhaMunicipio[]);

test("a tabela tem todos os municípios do IBGE", () => {
  assert.ok((linhas as unknown[]).length >= 5570);
});

test("separa cidade e UF nos formatos do cadastro", () => {
  assert.deepEqual(separarCidadeUf("Belo Horizonte - MG"), { nome: "belo horizonte", uf: "MG" });
  assert.deepEqual(separarCidadeUf("Itauna -MG"), { nome: "itauna", uf: "MG" });
  assert.deepEqual(separarCidadeUf("Campo Grande/MS"), { nome: "campo grande", uf: "MS" });
  assert.deepEqual(separarCidadeUf("Crixas Go"), { nome: "crixas", uf: "GO" });
  assert.deepEqual(separarCidadeUf("Guarapuava"), { nome: "guarapuava", uf: null });
});

test("reconhece cidades sem acento e com pequenos erros", () => {
  assert.equal(municipioDoCadastro("Araxa MG", indice)?.nome, "Araxá");
  assert.equal(municipioDoCadastro("Paraupebas PA", indice)?.nome, "Parauapebas");
  assert.equal(municipioDoCadastro("São Joao Del Rey MG", indice)?.nome, "São João del Rei");
  assert.equal(municipioDoCadastro("Mogi Guaçu SP", indice)?.nome, "Mogi Guaçu");
  assert.equal(municipioDoCadastro("Guarapuava", indice)?.uf, "PR");
  assert.equal(municipioDoCadastro("São PAulo", indice)?.uf, "SP");
  assert.equal(municipioDoCadastro("", indice), null);
});

test("nome repetido em vários estados só vale com a UF", () => {
  assert.ok(resolverCidade("Campo Grande", indice).length > 1);
  assert.equal(municipioDoCadastro("Campo Grande", indice), null);
  assert.equal(municipioDoCadastro("Campo Grande/MS", indice)?.uf, "MS");
});

test("texto curto ou que não é cidade não resolve", () => {
  assert.deepEqual(resolverCidade("jo", indice), []);
  assert.deepEqual(resolverCidade("xyzwqk", indice), []);
});

test("distância de edição com corte", () => {
  assert.equal(distanciaEdicao("itauna", "itauna", 1), 0);
  assert.equal(distanciaEdicao("paraupebas", "parauapebas", 2), 1);
  assert.equal(distanciaEdicao("abc", "xyzabc", 1), 2);
});

test("ordena os técnicos mais próximos com km em linha reta", () => {
  const origem = municipioDoCadastro("Contagem MG", indice)!;
  const tecs = ["Belo Horizonte MG", "Juiz de Fora MG", "Santos SP", "Itauna MG", null].map((c, i) => ({
    tecnico: { id: i, cidade: c },
    municipio: municipioDoCadastro(c, indice),
  }));
  const r = tecnicosMaisProximos(origem, tecs, 3);
  assert.deepEqual(
    r.map((x) => x.municipio.nome),
    ["Belo Horizonte", "Itaúna", "Juiz de Fora"],
  );
  assert.ok(r[0].km > 5 && r[0].km < 30);
  assert.ok(r[2].km > 180 && r[2].km < 260);
  assert.ok(mesmoMunicipio(r[0].municipio, municipioDoCadastro("Belo Horizonte - MG", indice)));
});
