import { describe, expect, test } from "bun:test";
import {
  assuntoClaro,
  BOLETO_CLIENTE_CADASTRADO,
  BOLETO_SEM_CADASTRO,
  ehAssuntoBoleto,
  respostaBoleto,
  unificarBoleto,
} from "./robo-assunto";

// Automações como estão cadastradas hoje (só os campos que importam aqui).
const instalacao = { id: "inst", name: "Instalação / agendamento", keywords: ["instalação", "agendar"], target_sector: "Atendimento" };
const horarioTecnico = { id: "hora", name: "Horário de atendimento do técnico", keywords: ["manutenção", "quando vem"], target_sector: "Agendamento" };
const nfBoleto = { id: "nf", name: "Envio de nota fiscal do boleto", keywords: ["nf", "boleto"], target_sector: "Financeiro" };
const financeiro = { id: "fin", name: "Financeiro / 2ª via de boleto", keywords: ["boleto", "fatura"], target_sector: "Financeiro" };
const segundaVia = { id: "2via", name: "Envio de 2ª via do boleto", keywords: ["boleto", "segunda via"], target_sector: "Financeiro" };

describe("assunto pela frase, não pela palavra solta", () => {
  test("pedido para o técnico não atrasar não vira agendamento de instalação", () => {
    expect(assuntoClaro("Pode pedir para eles não atrasarem, que tenho outro serviço na sequência da instalação", [instalacao])).toBe(false);
  });

  test("falar de manutenção numa frase longa não responde o horário do técnico", () => {
    expect(assuntoClaro("O caminhão voltou da manutenção ontem e o rastreador parou de mostrar a posição", [horarioTecnico])).toBe(false);
  });

  test("pedido curto e de um só assunto segue direto, sem gastar IA", () => {
    expect(assuntoClaro("quando vem o técnico?", [horarioTecnico])).toBe(true);
    expect(assuntoClaro("segunda via do boleto", [segundaVia])).toBe(true);
  });

  test("dois assuntos na mesma mensagem não respondem direto", () => {
    expect(assuntoClaro("agendar manutenção", [instalacao, horarioTecnico])).toBe(false);
  });
});

describe("boleto: um assunto só e sem pedir o que o cadastro já tem", () => {
  test("as três automações de boleto viram uma", () => {
    expect([nfBoleto, financeiro, segundaVia].every(ehAssuntoBoleto)).toBe(true);
    expect(unificarBoleto([nfBoleto, financeiro, segundaVia, instalacao]).map((r) => r.id)).toEqual(["nf", "inst"]);
    expect(assuntoClaro("me manda o boleto", unificarBoleto([nfBoleto, financeiro, segundaVia]))).toBe(true);
  });

  test("outros assuntos não contam como boleto", () => {
    expect(ehAssuntoBoleto(instalacao)).toBe(false);
    expect(ehAssuntoBoleto(horarioTecnico)).toBe(false);
  });

  test("cliente cadastrado não recebe pedido de CNPJ, CPF nem placa", () => {
    const r = respostaBoleto(true, false);
    expect(r).toBe(BOLETO_CLIENTE_CADASTRADO);
    expect(r.toLowerCase()).not.toMatch(/cnpj|cpf|placa/);
  });

  test("sem cadastro pede só CNPJ ou CPF, nunca a placa", () => {
    const r = respostaBoleto(false, false);
    expect(r).toBe(BOLETO_SEM_CADASTRO);
    expect(r).toContain("CNPJ ou CPF");
    expect(r.toLowerCase()).not.toContain("placa");
  });

  test("documento já veio na mensagem: não pede de novo", () => {
    expect(respostaBoleto(false, true)).toBe(BOLETO_CLIENTE_CADASTRADO);
  });
});
