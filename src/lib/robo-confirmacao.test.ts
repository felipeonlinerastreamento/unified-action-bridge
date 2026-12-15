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

import { ajustarMaiusculas, cortesia, ehAgradecimento, fechamentoDoCliente, jaAgradeceu, pedidoUrgente, urgenteSemResposta } from "./robo-agente";

describe("agradecimentos", () => {
  test("frase longa de agradecimento conta", () => {
    expect(ehAgradecimento("Entendi, muito obrigado pelo retorno e feedback")).toBe(true);
    expect(ehAgradecimento("Valeu demais pela ajuda!")).toBe(true);
    expect(ehAgradecimento("Agradeço a atenção")).toBe(true);
  });
  test("agradecimento com pedido ou pergunta não conta", () => {
    expect(ehAgradecimento("Obrigado, mas o boleto não chegou")).toBe(false);
    expect(ehAgradecimento("Obrigado! E quando o técnico vem?")).toBe(false);
    expect(ehAgradecimento("Obrigado, preciso também da nota")).toBe(false);
  });
  test("fechamento distingue agradecer de só confirmar", () => {
    expect(fechamentoDoCliente([msg(true, "Feito.", 1), msg(false, "Entendi, muito obrigado pelo retorno e feedback", 2)])).toBe("agradeceu");
    expect(fechamentoDoCliente([msg(true, "Feito.", 1), msg(false, "No aguardo", 2)])).toBe("confirmou");
    expect(fechamentoDoCliente([msg(true, "Posso agendar?", 1), msg(false, "Obrigado", 2)])).toBe(null);
  });
  test("cortesia uma vez por atendimento", () => {
    expect(jaAgradeceu({ cortesia_em: "2026-12-15T12:00:00Z" }, "2026-12-15T11:00:00Z")).toBe(true);
    expect(jaAgradeceu({ cortesia_em: "2026-12-14T12:00:00Z" }, "2026-12-15T11:00:00Z")).toBe(false);
    expect(jaAgradeceu({}, null)).toBe(false);
  });
  test("cortesia é natural, varia e acompanha o horário", () => {
    const noite = new Date("2026-12-15T23:00:00Z"); // 20h em Brasília
    const textos = new Set(Array.from({ length: 12 }, (_, i) => cortesia(`chat-${i}`, noite)));
    expect(textos.size).toBeGreaterThan(1);
    for (const t of textos) {
      expect(t).not.toMatch(/rob[oô]|assistente|intelig[eê]ncia/i);
      expect(t).not.toMatch(/Bom dia|Boa tarde/);
    }
  });
});

describe("maiúsculas depois da vírgula", () => {
  test("corrige verbos, mantém nomes", () => {
    expect(ajustarMaiusculas("Certo, Me confirme por favor o endereço.")).toBe("Certo, me confirme por favor o endereço.");
    expect(ajustarMaiusculas("Certo, Anotei quinta e sexta.")).toBe("Certo, anotei quinta e sexta.");
    expect(ajustarMaiusculas("Obrigado, Leonardo, Vou verificar.")).toBe("Obrigado, Leonardo, vou verificar.");
  });
});

describe("pedido urgente sem resposta", () => {
  const agora = new Date(Date.UTC(2026, 11, 14, 13, 0));
  test("reconhece alarme, roubo e pânico", () => {
    for (const t of ["Alarme disparou", "Rodei 1h com alarme na cabeça", "Meu carro foi roubado", "apertei o pânico"]) expect(pedidoUrgente(t)).toBe(true);
    expect(pedidoUrgente("Boa tarde, preciso do boleto")).toBe(false);
  });
  test("alerta quando ninguém da equipe respondeu no prazo", () => {
    const m = [msg(false, "Alarme disparou", 0), msg(true, "*Essa é mensagem automática* não aceita ligações", 1), msg(false, "?????", 30)];
    expect(urgenteSemResposta(m, agora, 10)).toBe(m[0].created_at);
  });
  test("não alerta se a equipe respondeu ou se ainda está no prazo", () => {
    expect(urgenteSemResposta([msg(false, "Alarme disparou", 0), msg(true, "Vou verificar", 2)], agora, 10)).toBe(null);
    expect(urgenteSemResposta([msg(false, "Alarme disparou", 55)], agora, 10)).toBe(null);
    expect(urgenteSemResposta([msg(false, "Alarme disparou", 0), msg(true, "Verificando", 1, { is_bot_message: true })], agora, 10)).toBe(msg(false, "", 0).created_at);
  });
});
