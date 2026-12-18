import { describe, expect, test } from "bun:test";
import {
  COBRANCA_TEXTO,
  avisoDeLigacao,
  clienteSemRespostaDesde,
  finalDoTelefone,
  historicoComOrientacao,
  motivoParaNaoRetomar,
  ehGrupo,
  notaDaRetomada,
  precisaCobrarCliente,
  precisaRetomar,
  type MensagemConversa,
} from "./robo-agente";

const cli = (t: string, em: string): MensagemConversa => ({ from_me: false, text: t, created_at: em } as MensagemConversa);
const equipe = (t: string, em: string): MensagemConversa => ({ from_me: true, text: t, created_at: em, sent_by_user_id: "u1" } as MensagemConversa);
const robo = (t: string, em: string): MensagemConversa => ({ from_me: true, is_bot_message: true, text: t, created_at: em } as MensagemConversa);
const auto = (t: string, em: string): MensagemConversa => ({ from_me: true, text: t, created_at: em } as MensagemConversa);
const LIGACAO = "Esse número, por ser chat, não aceita ligações. Por favor, envie uma mensagem.";

describe("aviso de ligação", () => {
  test("reconhece o aviso automático", () => {
    expect(avisoDeLigacao(LIGACAO)).toBe(true);
    expect(avisoDeLigacao("Combinado, até amanhã")).toBe(false);
  });
});

describe("clienteSemRespostaDesde", () => {
  test("cliente escreveu depois da última resposta da equipe", () => {
    const m = [equipe("Bom dia", "2026-12-14T10:00:00Z"), cli("A câmera faz barulho", "2026-12-14T16:06:00Z"), cli("insuportável", "2026-12-14T16:07:00Z")];
    expect(clienteSemRespostaDesde(m)).toBe("2026-12-14T16:06:00Z");
  });
  test("o robô e o aviso de ligação não contam como resposta", () => {
    const m = [
      equipe("Combinado", "2026-12-15T17:35:00Z"),
      cli("📞 Chamada perdida", "2026-12-15T18:38:00Z"),
      auto(LIGACAO, "2026-12-15T18:38:05Z"),
    ];
    expect(clienteSemRespostaDesde(m)).toBe("2026-12-15T18:38:00Z");
  });
  test("robô chamou a equipe e ninguém veio: continua esperando", () => {
    const m = [cli("Barulho na câmera", "2026-12-14T16:06:00Z"), robo("Já te atualizo", "2026-12-14T16:06:30Z")];
    expect(clienteSemRespostaDesde(m, { pausado: true, chamou_operador: true })).toBe("2026-12-14T16:06:00Z");
    expect(clienteSemRespostaDesde(m, {})).toBeNull();
  });
  test("última palavra da equipe ou cliente só agradeceu: ninguém espera", () => {
    expect(clienteSemRespostaDesde([cli("Oi", "2026-12-14T10:00:00Z"), equipe("Olá", "2026-12-14T10:01:00Z")])).toBeNull();
    expect(clienteSemRespostaDesde([equipe("Feito!", "2026-12-14T10:00:00Z"), cli("obrigado", "2026-12-14T10:01:00Z")])).toBeNull();
  });
});

describe("precisaRetomar", () => {
  const agora = new Date("2026-12-14T20:10:00Z");
  const m = [equipe("Bom dia", "2026-12-14T10:00:00Z"), cli("Preciso de ajuda", "2026-12-14T16:00:00Z")];
  test("espera de horas liga o robô", () => {
    expect(precisaRetomar(m, {}, false, { minutosEspera: 30 }, agora)).toEqual({ regra: "espera", desde: "2026-12-14T16:00:00Z", minutos: 250 });
    expect(precisaRetomar(m, {}, false, { minutosEspera: 300 }, agora)).toBeNull();
    expect(precisaRetomar(m, {}, false, { minutosEspera: null }, agora)).toBeNull();
  });
  test("uma vez por espera", () => {
    expect(precisaRetomar(m, { retomou_de: "2026-12-14T16:00:00Z" }, false, { minutosEspera: 30 }, agora)).toBeNull();
  });
  test("operador entrou e saiu sem responder: volta depois dos minutos", () => {
    const pausa = { pausado: true, motivo: "Operador assumiu a conversa" };
    const m2 = [equipe("Vou verificar", "2026-12-14T19:00:00Z"), cli("E aí?", "2026-12-14T19:30:00Z")];
    expect(precisaRetomar(m2, pausa, true, { minutosOperador: 30 }, agora)?.regra).toBe("operador");
    expect(precisaRetomar(m2, pausa, true, { minutosOperador: 60 }, agora)).toBeNull();
    expect(precisaRetomar(m2, { pausado: true, motivo: "Cliente pediu desconto" }, true, { minutosOperador: 30 }, agora)).toBeNull();
  });
  test("robô ligado conversando normalmente não é religado", () => {
    expect(precisaRetomar(m, { pausado: false }, true, { minutosEspera: 30 }, agora)).toBeNull();
  });
  test("espera de mais de 3 dias é atendimento antigo", () => {
    expect(precisaRetomar(m, {}, false, { minutosEspera: 30 }, new Date("2026-12-18T20:00:00Z"))).toBeNull();
  });
});

