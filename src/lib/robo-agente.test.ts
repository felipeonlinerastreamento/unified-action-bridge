import { describe, expect, test } from "bun:test";
import {
  AVISO_ESPERA,
  mensagemAoChamarOperador,
  resumoHistorico,
  historicoGuardado,
  clienteEsperandoResposta,
  esperaAgente,
  historicoParaIa,
  historicoComOrientacao,
  instrucoesComEnsinos,
  lerOrientacao,
  lerCoordenadas,
  mensagensDoAtendimentoAtual,
  lerDecisao,
  precisaEscalar,
  mesmoTelefone,
  promptAgente,
  respostaPermitida,
  situacaoAgente,
  variacoesTelefone,
  type MensagemConversa,
} from "./robo-agente";

const m = (from_me: boolean, text: string, created_at: string, extra: Partial<MensagemConversa> = {}): MensagemConversa => ({
  from_me, text, created_at, ...extra,
});

describe("histórico para a IA", () => {
  test("cliente vira user, equipe vira assistant, sussurros ficam de fora e seguidas se juntam", () => {
    const h = historicoParaIa([
      m(true, "Mensagem automática antiga", "2026-12-04T10:00:00Z", { is_bot_message: true }),
      m(false, "oi", "2026-12-04T10:01:00Z"),
      m(false, "bom dia", "2026-12-04T10:01:05Z"),
      m(true, "nota interna", "2026-12-04T10:01:10Z", { is_whisper: true }),
      m(true, "Bom dia, em que posso ajudar?", "2026-12-04T10:01:20Z", { is_bot_message: true }),
      m(false, "", "2026-12-04T10:02:00Z", { media_type: "audio", transcricao: "preciso de um relatório" }),
    ]);
    expect(h).toEqual([
      { role: "user", content: "oi\nbom dia" },
      { role: "assistant", content: "Bom dia, em que posso ajudar?" },
      { role: "user", content: "[áudio] preciso de um relatório" },
    ]);
  });

  test("cliente esperando resposta quando a última mensagem é dele", () => {
    expect(clienteEsperandoResposta([m(true, "a", "2026-12-04T10:00:00Z"), m(false, "b", "2026-12-04T10:01:00Z")])).toBe(true);
    expect(clienteEsperandoResposta([m(false, "a", "2026-12-04T10:00:00Z"), m(true, "b", "2026-12-04T10:01:00Z")])).toBe(false);
  });
});

describe("pausa do robô", () => {
  const agora = new Date("2026-12-04T12:00:00Z");
  const humana = (t: string) => m(true, "operador", t, { sent_by_user_id: "u1" });

  test("pausado quando chamou o operador", () => {
    const s = situacaoAgente({ pausado: true, motivo: "Não entendeu", resumo: "r" }, [], null, agora);
    expect(s).toEqual({ pausado: true, motivo: "Não entendeu", resumo: "r" });
  });

  test("operador que escreve depois de o robô ser ligado pausa o robô", () => {
    const s = situacaoAgente({}, [humana("2026-12-04T11:30:00Z")], "2026-12-04T11:00:00Z", agora);
    expect(s.pausado).toBe(true);
    expect(s.motivo).toBe("Operador entrou na conversa");
  });

  test("mensagens do operador antes de devolver ao robô não pausam", () => {
    const s = situacaoAgente({ devolvido_em: "2026-12-04T11:40:00Z" }, [humana("2026-12-04T11:30:00Z")], "2026-12-04T11:00:00Z", agora);
    expect(s.pausado).toBe(false);
  });

  test("robô geral: só conta operador das últimas 12 horas; mensagem do robô não pausa", () => {
    expect(situacaoAgente({}, [humana("2026-12-03T10:00:00Z")], null, agora).pausado).toBe(false);
    expect(situacaoAgente({}, [humana("2026-12-04T09:00:00Z")], null, agora).pausado).toBe(true);
    expect(situacaoAgente({}, [m(true, "robô", "2026-12-04T11:59:00Z", { is_bot_message: true, sent_by_user_id: "u1" })], null, agora).pausado).toBe(false);
  });
});

