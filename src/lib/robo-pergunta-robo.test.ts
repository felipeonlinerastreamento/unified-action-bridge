import { describe, expect, test } from "bun:test";
import { avisoDeTransferencia, ofertaDeAtendente, pedeAtendente, pedidoSobreRobo, perguntaSeERobo, respostaPermitida, type MensagemConversa } from "./robo-agente";

const msg = (from_me: boolean, text: string, min: number, extra: Partial<MensagemConversa> = {}): MensagemConversa =>
  ({ from_me, text, created_at: new Date(Date.UTC(2026, 11, 15, 12, min)).toISOString(), ...extra }) as MensagemConversa;
const robo = (text: string, min: number) => msg(true, text, min, { is_bot_message: true });

describe("perguntaSeERobo", () => {
  test("reconhece a pergunta", () => {
    for (const t of ["É robô?", "vc é um robô?", "Estou falando com uma pessoa?", "isso é automático?", "é uma pessoa de verdade?", "Tô falando com um bot?", "é gravação?"])
      expect(perguntaSeERobo(t)).toBe(true);
  });
  test("não confunde com outros assuntos", () => {
    for (const t of ["O rastreador está offline", "Preciso de um técnico amanhã", "Ok", "A pessoa que vai buscar o carro é o João"])
      expect(perguntaSeERobo(t)).toBe(false);
  });
});

describe("pedeAtendente", () => {
  test("pedido direto de atendente", () => {
    expect(pedeAtendente("Quero falar com um atendente")).toBe(true);
    expect(pedeAtendente("me passa pra uma pessoa de verdade")).toBe(true);
    expect(pedeAtendente("não precisa atendente, pode seguir")).toBe(false);
  });
});

describe("pedidoSobreRobo", () => {
  test("pergunta se é robô: oferece atendente", () => {
    expect(pedidoSobreRobo([robo("Pode me passar a placa?", 0), msg(false, "Você é robô?", 1)])).toBe("oferta");
  });
  test("aceitou a oferta: transfere", () => {
    const oferta = ofertaDeAtendente("x", "Online");
    for (const t of ["Sim", "quero sim", "Pode transferir", "sim por favor"])
      expect(pedidoSobreRobo([msg(false, "é robô?", 0), robo(oferta, 1), msg(false, t, 2)])).toBe("transferir");
  });
  test("recusou a oferta: conversa segue com o robô", () => {
    const oferta = ofertaDeAtendente("y", "Online");
    expect(pedidoSobreRobo([msg(false, "é robô?", 0), robo(oferta, 1), msg(false, "Não, pode seguir. Preciso da 2ª via do boleto", 2)])).toBeNull();
  });
  test("perguntou e já pediu atendente: transfere direto", () => {
    expect(pedidoSobreRobo([msg(false, "É robô? quero falar com um atendente", 0)])).toBe("transferir");
  });
  test("conversa comum: nada muda", () => {
    expect(pedidoSobreRobo([robo("Bom dia! Como posso ajudar?", 0), msg(false, "Meu carro está sem sinal", 1)])).toBeNull();
  });
});

describe("respostas", () => {
  test("oferta não nega, cita a equipe e oferece transferir", () => {
    for (const s of ["a", "b", "c", "d", "e"]) {
      const t = ofertaDeAtendente(s, "Online");
      expect(t).toContain("atendimento virtual da Online");
      expect(t).toMatch(/equipe/);
      expect(t).toMatch(/transf/);
      expect(t).not.toMatch(/sou (uma )?pessoa|humano/i);
    }
    expect(ofertaDeAtendente("a", "Seu Instalador")).toContain("Seu Instalador");
  });
  test("aviso de transferência passa na checagem de respostas", () => {
    for (const s of ["a", "b", "c", "d"]) expect(respostaPermitida(avisoDeTransferencia(s))).toBe(true);
  });
});
