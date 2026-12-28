import { describe, it as test } from "node:test";
import { strict as assert } from "node:assert";
import {
  alternarInformacao, caminhoAnexo, catalogoDoApp, catalogoExistente, catalogosDoEquipamento, erroArquivoApp, descricaoMaquina, hojeSaoPaulo, informacoesTexto,
  limparTextos, resumoCan, rotuloTipo, tamanhoTexto, textoObservacao, validarCatalogo, validarRegistro, type RegistroInstalacao,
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
  test("Corolla 2020 sem catálogo: Corolla de outro ano primeiro, depois outros Toyota; nada de outra marca", () => {
    const carros = [
      { id: "c19", marca: "Toyota", modelo: "Corolla 2019" }, { id: "c", marca: "Toyota", modelo: "Corolla" },
      { id: "y", marca: "Toyota", modelo: "Yaris" }, { id: "h", marca: "Toyota", modelo: "Hilux" },
      { id: "t", marca: "VW", modelo: "Tector 24.420 2014" }, { id: "f", marca: "Fiat", modelo: "Strada" },
    ];
    const r = buscarComSugestoes(carros, "corolla 2020", campos);
    assert.equal(r.exatos.length, 0);
    assert.deepEqual(r.sugestoes.map((s) => s.item.id), ["c19", "c", "y", "h"]);
    assert.equal(r.sugestoes[0].motivo, "Mesmo modelo, ano 2019");
    assert.equal(r.sugestoes[1].motivo, "Mesmo modelo (sem ano no catálogo)");
    assert.equal(r.sugestoes[2].motivo, "Outro modelo da Toyota");
    const r2 = buscarComSugestoes(carros, "Corolla", campos);
    assert.deepEqual(r2.exatos.map((i) => i.id), ["c19", "c"]);
    assert.deepEqual(r2.relacionados.map((s) => s.item.id), ["y", "h"]);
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

import { arvorePastas, catalogoDaPastaDrive, linkPastaDrive } from "./instalacao";

describe("Instalação — catálogos do Google Drive", () => {
  test("pasta de modelo vira catálogo da máquina, tirando a marca repetida do nome", () => {
    const c = catalogoDaPastaDrive(["Maquina", "CAT", "Cat 320"], false)!;
    assert.equal(c.tipo, "veiculo");
    assert.equal(c.maquina_tipo, "Máquina pesada");
    assert.equal(c.maquina_marca, "CAT");
    assert.equal(c.maquina_modelo, "320");
    assert.equal(c.titulo, "CAT 320");
    assert.equal(catalogoDaPastaDrive(["Caminhão", "Volvo", "FH460"], false)!.maquina_tipo, "Caminhão");
  });
  test("marca sem modelos vira catálogo; marca com modelos não; subpasta do modelo não", () => {
    assert.equal(catalogoDaPastaDrive(["Caminhão", "Foton"], false)!.titulo, "Foton");
    assert.equal(catalogoDaPastaDrive(["Caminhão", "Volvo"], true), null);
    assert.equal(catalogoDaPastaDrive(["Caminhão", "Volvo", "FH460", "2020"], false), null);
    assert.equal(catalogoDaPastaDrive(["Caminhão"], true), null);
  });
  test("Nova pasta e Teste ficam de fora; Empresa e Dicas entram", () => {
    assert.equal(catalogoDaPastaDrive(["Carro", "Caoa", "Nova pasta"], false), null);
    assert.equal(catalogoDaPastaDrive(["Carro", "Teste"], false), null);
    assert.equal(catalogoDaPastaDrive(["Empresa", "Creare"], false)!.titulo, "Empresa Creare");
    assert.equal(catalogoDaPastaDrive(["Dicas"], false)!.titulo, "Dicas");
    assert.equal(catalogoDaPastaDrive(["Telemetria"], false)!.tipo, "telemetria");
  });
  test("árvore de pastas monta o caminho a partir da raiz", () => {
    const arv = arvorePastas([
      { id: "m", parentId: "R", nome: "Maquina" },
      { id: "cat", parentId: "m", nome: "CAT" },
      { id: "320", parentId: "cat", nome: "Cat 320" },
      { id: "solta", parentId: "X", nome: "Outra" },
    ], "R");
    const c320 = arv.find((a) => a.id === "320")!;
    assert.deepEqual(c320.partes, ["Maquina", "CAT", "Cat 320"]);
    assert.equal(c320.temSubpastas, false);
    assert.equal(arv.find((a) => a.id === "cat")!.temSubpastas, true);
    assert.equal(arv.some((a) => a.id === "solta"), false);
    assert.equal(linkPastaDrive("abc"), "https://drive.google.com/drive/folders/abc");
  });
  test("busca por Caterpillar 320 acha a pasta CAT / 320 (CAT = Caterpillar)", () => {
    const itens = [{ marca: "CAT", modelo: "320" }, { marca: "CAT", modelo: "313" }, { marca: "Volvo", modelo: "FH460" }];
    const r = buscarComSugestoes(itens, "Caterpillar 320", (i) => ({ marca: i.marca, modelo: i.modelo }));
    assert.deepEqual(r.exatos.map((i) => i.modelo), ["320"]);
    const r2 = buscarComSugestoes(itens, "Caterpillar 315", (i) => ({ marca: i.marca, modelo: i.modelo }));
    assert.equal(r2.sugestoes[0].item.modelo, "313");
    assert.equal(r2.sugestoes[0].item.marca, "CAT");
  });
});

describe("catálogo enviado pelo app do técnico", () => {
  test("aceita foto, vídeo e PDF de até 100 MB", () => {
    assert.equal(erroArquivoApp("image/jpeg", 1000), null);
    assert.equal(erroArquivoApp("video/mp4", 50 * 1024 * 1024), null);
    assert.equal(erroArquivoApp("application/pdf", 10), null);
    assert.match(erroArquivoApp("application/zip", 10) ?? "", /foto, vídeo ou PDF/);
    assert.match(erroArquivoApp("video/mp4", 101 * 1024 * 1024) ?? "", /100 MB/);
    assert.match(erroArquivoApp("image/png", 0) ?? "", /vazio/);
  });
  test("observação do arquivo: tira espaços, recusa vazia e longa demais", () => {
    assert.deepEqual(textoObservacao("  fio azul é CAN L  "), { erro: null, texto: "fio azul é CAN L" });
    assert.match(textoObservacao("   ").erro ?? "", /Escreva/);
    assert.match(textoObservacao(undefined).erro ?? "", /Escreva/);
    assert.equal(textoObservacao("a".repeat(2000)).erro, null);
    assert.match(textoObservacao("a".repeat(2001)).erro ?? "", /2000/);
  });
  test("envio do mesmo modelo entra no catálogo que já existe (CAT = Caterpillar, sem diferenciar espaço)", () => {
    const lista = [
      { id: "1", tipo: "veiculo" as const, maquina_marca: "CAT", maquina_modelo: "320 D", fabricante: null, modelo: null, ativo: true, padrao: false },
      { id: "2", tipo: "veiculo" as const, maquina_marca: "Caterpillar", maquina_modelo: "320D", fabricante: null, modelo: null, ativo: true, padrao: true },
      { id: "3", tipo: "veiculo" as const, maquina_marca: "Toyota", maquina_modelo: "Corolla 2019", fabricante: null, modelo: null, ativo: true },
    ];
    assert.equal(catalogoExistente(lista, { tipo: "veiculo", maquina_marca: "caterpillar", maquina_modelo: "320d", modelo: null })?.id, "2");
    assert.equal(catalogoExistente(lista, { tipo: "veiculo", maquina_marca: "Toyota", maquina_modelo: "Corolla 2020", modelo: null }), null);
    assert.equal(catalogoExistente(lista, { tipo: "camera", maquina_marca: "CAT", maquina_modelo: "320D", modelo: null }), null);
  });
  test("monta o título pela máquina e exige máquina ou equipamento", () => {
    const r = catalogoDoApp({ tipo: "veiculo", maquina_marca: " Caterpillar ", maquina_modelo: "320", descricao: "CAN atrás do painel" });
    assert.equal(r.erro, null);
    assert.equal(r.catalogo?.titulo, "Caterpillar 320");
    assert.equal(r.catalogo?.maquina_marca, "Caterpillar");
    assert.equal(r.catalogo?.ativo, true);
    const e = catalogoDoApp({ tipo: "xx", fabricante: "Jmak", modelo: "J-R12" });
    assert.equal(e.catalogo?.tipo, "veiculo");
    assert.equal(e.catalogo?.titulo, "Jmak J-R12");
    assert.match(catalogoDoApp({ tipo: "camera" }).erro ?? "", /Informe/);
  });
});

describe("foto do catálogo pelo Google Drive (0187)", () => {
  test("aceita só imagem como foto do Drive", async () => {
    const { ehImagemDrive } = await import("./instalacao");
    assert.equal(ehImagemDrive("image/jpeg"), true);
    assert.equal(ehImagemDrive("image/heic"), true);
    assert.equal(ehImagemDrive("application/pdf"), false);
    assert.equal(ehImagemDrive("application/vnd.google-apps.folder"), false);
    assert.equal(ehImagemDrive(null), false);
  });
  test("conta como foto a enviada ou a do Drive", async () => {
    const { temFotoCatalogo } = await import("./instalacao");
    assert.equal(temFotoCatalogo({ foto_path: "catalogos/x/1-foto.jpg" }), true);
    assert.equal(temFotoCatalogo({ foto_drive_id: "1AbCdEfGhIjK" }), true);
    assert.equal(temFotoCatalogo({ foto_path: null, foto_drive_id: null }), false);
  });
  test("grava uma foto só: a enviada tira a do Drive e vice-versa", async () => {
    const { camposFotoCatalogo } = await import("./instalacao");
    assert.deepEqual(camposFotoCatalogo({ path: "catalogos/x/1-foto.jpg" }), { foto_path: "catalogos/x/1-foto.jpg", foto_drive_id: null });
    assert.deepEqual(camposFotoCatalogo({ driveId: "1AbCdEfGhIjK" }), { foto_path: null, foto_drive_id: "1AbCdEfGhIjK" });
    assert.deepEqual(camposFotoCatalogo({}), { foto_path: null, foto_drive_id: null });
  });
});

describe("arquivo do Drive vinculado ao catálogo (0188)", () => {
  test("guarda um caminho próprio por catálogo e reconhece o vínculo", async () => {
    const { caminhoAnexoDrive, anexoDoDrive } = await import("./instalacao");
    assert.equal(caminhoAnexoDrive("cat-1", "1AbCdEfGhIjK"), "drive/cat-1/1AbCdEfGhIjK");
    assert.notEqual(caminhoAnexoDrive("cat-1", "1AbCdEfGhIjK"), caminhoAnexoDrive("cat-2", "1AbCdEfGhIjK"));
    assert.equal(anexoDoDrive({ drive_file_id: "1AbCdEfGhIjK", path: "drive/cat-1/1AbCdEfGhIjK" }), true);
    assert.equal(anexoDoDrive({ path: "drive/cat-1/1AbCdEfGhIjK" }), true);
    assert.equal(anexoDoDrive({ drive_file_id: null, path: "catalogos/cat-1/123-manual.pdf" }), false);
  });
});
