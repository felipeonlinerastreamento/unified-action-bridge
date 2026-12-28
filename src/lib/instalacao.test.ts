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

import { buscarComSugestoes, casaExato, termosBusca } from "./instalacao";

describe("Instalação — busca com sugestões", () => {
  const itens = [
    { id: "a", marca: "Caterpillar", modelo: "313" },
    { id: "b", marca: "Caterpillar", modelo: "200" },
    { id: "c", marca: "Caterpillar", modelo: "330D" },
    { id: "d", marca: "Volvo", modelo: "EC220" },
    { id: "e", marca: "Komatsu", modelo: "PC200" },
  ];
  const campos = (i: (typeof itens)[number]) => ({ marca: i.marca, modelo: i.modelo });

  test("acha o exato sem diferenciar maiúscula, acento ou espaço", () => {
    assert.equal(casaExato({ marca: "Caterpillar", modelo: "330D" }, "caterpillar 330d"), true);
    assert.equal(casaExato({ marca: null, modelo: "J-R12", outros: ["Instalação"] }, "jr12"), true);
    assert.deepEqual(buscarComSugestoes(itens, "Caterpillar 313", campos).exatos.map((i) => i.id), ["a"]);
  });
  test("Caterpillar 320 sem catálogo: sugere Caterpillar, do número mais perto ao mais longe", () => {
    const r = buscarComSugestoes(itens, "Caterpillar 320", campos);
    assert.equal(r.exatos.length, 0);
    assert.deepEqual(r.sugestoes.map((s) => s.item.id).slice(0, 3), ["a", "c", "b"]);
    assert.equal(r.sugestoes[0].motivo, "Mesma marca, modelo próximo");
  });
  test("marca escrita curta ou com erro pequeno ainda acha a marca", () => {
    const r = buscarComSugestoes(itens, "Caterpilar 320", campos);
    assert.equal(r.sugestoes[0].item.id, "a");
  });
  test("só o número: sugere modelos de número próximo de qualquer marca", () => {
    const r = buscarComSugestoes(itens, "215", campos);
    assert.equal(r.exatos.length, 0);
    assert.equal(r.sugestoes[0].item.id, "d"); // EC220 é o número mais perto de 215
    assert.ok(r.sugestoes.every((s) => s.motivo === "Modelo com número próximo"));
  });
  test("busca vazia mostra tudo; nada parecido não sugere", () => {
    assert.equal(buscarComSugestoes(itens, "  ", campos).exatos.length, 5);
    assert.equal(buscarComSugestoes(itens, "Scania", campos).sugestoes.length, 0);
  });
  test("termos da busca", () => {
    assert.deepEqual(termosBusca("Caterpillar 320-D"), ["caterpillar", "320", "d"]);
  });
});

import { caminhoFotoCatalogo, erroFotoCatalogo } from "./instalacao";

describe("Instalação — foto do catálogo", () => {
  test("aceita imagem e recusa outro tipo ou foto grande demais", () => {
    assert.equal(erroFotoCatalogo({ type: "image/jpeg", size: 2_000_000, name: "ponto.jpg" }), null);
    assert.equal(erroFotoCatalogo({ type: "", size: 1000, name: "IMG_0001.HEIC" }), null);
    assert.equal(erroFotoCatalogo({ type: "application/pdf", size: 1000, name: "manual.pdf" }), "Escolha uma imagem (JPG, PNG ou WEBP).");
    assert.equal(erroFotoCatalogo({ type: "image/png", size: 16 * 1024 * 1024, name: "a.png" }), "A foto passa de 15 MB.");
  });
  test("a foto fica na pasta do catálogo", () => {
    assert.equal(caminhoFotoCatalogo("abc", "Ponto CAN.jpg", 5), "catalogos/abc/5-foto-Ponto_CAN.jpg");
  });
});