describe("decisão da IA", () => {
  test("responder com texto", () => {
    expect(lerDecisao("responder", { texto: " Claro,\nMe confirme a placa. " })).toEqual({ acao: "responder", texto: "Claro,\nMe confirme a placa." });
  });

  test("chamar operador com setor válido", () => {
    expect(lerDecisao("chamar_operador", { motivo: "Pedido de cancelamento", resumo: "Cliente X quer cancelar", setor: "Comercial" })).toEqual({
      acao: "chamar_operador", motivo: "Pedido de cancelamento", resumo: "Cliente X quer cancelar", setor: "Comercial", mensagemAoCliente: "",
    });
    expect(lerDecisao("chamar_operador", { motivo: "x", resumo: "y", setor: "Diretoria" }).acao === "chamar_operador" &&
      (lerDecisao("chamar_operador", { motivo: "x", resumo: "y", setor: "Diretoria" }) as any).setor).toBeNull();
  });

  test("sem ação válida ou resposta vazia: chama o operador, nunca fala com o cliente", () => {
    expect(lerDecisao(null, null).acao).toBe("chamar_operador");
    expect(lerDecisao("responder", { texto: "  " }).acao).toBe("chamar_operador");
  });

  test("respostas que entregam o robô ou dizem que não entendeu são barradas", () => {
    expect(respostaPermitida("Claro,\nMe confirme por favor, placa e período que precisa.")).toBe(true);
    expect(respostaPermitida("Desculpe, não entendi sua mensagem.")).toBe(false);
    expect(respostaPermitida("Sou um assistente virtual")).toBe(false);
    expect(respostaPermitida("Vou transferir para um atendente")).toBe(false);
  });
});

describe("telefone", () => {
  test("variações com e sem 55 e o 9º dígito", () => {
    expect(variacoesTelefone("+55 (31) 99561-5085")).toEqual(["31995615085", "5531995615085", "3195615085", "553195615085"]);
    expect(mesmoTelefone("5531995615085", "(31) 9561-5085")).toBe(true);
    expect(mesmoTelefone("5531995615085", "31995615086")).toBe(false);
  });
});

describe("prompt", () => {
  test("cliente não identificado: pede empresa e proíbe dados", () => {
    const p = promptAgente({ cliente: null, agora: new Date("2026-12-04T12:00:00Z") });
    expect(p).toContain("NÃO está cadastrado");
    expect(p).toContain("Nunca diga que é uma pessoa");
    expect(p).toContain("não negue");
  });

  test("leva as instruções da gestão e os exemplos aprovados", () => {
    const p = promptAgente({
      cliente: { empresaId: "e1", nome: "Tratemi", cnpj: "17162637000187", contato: "Felipe" },
      instrucoes: "Relatório de jornada: chame o operador.",
      exemplos: [{ assunto: "2ª via", resposta: "Claro,\nSegue a linha digitável." }],
      agora: new Date("2026-12-04T12:00:00Z"),
    });
    expect(p).toContain("Tratemi");
    expect(p).toContain("Relatório de jornada: chame o operador.");
    expect(p).toContain("2ª via: Claro, / Segue a linha digitável.");
  });
});

test("espera entre 2 e 60 segundos, 8 por padrão", () => {
  expect(esperaAgente(null)).toBe(8000);
  expect(esperaAgente(1)).toBe(2000);
  expect(esperaAgente(120)).toBe(60000);
});

describe("escalonamento e ensinos", () => {
  const chamada = { pausado: true, chamou_operador: true, pausado_em: "2026-12-04T12:00:00Z" };
  test("escala depois de 5 minutos sem ninguém entrar, uma vez só", () => {
    expect(precisaEscalar(chamada, [], 5, new Date("2026-12-04T12:04:00Z"))).toBe(false);
    expect(precisaEscalar(chamada, [], 5, new Date("2026-12-04T12:05:30Z"))).toBe(true);
    expect(precisaEscalar({ ...chamada, escalado_em: "2026-12-04T12:05:30Z" }, [], 5, new Date("2026-12-04T12:20:00Z"))).toBe(false);
  });
  test("não escala se alguém escreveu ou se a pausa foi do operador", () => {
    const humana = m(true, "oi", "2026-12-04T12:02:00Z", { sent_by_user_id: "u1" });
    expect(precisaEscalar(chamada, [humana], 5, new Date("2026-12-04T12:10:00Z"))).toBe(false);
    expect(precisaEscalar({ ...chamada, chamou_operador: false }, [], 5, new Date("2026-12-04T12:10:00Z"))).toBe(false);
  });
  test("ensinos aprovados entram nas instruções", () => {
    expect(instrucoesComEnsinos("Base.", [{ situacao: "Pedido de jornada", texto: "Peça placa e mês." }]))
      .toBe("Base.\n\nEnsinado pela equipe:\n- Quando: Pedido de jornada. Peça placa e mês.");
    expect(instrucoesComEnsinos("", [])).toBe("");
  });
});

