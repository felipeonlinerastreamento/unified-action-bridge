import { describe, expect, test } from "bun:test";
import {
  completarRetirada, dizQueNaoTemId, escolherProtocolo, faltaNaRetirada, itensRetirados, lerAvisoRetirada, notasDaRetirada, pendenciaDoTecnico, respondeOQueFalta,
} from "./retirada-robo";

// Formatos reais dos técnicos (nov-dez/2026), com placas e IDs trocados: o repositório é público.
describe("lerAvisoRetirada: formatos dos técnicos", () => {
  const casos: [string, string, string, string[]][] = [
    ["rotulado", "Retirada simples \nPlaca: ABC1D23\nID: 922000", "ABC1D23", ["922000"]],
    ["sem rótulo de placa", "Retirada Telemetria \nABC1D23\nID 115400", "ABC1D23", ["115400"]],
    ["telemetria e fadiga", "Retirada de telemetria e fadiga \nPlaca: ABC1D23\nID T: 121000\nID F: 143600", "ABC1D23", ["121000", "143600"]],
    ["F solto e comentário", "Retirada telemetria e fadiga \nABC1D23\nID 114800\nF 269100\nVeículo estava sem bateria mas o pessoal estava ciente", "ABC1D23", ["114800", "269100"]],
    ["serviço no meio", "ABC1D23 \n\nretirada de fadiga online \n\nId fadiga 577700", "ABC1D23", ["577700"]],
    ["dados antes", "ABC1D23\nIr 113000\n\nRetirada telemetria e tablet", "ABC1D23", ["113000"]],
    ["formulário", "PLACA: ABC1D23\nSERVIÇO: RETIRADA DE TELEMETRIA E CÂMERA \nID INSTALADO: \nID RETIRADA:003300/426500\nLOCAL: PAINEL \nKM:8\nOBS: \nTécnico: FULANO", "ABC1D23", ["003300", "426500"]],
    ["máquina sem placa", "Retirada de câmera \nPlaca: MQT 115\nId: 143100", "MQT115", ["143100"]],
    ["código com traço", "Retirada de telemetria e fadiga\nMQ-0043\n521400\n039900", "MQ0043", ["521400", "039900"]],
    ["número de série inteiro", "Retirada simples\nPlaca ABC-1234\nID 202604-00135-0039900", "ABC1234", ["202604-00135-0039900"]],
  ];
  for (const [nome, texto, placa, ids] of casos) {
    test(nome, () => {
      const r = lerAvisoRetirada(texto)!;
      expect(r.placas).toEqual([placa]);
      expect(r.itens.map((i) => i.id)).toEqual(ids);
      expect(r.misturado).toBe(false);
      expect(faltaNaRetirada(r)).toBeNull();
    });
  }
});

describe("lerAvisoRetirada: o que não é aviso de retirada", () => {
  const nao = [
    "Preciso agendar a retirada de telemetria de um carro",
    "Gostaria de agendar a retirada de uma Telemetria. Hilux placa ABC1D23",
    "Podemos reagendar a desinstalação da ABC1D23 de hoje para amanhã, por gentileza?",
    "Solicito por gentileza a realização do serviço abaixo\nPLACA :  ABC-1D23 ( Caminhão )  Desinstalação de telemetria\n*Localização* : Rua A 93",
    "Placa: ABC1D23\nServiço: retirada da fadiga e telemetria\nEndereço: Av. B, 273\nAgendado equipe JR 07/12 às 10hrs",
    "Foi feita a retirada?",
    "Não retirei nada não",
    // Troca e manutenção: continuam com o teste de instalação e a equipe.
    "Manutenção simples \nPlaca: ABC1D23\nID retirado: 003900\nID novo: 036800",
    "Manutenção telemetria \nABC1D23\nID 105700\nRetirada 106100\nOdômetro 11276",
    "MANUTENÇÃO TELEMETRIA\n\nPLACA ABC1D23\nID 034600\n\nServiço: retirada de leitora.",
    "PLACA: ABC1D23\nSERVIÇO: INSTALAÇÃO DE TELEMETRIA\nID INSTALADO: \nID RETIRADA:111200",
    "Retirada fadiga\nABC1D23\nID retirado 174600\nID novo 425700",
    // Soltos no meio de uma troca.
    "116000 retirada", "Telemetria retirada", "Equipamento retirado", "Retirada", "Retirada \nR80,00",
    "PLACA: ABC1D23\nSERVIÇO: IMPRODUTIVA \nID INSTALADO: \nID RETIRADA:",
  ];
  for (const t of nao) test(t.slice(0, 60).replace(/\n/g, " / "), () => expect(lerAvisoRetirada(t)).toBeNull());
});

