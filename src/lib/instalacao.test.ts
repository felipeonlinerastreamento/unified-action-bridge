import { describe, it as test } from "node:test";
import { strict as assert } from "node:assert";
import {
  alternarInformacao, caminhoAnexo, catalogosDoEquipamento, descricaoMaquina, hojeSaoPaulo, informacoesTexto,
  limparTextos, resumoCan, rotuloTipo, tamanhoTexto, validarCatalogo, validarRegistro, type RegistroInstalacao,
} from "./instalacao";

const base: RegistroInstalacao = {
  data_instalacao: "2026-12-19",
  maquina_marca: "Caterpillar",
  equipamento: "J-R12",
  can_informacoes: [],
};

describe("Instalação — validação", () => {
  test("instalação mínima (data, marca e equipamento) pode salvar", () => {
    assert.deepEqual(validarRegistro(base), []);
  });
  test("sem marca nem equipamento não salva", () => {
    const erros = validarRegistro({ ...base, maquina_marca: " ", equipamento: "" });
    assert.equal(erros.length, 2);
  });
  test("data fora do formato não salva", () => {
    assert.equal(validarRegistro({ ...base, data_instalacao: "19/12/2026" }).length, 1);
  });
  test("marcou o que o CAN trouxe mas não disse onde é o ponto: pede o ponto", () => {
    const erros = validarRegistro({ ...base, can_informacoes: ["horimetro"] });
    assert.deepEqual(erros, ["Diga onde foi feito o ponto CAN."]);
    assert.deepEqual(validarRegistro({ ...base, can_informacoes: ["horimetro"], can_ponto: "Conector de diagnóstico 9 pinos" }), []);
  });
  test("catálogo precisa de modelo e título; link só http(s)", () => {
    assert.equal(validarCatalogo({ tipo: "rastreador", modelo: "", titulo: "", ativo: true }).length, 2);
    assert.equal(validarCatalogo({ tipo: "camera", modelo: "DSM", titulo: "Câmera", link: "www.x.com", ativo: true }).length, 1);
    assert.deepEqual(validarCatalogo({ tipo: "camera", modelo: "DSM", titulo: "Câmera", link: "https://youtu.be/x", ativo: true }), []);
  });
});

describe("Instalação — textos", () => {
  test("informações do CAN em ordem do catálogo, sem repetir, com valores livres no fim", () => {
    assert.equal(informacoesTexto(["rpm", "horimetro", "rpm", "pressao_turbo"]), "Horímetro, RPM, pressao_turbo");
    assert.equal(informacoesTexto(null), "");
  });
  test("resumo do ponto CAN", () => {
    assert.equal(
      resumoCan({ can_ponto: "Conector atrás da cabine", can_protocolo: "J1939", can_informacoes: ["horimetro", "combustivel_nivel"] }),
      "Conector atrás da cabine · J1939 · trouxe: Horímetro, Nível de combustível",
    );
    assert.equal(resumoCan({ can_ponto: null, can_protocolo: "", can_informacoes: [] }), "");
  });
  test("descrição da máquina", () => {
    assert.equal(descricaoMaquina({ maquina_marca: "Caterpillar", maquina_modelo: "320", maquina_ano: "2019" }), "Caterpillar 320 (2019)");
    assert.equal(descricaoMaquina({ maquina_marca: "Caterpillar", maquina_modelo: null, maquina_ano: null }), "Caterpillar");
  });
  test("alternar informação marca e desmarca", () => {
    assert.deepEqual(alternarInformacao(["rpm"], "horimetro"), ["rpm", "horimetro"]);
    assert.deepEqual(alternarInformacao(["rpm", "horimetro"], "rpm"), ["horimetro"]);
  });
  test("limpar textos: tira espaços e vazio vira null, sem mexer em listas", () => {
    assert.deepEqual(limparTextos({ a: "  x ", b: "   ", c: ["rpm"], d: true }), { a: "x", b: null, c: ["rpm"], d: true });
  });
  test("rótulo do tipo", () => {
    assert.equal(rotuloTipo("camera"), "Câmera");
    assert.equal(rotuloTipo(null), "—");
  });
  test("tamanho do arquivo", () => {
    assert.equal(tamanhoTexto(0), "");
    assert.equal(tamanhoTexto(2048), "2 KB");
    assert.equal(tamanhoTexto(3 * 1024 * 1024 + 300000), "3,3 MB");
  });
  test("hoje em Brasília vira o dia certo perto da meia-noite UTC", () => {
    assert.equal(hojeSaoPaulo(new Date("2026-12-20T01:30:00Z")), "2026-12-19");
  });
});

describe("Instalação — catálogo do equipamento e arquivos", () => {
  const catalogos = [
    { id: "1", modelo: "J-R12", ativo: true },
    { id: "2", modelo: "JR 12", ativo: false },
    { id: "3", modelo: "J-R11", ativo: true },
  ];
  test("acha o catálogo ativo do mesmo modelo, sem diferenciar hífen ou espaço", () => {
    assert.deepEqual(catalogosDoEquipamento(catalogos, "jr12").map((c) => c.id), ["1"]);
    assert.deepEqual(catalogosDoEquipamento(catalogos, ""), []);
  });
  test("caminho do arquivo fica na pasta do dono e com nome seguro", () => {
    assert.equal(caminhoAnexo("registros", "abc", "Foto ponto CAN ção.jpg", 123), "registros/abc/123-Foto_ponto_CAN_cao.jpg");
    assert.equal(caminhoAnexo("catalogos", "x", "../../a.pdf", 1), "catalogos/x/1-a.pdf");
  });
});