describe("motivoParaNaoRetomar", () => {
  const bloqueados = new Map([["99887766", "técnico cadastrado"]]);
  test("deixa de fora quem não é cliente esperando", () => {
    expect(motivoParaNaoRetomar({ phone: "5531999887766" }, bloqueados)).toBe("técnico cadastrado");
    expect(motivoParaNaoRetomar({ phone: "5531911112222", sector_name: "Comercial" }, bloqueados)).toBe("setor Comercial");
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "Tec Sao Luiz-MA Nilton" }, bloqueados)).toBe("técnico");
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "Calebe / Seu Instalador" }, bloqueados)).toBe("contato do Seu Instalador");
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "Marcus / SEU INSTALADOR" }, bloqueados)).toBe("contato do Seu Instalador");
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "Guilherme | tecnico" }, bloqueados)).toBe("técnico");
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "TS - Planejamento Técnico | TS" }, bloqueados)).toBe("técnico");
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "Ítalo / SeuInstalador" }, bloqueados)).toBe("contato do Seu Instalador");
    expect(motivoParaNaoRetomar({ phone: "5531988776655" }, new Map([["88776655", "equipe interna"]]))).toBe("equipe interna");
    expect(motivoParaNaoRetomar({ phone: "120363-group" }, bloqueados)).toBe("grupo");
    // Formato da Z-API gravado no banco (18/12): id + hífen, ou número-timestamp.
    expect(motivoParaNaoRetomar({ phone: "120363402025129913-", contact_name: "Envios dos correios" }, bloqueados)).toBe("grupo");
    expect(motivoParaNaoRetomar({ phone: "553194730315-1592946780" }, bloqueados)).toBe("grupo");
    expect(ehGrupo("5531999887766")).toBe(false);
    expect(motivoParaNaoRetomar({ phone: "5531911112222", status: "finalizado" }, bloqueados)).toBe("conversa finalizada");
  });
  test("operador desligou o robô neste atendimento", () => {
    expect(motivoParaNaoRetomar({ phone: "5531911112222" }, bloqueados, { desligado_em: "2026-12-14T11:00:00Z" }, "2026-12-14T10:00:00Z")).toBe("operador desligou o robô");
    expect(motivoParaNaoRetomar({ phone: "5531911112222" }, bloqueados, { desligado_em: "2026-12-10T11:00:00Z" }, "2026-12-14T10:00:00Z")).toBeNull();
  });
  test("cliente comum pode", () => {
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "Tecnologia ABC", sector_name: "Agendamento" }, bloqueados)).toBeNull();
    // Canal do Seu Instalador não fica de fora por si só (18/12): cliente comum de lá pode.
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "Jander / Cliente MinasSat" }, bloqueados)).toBeNull();
    expect(motivoParaNaoRetomar({ phone: "5531911112222", contact_name: "Assistência Técnica Silva" }, bloqueados)).toBe("técnico");
    expect(finalDoTelefone("(31) 9 9988-7766")).toBe("99887766");
  });
});

describe("cobrança do cliente", () => {
  const agora = new Date("2026-12-14T10:15:00Z");
  test("robô perguntou e o cliente sumiu: cobra uma vez", () => {
    const m = [cli("Quero agendar", "2026-12-14T10:00:00Z"), robo("*Ana*\nQual a placa do veículo?", "2026-12-14T10:03:00Z")];
    expect(precisaCobrarCliente(m, {}, 10, agora)).toBe("2026-12-14T10:03:00Z");
    expect(precisaCobrarCliente(m, { cobrou_de: "2026-12-14T10:03:00Z" }, 10, agora)).toBeNull();
    expect(precisaCobrarCliente(m, {}, 15, agora)).toBeNull();
    expect(precisaCobrarCliente(m, { pausado: true }, 10, agora)).toBeNull();
    expect(precisaCobrarCliente(m, {}, 0, agora)).toBeNull();
  });
  test("sem pergunta, mensagem da equipe ou cobrança anterior: não cobra", () => {
    expect(precisaCobrarCliente([robo("Agendado para amanhã.", "2026-12-14T10:03:00Z")], {}, 10, agora)).toBeNull();
    expect(precisaCobrarCliente([equipe("Qual a placa?", "2026-12-14T10:03:00Z")], {}, 10, agora)).toBeNull();
    expect(precisaCobrarCliente([robo(COBRANCA_TEXTO, "2026-12-14T10:03:00Z")], {}, 10, agora)).toBeNull();
    expect(precisaCobrarCliente([robo("Qual a placa?", "2026-12-14T07:00:00Z")], {}, 10, agora)).toBeNull();
  });
});

describe("nota de uma rodada", () => {
  test("vai junto da última mensagem do cliente", () => {
    const h = historicoComOrientacao([{ role: "user", content: "Oi" }], null, notaDaRetomada("ligacao"));
    expect(h).toHaveLength(1);
    expect(h[0].content).toContain("tentou ligar");
  });
  test("sem mensagem do cliente no fim, vira uma nota nova", () => {
    const h = historicoComOrientacao([{ role: "assistant", content: "Combinado" }], null, notaDaRetomada("espera", 300));
    expect(h[1].content).toContain("5 horas");
  });
  test("sem nota, nada muda", () => {
    expect(historicoComOrientacao([{ role: "user", content: "Oi" }], null)).toEqual([{ role: "user", content: "Oi" }]);
  });
});
