import { describe, expect, test } from "bun:test";
import { clienteSoConfirmou, soConfirmacao, type MensagemConversa } from "./robo-agente";

const msg = (from_me: boolean, text: string, min: number, extra: Partial<MensagemConversa> = {}): MensagemConversa =>
  ({ from_me, text, created_at: new Date(Date.UTC(2026, 11, 14, 12, min)).toISOString(), ...extra }) as MensagemConversa;

describe("soConfirmacao", () => {
  test("reconhece confirmações e agradecimentos", () => {
    for (const t of ["Ok", "ok!", "Obrigada", "No aguardo", "Ok entendi", "Combinado.", "👍", "🙏🏻", "Tá bom"]) expect(soConfirmacao(t)).toBe(true);
  });
  test("não confunde com pedido ou resposta", () => {
    for (const t of ["Sim", "Ok, mas o boleto não chegou", "Até hoje não chegou", "Obrigado, e a nota fiscal?", ""]) expect(soConfirmacao(t)).toBe(false);
  });
});

describe("clienteSoConfirmou", () => {
  test("cliente só agradece depois da nossa resposta: robô fica quieto", () => {
    expect(clienteSoConfirmou([msg(false, "Cadê o técnico?", 0), msg(true, "Ele chega às 14h.", 1), msg(false, "Ok", 2), msg(false, "Obrigado", 3)])).toBe(true);
  });
  test("nossa última mensagem era pergunta: o ok é resposta e o robô segue", () => {
    expect(clienteSoConfirmou([msg(true, "Posso agendar para amanhã às 9h?", 1), msg(false, "Ok", 2)])).toBe(false);
  });
  test("pedido novo junto do ok: robô segue", () => {
    expect(clienteSoConfirmou([msg(true, "Feito.", 1), msg(false, "Ok", 2), msg(false, "E o outro veículo?", 3)])).toBe(false);
  });
  test("áudio ou imagem nunca contam como só confirmação", () => {
    expect(clienteSoConfirmou([msg(true, "Feito.", 1), msg(false, "", 2, { media_type: "image" })])).toBe(false);
  });
  test("nota interna não conta como mensagem nossa", () => {
    expect(clienteSoConfirmou([msg(true, "Vou verificar.", 1), msg(true, "cliente pediu boleto?", 2, { is_whisper: true }), msg(false, "No aguardo", 3)])).toBe(true);
  });
});