describe("o que falta", () => {
  test("sem ID, sem placa e com um ID só para dois equipamentos", () => {
    expect(faltaNaRetirada(lerAvisoRetirada("Retirada simples\nPlaca ABC1D23")!)).toBe("id");
    expect(faltaNaRetirada(lerAvisoRetirada("Retirada simples\nID 922000")!)).toBe("placa");
    expect(faltaNaRetirada(lerAvisoRetirada("Retirada telemetria e fadiga \nPlaca: ABC1D23\nID: 121000")!)).toBe("segundo_id");
    expect(faltaNaRetirada(lerAvisoRetirada("Retirada telemetria e tablet \nPlaca: ABC1D23\nID: 121000")!)).toBeNull();
  });
  test("a resposta completa o aviso; outra placa ou outro serviço não", () => {
    const semId = lerAvisoRetirada("Retirada simples\nPlaca ABC1D23")!;
    expect(respondeOQueFalta(semId, "922000")).toBe(true);
    expect(completarRetirada(semId, "ID 922000").itens.map((i) => i.id)).toEqual(["922000"]);
    expect(respondeOQueFalta(semId, "Ok, um momento")).toBe(false);
    expect(respondeOQueFalta(semId, "Placa XYZ9A88\nID 922000")).toBe(false);
    expect(respondeOQueFalta(semId, "Instalação simples\nID 922000")).toBe(false);
    const semPlaca = lerAvisoRetirada("Retirada simples\nID 922000")!;
    expect(respondeOQueFalta(semPlaca, "ABC1D23")).toBe(true);
    expect(completarRetirada(semPlaca, "é a ABC 1D23").placas).toEqual(["ABC1D23"]);
  });
  test("equipamento sem ID", () => {
    for (const t of ["sem ID", "Sem o número", "não tem", "não tinha etiqueta"]) expect(dizQueNaoTemId(t)).toBe(true);
    for (const t of ["ID 922000", "ok", "sem problema"]) expect(dizQueNaoTemId(t)).toBe(false);
  });
  test("CPF, valor e odômetro não viram ID", () => {
    expect(itensRetirados("Retirada simples\nABC1D23\nID 767800\nCPF 01112064729\nTOTAL R$ 14000\nOdômetro 53552").map((i) => i.id)).toEqual(["767800"]);
  });
  test("dois serviços na mesma mensagem ficam com a equipe", () => {
    expect(lerAvisoRetirada("Retirada de telemetria\nMQ-0043\n521400\n\nManutenção telemetria\nMQ0074\n034400")!.misturado).toBe(true);
  });
});

describe("escolherProtocolo", () => {
  const p = (n: number, plate: string | null, servico: string | null, extra: object = {}) => ({ id: String(n), protocol_number: n, plate, servico, ...extra });
  test("retirada tem preferência; manutenção serve; instalação nunca", () => {
    expect(escolherProtocolo([p(1, "ABC1D23", "manutencao"), p(2, "ABC-1D23", "retirada")], "ABC1D23")).toMatchObject({ tipo: "usar", protocolo: { id: "2" }, resultado: "concluido" });
    expect(escolherProtocolo([p(1, "ABC1D23", "manutencao")], "ABC1D23")).toMatchObject({ tipo: "usar", protocolo: { id: "1" } });
    expect(escolherProtocolo([p(1, "ABC1D23", "instalacao")], "ABC1D23")).toMatchObject({ tipo: "abrir", mantidos: [{ id: "1" }] });
    expect(escolherProtocolo([p(1, "XYZ9A88", "retirada")], "ABC1D23")).toMatchObject({ tipo: "abrir" });
  });
  test("a placa do termo vale mais que a do chamado", () => {
    expect(escolherProtocolo([p(1, "XYZ9A88", "retirada", { placasTermo: "ABC1D23" })], "ABC1D23")).toMatchObject({ tipo: "usar", resultado: "concluido" });
  });
  test("várias placas: teste parcial; dois protocolos iguais: equipe", () => {
    const varias = p(1, "ABC1D23", null, { notes: "Aguardando\n\nPlacas (2): ABC1D23, XYZ9A88" });
    expect(escolherProtocolo([varias], "XYZ9A88")).toMatchObject({ tipo: "usar", resultado: "parcial", outrasPlacas: ["ABC1D23"] });
    expect(escolherProtocolo([varias, p(2, "ABC1D23", "manutencao")], "ABC1D23").tipo).toBe("equipe");
  });
});

test("pendência do técnico segura a conversa aberta", () => {
  expect(pendenciaDoTecnico(["Beleza", "Conseguem mudar essa OS, foi uma retirada"])).toContain("Conseguem");
  expect(pendenciaDoTecnico(["Iniciar teste"])).toBe("Iniciar teste");
  expect(pendenciaDoTecnico(["No local", "Beleza", "Brigadão"])).toBeNull();
});

test("a observação é lida pela tela como teste com subtipo Retirada", () => {
  const n = notasDaRetirada({ mensagens: ["Retirada simples\nPlaca ABC1D23\nID 922000"], tecnico: "Fulano / Seu Instalador", protocolo: 10, resultado: "concluido", protocoloNovo: false, outrasPlacas: [], semSegundoId: false });
  // Mesmo bloco de buildTesteEquipamentoNotes (a tela lê o subtipo daqui).
  expect(n.startsWith("[Teste de Equipamento]\nSubtipo: Retirada\n---\n")).toBe(true);
  expect(n).toContain("Protocolo de abertura: #10 (serviço concluído)");
  expect(n).not.toContain("pagamento");
});