describe("orientação do operador", () => {
  test("vai para o prompt como objetivo desta conversa", () => {
    const p = promptAgente({ cliente: null, orientacao: "Agendar manutenção de duas placas", agora: new Date("2026-12-04T12:00:00Z") });
    expect(p).toContain("Orientação do operador para ESTA conversa");
    expect(p).toContain("Agendar manutenção de duas placas");
    expect(promptAgente({ cliente: null, agora: new Date() })).not.toContain("Orientação do operador");
  });
  test("última fala da equipe: acrescenta a vez do robô com o objetivo", () => {
    const h = historicoComOrientacao([{ role: "user", content: "oi" }, { role: "assistant", content: "Bom dia" }], "Agendar manutenção");
    expect(h).toHaveLength(3);
    expect(h[2].role).toBe("user");
    expect(h[2].content).toContain("Objetivo: Agendar manutenção");
    // Cliente esperando: nada muda.
    expect(historicoComOrientacao([{ role: "user", content: "oi" }], "x")).toEqual([{ role: "user", content: "oi" }]);
  });
  test("orientação vazia vira nada; longa é cortada", () => {
    expect(lerOrientacao("  ")).toBeNull();
    expect(lerOrientacao("x".repeat(1200))?.length).toBe(1000);
  });
});

describe("atendimento atual", () => {
  const msgs = [
    m(false, "Preciso agendar retirada do rastreador", "2026-12-04T16:56:24Z"),
    m(true, "Seu atendimento foi finalizado, obrigado!\n\nProtocolo 123", "2026-12-04T16:58:50Z", { sent_by_user_id: "u1" }),
    m(false, "Teste", "2026-12-04T19:44:52Z"),
  ];
  test("descarta o atendimento já finalizado", () => {
    expect(mensagensDoAtendimentoAtual(msgs).map((x) => x.text)).toEqual(["Teste"]);
  });
  test("fechamento da conversa também corta", () => {
    const sem = [msgs[0], msgs[2]];
    expect(mensagensDoAtendimentoAtual(sem, "2026-12-04T17:00:00.000Z").map((x) => x.text)).toEqual(["Teste"]);
    expect(mensagensDoAtendimentoAtual(sem, null)).toHaveLength(2);
  });
});

describe("localização do WhatsApp", () => {
  test("lê coordenadas de link do mapa e de texto", () => {
    expect(lerCoordenadas("https://www.google.com/maps?q=-19.9191,-43.9386")).toEqual({ lat: -19.9191, lng: -43.9386 });
    expect(lerCoordenadas("@-20.4927,-43.8569,15z")).toEqual({ lat: -20.4927, lng: -43.8569 });
    expect(lerCoordenadas("Rua A, 100")).toBeNull();
    expect(lerCoordenadas("99.1234,10.1234")).toBeNull();
  });
  test("vira texto com as coordenadas para a IA", () => {
    const h = historicoParaIa([m(false, "📍 Localização — Posto Shell, Congonhas", "2026-12-07T12:00:00Z", { media_type: "location", media_url: "https://www.google.com/maps?q=-20.4927,-43.8569" })]);
    expect(h[0].content).toBe("[localização enviada pelo cliente: -20.4927,-43.8569 — Posto Shell, Congonhas]");
  });
});

describe("promptAgente — outra empresa do grupo", () => {
  test("apresenta a empresa do canal e não exige CNPJ", () => {
    const p = promptAgente({ padraoEscrita: null, instrucoes: null, cliente: null, nomeContato: "Luiz", exemplos: [], agora: new Date("2026-12-07T12:00:00Z"), outraEmpresa: "Seu Instalador" });
    expect(p).toContain("atendimento da Seu Instalador");
    expect(p).toContain("CNPJ não é obrigatório");
    expect(p).not.toContain("da Online Rastreamento (rastreamento veicular");
  });
});

describe("aviso de espera ao chamar o operador", () => {
  const inicio = "2026-12-12T13:00:00.000+00:00";

  test("sem mensagem da IA, manda o aviso de espera", () => {
    expect(mensagemAoChamarOperador({}, inicio, "")).toBe(AVISO_ESPERA);
  });

  test("o aviso não fala em robô nem em transferência", () => {
    expect(respostaPermitida(AVISO_ESPERA)).toBe(true);
    expect(AVISO_ESPERA).not.toMatch(/rob[oô]|transfer|atendente|operador/i);
  });

  test("usa a mensagem da IA quando ela já coletou tudo", () => {
    expect(mensagemAoChamarOperador({}, inicio, "Certo, já gero e te envio aqui.")).toBe("Certo, já gero e te envio aqui.");
  });

  test("mensagem da IA que denuncia o robô vira o aviso de espera", () => {
    const texto = "Não entendi, vou te transferir para um atendente.";
    expect(respostaPermitida(texto)).toBe(false);
    expect(mensagemAoChamarOperador({}, inicio, texto)).toBe(AVISO_ESPERA);
  });

  test("não repete no mesmo atendimento", () => {
    expect(mensagemAoChamarOperador({ aviso_espera_em: "2026-12-12T13:05:00.000Z" }, inicio, "")).toBeNull();
    expect(mensagemAoChamarOperador({ aviso_espera_em: "2026-12-12T13:05:00.000Z" }, inicio, "Certo, já gero e te envio aqui.")).toBeNull();
  });

  test("atendimento novo pode receber o aviso de novo", () => {
    expect(mensagemAoChamarOperador({ aviso_espera_em: "2026-12-11T18:00:00.000Z" }, inicio, "")).toBe(AVISO_ESPERA);
  });

  test("sem início conhecido e com aviso já dado, não manda", () => {
    expect(mensagemAoChamarOperador({ aviso_espera_em: "2026-12-12T13:05:00.000Z" }, null, "")).toBeNull();
  });
});

