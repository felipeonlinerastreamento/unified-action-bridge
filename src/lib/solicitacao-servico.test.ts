import { describe, expect, test } from "bun:test";
import { procedimentosIniciais, textoChecklist, validarSolicitacao, type DadosSolicitacao } from "./solicitacao-servico";

const base: DadosSolicitacao = {
  endereco: "Rua das Flores, 100 - Centro, Belo Horizonte",
  contatoNome: "Carlos",
  contatoTelefone: "(31) 99999-0000",
  placa: "abc-1d23",
};

describe("validarSolicitacao", () => {
  test("instalação completa passa", () => expect(validarSolicitacao("instalacao", base)).toEqual([]));
  test("instalação sem dados lista o que falta", () => {
    const f = validarSolicitacao("instalacao", { endereco: "", contatoNome: "", contatoTelefone: "31", placa: "X" });
    expect(f).toEqual(["endereço completo", "nome do contato responsável", "telefone do contato responsável com DDD", "placa válida"]);
  });
  test("retirada exige equipamento e local de ocultação", () => {
    expect(validarSolicitacao("retirada", base)).toEqual(["ID do equipamento", "local de ocultação"]);
    expect(validarSolicitacao("retirada", { ...base, equipamentoId: "202604-0001", localOcultacao: "atrás do painel", retornoPrevisto: "2026-12-15" })).toEqual([]);
  });
  test("itens do laboratório e retorno entram no checklist", () => {
    const t = textoChecklist("retirada", { ...base, equipamentoId: "1", localOcultacao: "painel", retornoPrevisto: "2026-12-15",
      itensLaboratorio: [{ itemId: null, itemName: "J16 4G", quantity: 2 }] });
    expect(t).toContain("• Itens para o Laboratório: 2x J16 4G");
    expect(t).toContain("• Retorno previsto ao Laboratório: 15/12/2026");
  });
  test("manutenção exige os procedimentos e motivo quando não foi possível", () => {
    const d = { ...base, equipamentoId: "1", localOcultacao: "painel", procedimentos: procedimentosIniciais() };
    expect(validarSolicitacao("manutencao", d)).toHaveLength(3);
    const procs = d.procedimentos.map((p, i) => ({ ...p, situacao: (i === 1 ? "nao_foi_possivel" : "feito") as any }));
    expect(validarSolicitacao("manutencao", { ...d, procedimentos: procs })).toEqual(['motivo de "Reset do chip"']);
    procs[1].motivo = "chip sem sinal";
    expect(validarSolicitacao("manutencao", { ...d, procedimentos: procs })).toEqual([]);
  });
});

test("textoChecklist da manutenção traz procedimentos e dados", () => {
  const procs = procedimentosIniciais().map((p, i) => ({ ...p, situacao: (i === 0 ? "nao_foi_possivel" : "feito") as any, motivo: i === 0 ? "operadora fora" : "" }));
  const t = textoChecklist("manutencao", { ...base, equipamentoId: "202604-0001", localOcultacao: "painel", procedimentos: procs });
  expect(t).toContain("Checklist de Manutenção");
  expect(t).toContain("• Conferir consumo do chip: não foi possível — operadora fora");
  expect(t).toContain("• Reset do chip: feito");
  expect(t).toContain("• Placa: ABC1D23");
  expect(t).toContain("• ID do equipamento: 202604-0001");
});

test("textoChecklist com dois equipamentos", () => {
  const t = textoChecklist("retirada", { ...base, equipamentoId: "120023, 124720", localOcultacao: "painel" });
  expect(t).toContain("• IDs dos equipamentos: 120023, 124720");
});

import { tipoDoTermo } from "./solicitacao-servico";
test("tipoDoTermo: padrão do termo ou pelo nome", () => {
  expect(tipoDoTermo({ key: "retirada", default_service_type: "retirada" })).toBe("retirada");
  expect(tipoDoTermo({ key: "instalacao_externas", label: "Instalação Externas" })).toBe("instalacao");
  expect(tipoDoTermo({ key: "manutencao_externa", label: "Manutenção Externa" })).toBe("manutencao");
  expect(tipoDoTermo({ key: "termo_teste", label: "Termo teste" })).toBeNull();
});

