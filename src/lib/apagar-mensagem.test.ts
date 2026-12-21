import { describe, expect, test } from "bun:test";
import {
  TEXTO_APAGADA,
  TEXTO_EXCLUIDA_SO_AQUI,
  erroAoApagarNoWhatsapp,
  estaApagada,
  motivoParaNaoApagar,
  opcoesDeApagar,
  type MensagemParaApagar,
} from "./apagar-mensagem";

const robo: MensagemParaApagar = { from_me: true, is_bot_message: true, sent_by_user_id: null, zapi_message_id: "Z1", text: "Olá" };
const operador: MensagemParaApagar = { from_me: true, is_bot_message: false, sent_by_user_id: "u1", zapi_message_id: "Z2", text: "Oi" };
const atendente = { userId: "u2", isAdmin: false };

describe("opcoesDeApagar", () => {
  test("mensagem do robô mostra as duas opções", () => {
    expect(opcoesDeApagar(robo)).toEqual({ todos: true, soAqui: true });
  });
  test("robô sem ID do WhatsApp só pode excluir daqui", () => {
    expect(opcoesDeApagar({ ...robo, zapi_message_id: null })).toEqual({ todos: false, soAqui: true });
  });
  test("mensagem de operador só tem apagar para todos", () => {
    expect(opcoesDeApagar(operador)).toEqual({ todos: true, soAqui: false });
  });
  test("cliente, sussurro e já apagada não têm opção", () => {
    const nada = { todos: false, soAqui: false };
    expect(opcoesDeApagar({ ...robo, from_me: false })).toEqual(nada);
    expect(opcoesDeApagar({ ...robo, is_whisper: true })).toEqual(nada);
    expect(opcoesDeApagar({ ...robo, text: TEXTO_APAGADA })).toEqual(nada);
    expect(opcoesDeApagar({ ...robo, text: TEXTO_EXCLUIDA_SO_AQUI })).toEqual(nada);
  });
});

describe("motivoParaNaoApagar", () => {
  test("qualquer pessoa da equipe apaga mensagem do robô, nos dois modos", () => {
    expect(motivoParaNaoApagar(robo, atendente, "todos")).toBeNull();
    expect(motivoParaNaoApagar(robo, atendente, "so_aqui")).toBeNull();
  });
  test("mensagem de outro operador continua só para autor ou admin", () => {
    expect(motivoParaNaoApagar(operador, atendente, "todos")).toContain("enviadas por você");
    expect(motivoParaNaoApagar(operador, { userId: "u1", isAdmin: false }, "todos")).toBeNull();
    expect(motivoParaNaoApagar(operador, { userId: "u9", isAdmin: true }, "todos")).toBeNull();
  });
  test("excluir só daqui não vale para mensagem de operador", () => {
    expect(motivoParaNaoApagar(operador, { userId: "u1", isAdmin: true }, "so_aqui")).toContain("robô");
  });
  test("apagar para todos exige o ID do WhatsApp", () => {
    expect(motivoParaNaoApagar({ ...robo, zapi_message_id: null }, atendente, "todos")).toContain("ID do WhatsApp");
    expect(motivoParaNaoApagar({ ...robo, zapi_message_id: null }, atendente, "so_aqui")).toBeNull();
  });
  test("recusa cliente, sussurro e mensagem já apagada", () => {
    expect(motivoParaNaoApagar({ ...robo, from_me: false }, atendente, "so_aqui")).not.toBeNull();
    expect(motivoParaNaoApagar({ ...robo, is_whisper: true }, atendente, "so_aqui")).not.toBeNull();
    expect(motivoParaNaoApagar({ ...robo, text: TEXTO_EXCLUIDA_SO_AQUI }, atendente, "todos")).not.toBeNull();
  });
});

describe("textos", () => {
  test("reconhece as duas marcas de apagada", () => {
    expect(estaApagada(TEXTO_APAGADA)).toBe(true);
    expect(estaApagada(TEXTO_EXCLUIDA_SO_AQUI)).toBe(true);
    expect(estaApagada("Olá")).toBe(false);
    expect(estaApagada(null)).toBe(false);
  });
  test("erro do WhatsApp sugere excluir daqui só para o robô", () => {
    expect(erroAoApagarNoWhatsapp(new Error("400"), true)).toContain("Excluir só do Gestão Online");
    expect(erroAoApagarNoWhatsapp(new Error("400"), false)).not.toContain("Excluir só do Gestão Online");
  });
});
