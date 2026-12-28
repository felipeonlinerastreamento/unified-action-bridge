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

import { ajustarMaiusculas, avisoDeRoubo, cortesia, destinosDoRoubo, ehAgradecimento, fechamentoDoCliente, jaAgradeceu, PEDACOS_URGENTES, pedidoUrgente, rouboSemResposta, urgenteSemResposta } from "./robo-agente";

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

describe("aviso de roubo", () => {
  const avisos = [
    "Robaron a moto", "Meu carro foi roubado", "e acabou de ser roubado", "foi roubo", "roubaro minha moto", "robaram o caminhão", "rroubaram meu carro", "Rubaram a moto",
    "me robaron el camion", "hurtaron mi moto", "Furtaram a carreta essa noite", "fultaram minha moto", "futaram o carro", "sofri um assalto", "asaltaron al chofer", "assautaram o motorista", "sequestraram o motorista",
    "Levaram minha moto agora", "levaro o carro do cliente", "Se llevaron la moto", "tomaram meu carro", "o ladrão está com a moto", "Renderam o motorista", "arrombaram o caminhão",
    "a pessoa não pagou e sumiu com a moto", "Esse carro está sumido", "minha moto sumiu", "[áudio] oi, boa tarde, então, roubaram o carro aqui na porta da firma", "Não foi furto, foi roubo",
  ];
  const outros = [
    "O robô respondeu errado", "Falei com o Roberto e com o Robson", "Vacina anti furto pra moto", "Preciso fazer vacina ant furto em 10 veículos", "Gostaria de saber sobre o antifurto", "como funciona o anti furto e roubo",
    "qual número ligar caso o carro seja furtado ou roubado", "se fosse roubado como eu iria fazer com o veículo", "No caso de roubo não conseguimos localizar?", "Em caso de furto ou roubo o atendimento é 24h", "não foi roubo",
    "A placa sumiu", "O carro sumiu do mapa", "o veículo sumiu da plataforma", "o nome do motorista desapareceu", "sumiram com o nome do motorista", "Levaram o carro para a oficina", "o funcionário levou a moto para revisão",
    "esse carro levou 3 multas", "boletim de medição", "Trabalho amanhã com a Roberta", "vou retomar a rota", "Boa tarde, preciso do boleto",
  ];
  test("reconhece em português e espanhol, com erro de digitação e áudio transcrito", () => {
    expect(avisos.filter((t) => !avisoDeRoubo(t) || !pedidoUrgente(t))).toEqual([]);
  });
  test("não confunde com pergunta do produto, hipótese, robô ou nome de pessoa", () => {
    expect(outros.filter((t) => avisoDeRoubo(t))).toEqual([]);
  });
  test("a busca no banco acha todo aviso que a regra reconhece", () => {
    const urgentes = [...avisos, "Alarme disparou", "a sirene tocou", "apertei o pânico"];
    expect(urgentes.filter((t) => !PEDACOS_URGENTES.some((p) => t.toLowerCase().includes(p)))).toEqual([]);
  });
});

describe("roubo sem resposta (aviso para quem acompanha)", () => {
  const agora = new Date(Date.UTC(2026, 11, 14, 13, 0));
  const roubo = msg(false, "Robaron a moto", 0);
  test("avisa depois do prazo, mesmo com dezenas de mensagens depois", () => {
    const ois = Array.from({ length: 45 }, (_, i) => msg(false, "Oi", 1 + i / 10));
    expect(rouboSemResposta([roubo, ...ois], agora, 10)).toBe(roubo.created_at);
  });
  test("aviso de ausência, robô e nota interna não contam como resposta da equipe", () => {
    const ausencia = msg(true, "Olá! Tudo bem? 😊\nNo momento estamos fora do nosso horário de atendimento.", 1);
    const robo = msg(true, "Boa noite! Em que posso ajudar?", 1, { is_bot_message: true });
    const nota = msg(true, "O robô entrou sozinho", 2, { is_whisper: true });
    expect(rouboSemResposta([roubo, ausencia, robo, nota], agora, 10)).toBe(roubo.created_at);
  });
  test("vale de madrugada", () => {
    const m = { ...roubo, created_at: "2026-12-14T06:00:00.000Z" };
    expect(rouboSemResposta([m], new Date("2026-12-14T06:11:00.000Z"), 10)).toBe(m.created_at);
  });
  test("não avisa se a equipe respondeu, no prazo ou em alarme sem roubo", () => {
    expect(rouboSemResposta([roubo, msg(true, "Vou verificar", 3)], agora, 10)).toBe(null);
    expect(rouboSemResposta([msg(false, "Robaron a moto", 55)], agora, 10)).toBe(null);
    expect(rouboSemResposta([msg(false, "Alarme disparou", 0)], agora, 10)).toBe(null);
  });
  test("lista vazia ou ausente não avisa ninguém", () => {
    expect(destinosDoRoubo(null)).toEqual([]);
    expect(destinosDoRoubo([])).toEqual([]);
    expect(destinosDoRoubo(["a", "a", "b"])).toEqual(["a", "b"]);
  });
});
