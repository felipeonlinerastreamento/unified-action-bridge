import { describe, expect, test } from "bun:test";
import {
  destinosSegundoAviso,
  equipeAcabouDeFalar,
  mensagensDoClienteDesde,
  minutosSegundoAviso,
  precisaSegundoAviso,
  simulacaoJaChamou,
  type EstadoAgente,
  type MensagemConversa,
} from "./robo-agente";

const m = (from_me: boolean, text: string, created_at: string, extra: Partial<MensagemConversa> = {}): MensagemConversa => ({
  from_me, text, created_at, ...extra,
});
const equipe = (text: string, at: string) => m(true, text, at, { sent_by_user_id: "u1" });
const robo = (text: string, at: string) => m(true, text, at, { is_bot_message: true });

describe("robô não fala por cima do atendente (16/12, locação)", () => {
  // Cliente 13h30, atendente pergunta 16h45:31 e liga o robô com orientação 16 s depois.
  const conversa = [
    m(false, "Boa tardee", "2026-12-16T16:30:38Z"),
    equipe("Pode me confirmar endereço e contato da pessoa da retirada e instalação?", "2026-12-16T19:45:31Z"),
  ];
  test("atendente acabou de escrever: espera o cliente", () => {
    expect(equipeAcabouDeFalar(conversa, new Date("2026-12-16T19:45:50Z"))).toBe(true);
  });
  test("fala do atendente antiga (mais de 10 min): o robô pode puxar a conversa", () => {
    expect(equipeAcabouDeFalar(conversa, new Date("2026-12-16T19:56:00Z"))).toBe(false);
  });
  test("última fala do cliente ou do próprio robô não segura", () => {
    expect(equipeAcabouDeFalar([...conversa, m(false, "tudo bem e voce", "2026-12-16T19:46:16Z")], new Date("2026-12-16T19:46:30Z"))).toBe(false);
    expect(equipeAcabouDeFalar([m(false, "oi", "2026-12-16T19:40:00Z"), robo("Olá", "2026-12-16T19:45:00Z")], new Date("2026-12-16T19:45:30Z"))).toBe(false);
  });
  test("nota interna não conta como fala", () => {
    const nota = m(true, "vou passar pro robô", "2026-12-16T19:45:40Z", { sent_by_user_id: "u1", is_whisper: true });
    expect(equipeAcabouDeFalar([m(false, "oi", "2026-12-16T19:45:00Z"), nota], new Date("2026-12-16T19:45:50Z"))).toBe(false);
  });
});

describe("segundo aviso quando ninguém responde (16/12: 16h48 → 18h25)", () => {
  const chamada: EstadoAgente = {
    pausado: true, chamou_operador: true, pausado_em: "2026-12-16T19:48:36Z", escalado_em: "2026-12-16T19:54:00Z",
  };
  const conversa = [
    robo("Só um minutinho, já estou analisando sua situação e te atualizo.", "2026-12-16T19:48:36Z"),
    m(false, "A que vai instalar na Hilux vai estar em Itabira", "2026-12-16T19:52:08Z"),
  ];
  test("prazo: 3× o primeiro aviso, pelo menos 15 min", () => {
    expect(minutosSegundoAviso(5)).toBe(15);
    expect(minutosSegundoAviso(10)).toBe(30);
    expect(minutosSegundoAviso(null)).toBe(15);
  });
  test("avisa aos 15 min, uma vez só", () => {
    expect(precisaSegundoAviso(chamada, conversa, 15, new Date("2026-12-16T20:02:00Z"))).toBe(false);
    expect(precisaSegundoAviso(chamada, conversa, 15, new Date("2026-12-16T20:04:00Z"))).toBe(true);
    expect(precisaSegundoAviso({ ...chamada, escalado_gestao_em: "2026-12-16T20:04:00Z" }, conversa, 15, new Date("2026-12-16T20:30:00Z"))).toBe(false);
  });
  test("só depois do primeiro aviso, e não se alguém da equipe escreveu", () => {
    expect(precisaSegundoAviso({ ...chamada, escalado_em: null }, conversa, 15, new Date("2026-12-16T20:10:00Z"))).toBe(false);
    expect(precisaSegundoAviso(chamada, [...conversa, equipe("Oi Renan", "2026-12-16T19:58:00Z")], 15, new Date("2026-12-16T20:10:00Z"))).toBe(false);
    expect(precisaSegundoAviso({ ...chamada, chamou_operador: false }, conversa, 15, new Date("2026-12-16T20:10:00Z"))).toBe(false);
  });
  test("chamada com mais de 3 h não gera aviso atrasado", () => {
    expect(precisaSegundoAviso(chamada, conversa, 15, new Date("2026-12-16T23:00:00Z"))).toBe(false);
  });
  test("conta as mensagens novas do cliente", () => {
    expect(mensagensDoClienteDesde(conversa, chamada.pausado_em)).toBe(1);
    expect(mensagensDoClienteDesde(conversa, null)).toBe(0);
  });
});

describe("uma passagem por assunto na escuta (16/12, balizamento)", () => {
  const conversa = [
    m(false, "Boa tarde", "2026-12-16T17:38:48Z"),
    m(false, "Preciso ajustar o balizamento", "2026-12-16T17:40:00Z"),
    m(false, "[imagem]", "2026-12-16T17:42:10Z"),
    m(false, "Preciso desse balizamento o mais breve", "2026-12-16T17:50:10Z"),
  ];
  const estado: EstadoAgente = { simulou_chamada_em: "2026-12-16T17:40:01Z" };
  test("depois da primeira passagem simulada fica quieto", () => {
    expect(simulacaoJaChamou(estado, conversa, new Date("2026-12-16T17:42:19Z"))).toBe(true);
    expect(simulacaoJaChamou(estado, conversa, new Date("2026-12-16T17:50:14Z"))).toBe(true);
  });
  test("sem passagem antes, avalia normalmente", () => {
    expect(simulacaoJaChamou({}, conversa, new Date("2026-12-16T17:40:00Z"))).toBe(false);
  });
  test("volta a avaliar quando alguém da equipe escreveu, num atendimento novo ou depois de 12 h", () => {
    expect(simulacaoJaChamou(estado, [...conversa, equipe("Oi Luana", "2026-12-16T18:00:00Z")], new Date("2026-12-16T18:05:00Z"))).toBe(false);
    expect(simulacaoJaChamou(estado, [m(false, "Bom dia", "2026-12-17T11:00:00Z")], new Date("2026-12-17T11:00:10Z"))).toBe(false);
    expect(simulacaoJaChamou(estado, conversa, new Date("2026-12-17T06:00:00Z"))).toBe(false);
  });
});

describe("quem recebe o \"Cliente sem resposta há X min\" (21/12)", () => {
  const gestao = ["felipe", "patricia", "gestor3"];
  test("com responsável, vai só para ele (admin/gestor não recebem)", () => {
    expect(destinosSegundoAviso("andreia", ["andreia", "colega"], gestao)).toEqual(["andreia"]);
  });
  test("sem responsável, vai para o setor da conversa", () => {
    expect(destinosSegundoAviso(null, ["a", "b", "a"], gestao)).toEqual(["a", "b"]);
  });
  test("sem responsável e setor vazio, cai na gestão para o cliente não ficar esquecido", () => {
    expect(destinosSegundoAviso(undefined, [], gestao)).toEqual(gestao);
    expect(destinosSegundoAviso(null, [], [])).toEqual([]);
  });
});