describe("cliente já cadastrado", () => {
  const agora = new Date("2026-12-12T15:00:00Z");
  const cliente = { empresaId: "e1", nome: "Empresa X", cnpj: "12345678000199", contato: "Ana" };

  test("não pede CNPJ de quem já foi identificado pelo telefone", () => {
    const p = promptAgente({ cliente, agora });
    expect(p).toContain("NÃO peça CNPJ, CPF, razão social nem nome da empresa");
    expect(p).not.toContain("Pergunte o nome da empresa ou o CNPJ");
  });

  test("telefone sem cadastro continua pedindo a empresa ou o CNPJ", () => {
    expect(promptAgente({ cliente: null, agora })).toContain("Peça o CNPJ da empresa e use identificar_por_cnpj");
  });

  test("histórico entra no prompt quando existe", () => {
    const p = promptAgente({ cliente: { ...cliente, historico: "3 solicitações nos últimos 30 dias." }, agora });
    expect(p).toContain("Histórico de solicitações deste cliente: 3 solicitações");
  });
});

describe("resumo do histórico de solicitações (30 dias)", () => {
  const agora = new Date("2026-12-12T15:00:00Z");

  test("sem chamados nos últimos 30 dias, não há resumo", () => {
    expect(resumoHistorico([], agora)).toBeNull();
    expect(resumoHistorico([{ category: "Manutenção", status: "finalizado", created_at: "2026-11-01T12:00:00Z" }], agora)).toBeNull();
  });

  test("conta, lista os assuntos, os abertos e o último", () => {
    const r = resumoHistorico([
      { category: "Manutenção", status: "finalizado", created_at: "2026-11-20T12:00:00Z" },
      { category: "Manutenção", status: "em_andamento", created_at: "2026-12-01T12:00:00Z" },
      { category: "Relatório", status: "aberto", created_at: "2026-12-10T12:00:00Z" },
      { category: null, status: "finalizado", created_at: "2026-11-25T12:00:00Z" },
      { category: "Instalação", status: "finalizado", created_at: "2026-10-01T12:00:00Z" },
    ], agora)!;
    expect(r).toContain("4 solicitações nos últimos 30 dias");
    expect(r).toContain("mais comuns: Manutenção (2)");
    expect(r).not.toContain("Instalação");
    expect(r).toContain("2 em aberto agora");
    expect(r).toContain("última em 10/12/2026: Relatório");
  });

  test("uma só solicitação fica no singular", () => {
    const r = resumoHistorico([{ category: "Retirada", status: "finalizado", created_at: "2026-12-01T12:00:00Z" }], agora)!;
    expect(r).toContain("1 solicitação nos últimos 30 dias");
    expect(r).toContain("nenhuma em aberto agora");
  });
});

describe("histórico calculado uma vez por atendimento", () => {
  const h = { empresa_id: "e1", texto: "2 solicitações nos últimos 30 dias.", em: "2026-12-12T14:00:00Z" };

  test("reaproveita no mesmo atendimento", () => {
    expect(historicoGuardado({ historico: h }, "e1", "2026-12-12T13:50:00Z")).toBe(h.texto);
  });

  test("reaproveita também quando não havia chamados (null)", () => {
    expect(historicoGuardado({ historico: { ...h, texto: null } }, "e1", "2026-12-12T13:50:00Z")).toBeNull();
  });

  test("calcula de novo em novo atendimento, outra empresa ou sem nada guardado", () => {
    expect(historicoGuardado({ historico: h }, "e1", "2026-12-12T14:30:00Z")).toBeUndefined();
    expect(historicoGuardado({ historico: h }, "e2", "2026-12-12T13:50:00Z")).toBeUndefined();
    expect(historicoGuardado({}, "e1", null)).toBeUndefined();
  });
});