import { coordenadasDoTexto, linkDeMapa } from "./solicitacao-servico";
test("coordenadasDoTexto lê links de mapa e coordenadas soltas", () => {
  expect(coordenadasDoTexto("https://www.google.com/maps/place/X/@-19.9191,-43.9386,17z")).toEqual({ lat: -19.9191, lng: -43.9386 });
  expect(coordenadasDoTexto("https://maps.google.com/?q=-19.9191,-43.9386")).toEqual({ lat: -19.9191, lng: -43.9386 });
  expect(coordenadasDoTexto("https://www.google.com/maps/place/X/data=!3d-19.92!4d-43.94")).toEqual({ lat: -19.92, lng: -43.94 });
  expect(coordenadasDoTexto("-19.919100, -43.938600")).toEqual({ lat: -19.9191, lng: -43.9386 });
  expect(coordenadasDoTexto("Rua das Flores, 100")).toBeNull();
  expect(linkDeMapa("veja https://maps.app.goo.gl/abc123")).toBe("https://maps.app.goo.gl/abc123");
  expect(linkDeMapa("https://exemplo.com/x")).toBeNull();
});

import { textoChecklist as txtChk, validarSolicitacao as validar, todasPlacas } from "./solicitacao-servico";
test("várias placas no agendamento", () => {
  const d = { endereco: "Rua A, 100, Centro, BH", contatoNome: "João", contatoTelefone: "31999998888", placa: "abc-1d23", placasExtras: ["DEF4G56", "ABC1D23", "xx1"] };
  expect(todasPlacas(d)).toEqual(["ABC1D23", "DEF4G56", "XX1"]);
  expect(validar("instalacao", d)).toEqual(["placa válida (XX1)"]);
  const ok = { ...d, placasExtras: ["DEF4G56"] };
  expect(validar("instalacao", ok)).toEqual([]);
  expect(txtChk("instalacao", ok)).toContain("• Placas (2): ABC1D23, DEF4G56");
});

test("checklist com tipo do Seu Instalador e padrão do cliente", () => {
  const d = { endereco: "Rua A, 100, Centro, BH", contatoNome: "João", contatoTelefone: "31999998888", placa: "ABC1D23", servicoSiNome: "Instalação câmera", equipamentosPadrao: ["JC450 — gravar 1 h", "Simples"] };
  const t = txtChk("instalacao", d);
  expect(t).toContain("• Tipo de serviço (Seu Instalador): Instalação câmera");
  expect(t).toContain("   - JC450 — gravar 1 h\n   - Simples");
});

import { normalizarPlacas, separarPlacas, temItensLaboratorio } from "./solicitacao-servico";

describe("várias placas e data de liberação", () => {
  test("separa placas por ; , ou quebra de linha, sem repetir", () => {
    expect(separarPlacas("abc-1d23; DEF4G56 ;ghi7j89, abc1d23\nJKL1234")).toEqual(["ABC1D23", "DEF4G56", "GHI7J89", "JKL1234"]);
    expect(separarPlacas("")).toEqual([]);
  });
  test("a primeira vira a principal e o resto vai para as extras", () => {
    const n = normalizarPlacas({ ...base, placa: "ABC1D23; DEF4G56", placasExtras: ["GHI7J89; DEF4G56"] });
    expect(n.placa).toBe("ABC1D23");
    expect(n.placasExtras).toEqual(["DEF4G56", "GHI7J89"]);
    expect(todasPlacas({ placa: "ABC1D23;DEF4G56" })).toEqual(["ABC1D23", "DEF4G56"]);
  });
  test("placas separadas por ; passam na validação e uma inválida aparece", () => {
    expect(validarSolicitacao("instalacao", { ...base, placa: "ABC1D23; DEF4G56" })).toEqual([]);
    expect(validarSolicitacao("instalacao", { ...base, placa: "ABC1D23; XX12" })).toEqual(["placa válida (XX12)"]);
  });
  test("com itens para o Laboratório a data de liberação é obrigatória e vai no checklist", () => {
    const itens = [{ itemId: null, itemName: "J16 4G", quantity: 1 }];
    expect(temItensLaboratorio("instalacao", { itensLaboratorio: itens })).toBe(true);
    expect(temItensLaboratorio("retirada", { itensLaboratorio: itens })).toBe(false);
    expect(validarSolicitacao("instalacao", { ...base, itensLaboratorio: itens })).toEqual(["data de liberação do Laboratório"]);
    const d = { ...base, itensLaboratorio: itens, dataLiberacao: "2026-12-30" };
    expect(validarSolicitacao("instalacao", d)).toEqual([]);
    expect(textoChecklist("instalacao", d)).toContain("• Data de liberação no Laboratório: 30/12/2026");
  });
});
