import { describe, expect, test } from "bun:test";
import {
  agendamentoEmAndamento,
  clienteSemRespostaDesde,
  ehAgradecimento,
  enderecoCompleto,
  equipeEmTeste,
  fechamentoDoCliente,
  perguntaSeERobo,
  pedidoSobreRobo,
  precisaCobrarCliente,
  precisaRetomar,
  variacoesEndereco,
  type MensagemConversa,
} from "./robo-agente";
import { calcularTaxa } from "./robo-agendamento";

// Casos reais de 21/12/2026 (textos resumidos, sem dados de cliente).
const cli = (t: string, em: string): MensagemConversa => ({ from_me: false, text: t, created_at: em } as MensagemConversa);
const equipe = (t: string, em: string): MensagemConversa => ({ from_me: true, text: t, created_at: em, sent_by_user_id: "u1" } as MensagemConversa);
const auto = (t: string, em: string): MensagemConversa => ({ from_me: true, text: t, created_at: em } as MensagemConversa);
const robo = (t: string, em: string): MensagemConversa => ({ from_me: true, is_bot_message: true, text: t, created_at: em } as MensagemConversa);

describe("taxa de deslocamento fora da região de BH", () => {
  const cfg = { raioKm: 30, valorKm: 3, idaVolta: false };
  test("Serra (ES), 534 km: sem valor", () => {
    expect(calcularTaxa(534, cfg)).toMatchObject({ cobra: true, valor: null, foraDaRegiao: true });
  });
  test("Divinópolis, 122,5 km: sem valor", () => {
    expect(calcularTaxa(122.5, cfg).valor).toBeNull();
  });
  test("Grande BH continua com valor", () => {
    expect(calcularTaxa(31.7, cfg)).toMatchObject({ cobra: true, valor: 95.1 });
    expect(calcularTaxa(20, cfg)).toMatchObject({ cobra: false, valor: 0 });
  });
  test("limite configurável", () => {
    expect(calcularTaxa(100, { ...cfg, limiteValorKm: 150 }).valor).toBe(300);
  });
});

describe("agendamento montando a programação", () => {
  const m = [
    equipe("Me confirma a placa", "2026-12-21T15:00:00Z"),
    auto("✅ Termo de Instalação ACEITO.\nLeandro aceitou o termo #12855", "2026-12-21T15:49:00Z"),
    auto("Só um momento, por favor, que estamos montando sua programação e já te retorno.", "2026-12-21T15:49:05Z"),
    cli("Ok. Fico no aguardo", "2026-12-21T17:00:00Z"),
  ];
  test("reconhece o termo aceito", () => {
    expect(agendamentoEmAndamento(m)).toBe(true);
    expect(agendamentoEmAndamento([cli("Bom dia", "2026-12-21T10:00:00Z")])).toBe(false);
  });
  test("o robô não entra sozinho", () => {
    expect(precisaRetomar(m, {}, false, { minutosEspera: 30 }, new Date("2026-12-21T17:40:00Z"))).toBeNull();
  });
});

describe("teste técnico em andamento", () => {
  const m = [
    equipe("preciso somente que o veiculo esteja ligado, e passe o crachá na leitora", "2026-12-21T11:53:00Z"),
    cli("ok, vou pedir a Líder de turno", "2026-12-21T11:54:00Z"),
    equipe("ok, perfeito", "2026-12-21T11:55:00Z"),
    cli("Ela ligou a caminhonete porém o cracha nao foi identificado", "2026-12-21T12:05:00Z"),
  ];
  const agora = new Date("2026-12-21T12:37:00Z");
  test("reconhece o pedido de teste", () => {
    expect(equipeEmTeste(m, agora)).toBe(true);
    expect(precisaRetomar(m, {}, false, { minutosEspera: 30 }, agora)).toBeNull();
  });
  test("sem teste, entra normalmente", () => {
    const n = [equipe("Bom dia, como posso ajudar?", "2026-12-21T11:50:00Z"), cli("Preciso de 2 rastreadores", "2026-12-21T12:05:00Z")];
    expect(equipeEmTeste(n, agora)).toBe(false);
    expect(precisaRetomar(n, {}, false, { minutosEspera: 30 }, agora)?.regra).toBe("espera");
  });
  test("teste antigo (mais de 3 h) não segura", () => {
    expect(equipeEmTeste(m, new Date("2026-12-21T16:00:00Z"))).toBe(false);
  });
});

describe("endereço completo", () => {
  test("aceita endereços reais de hoje", () => {
    expect(enderecoCompleto("Avenida Portugal 340 ap. 402 / B: Jardim Atlântico- BH")).toBe(true);
    expect(enderecoCompleto("Rua mar Jônico n°95 serra verde Belo Horizonte")).toBe(false); // sem separadores: pede o que falta
    expect(enderecoCompleto("Rua São Paulo, nº 2.472, Bairro Orion, Divinópolis/MG")).toBe(true);
    expect(enderecoCompleto("Rua Jornalista Zoltan Gluek 93 Cidade Industrial - Contagem")).toBe(false);
    expect(enderecoCompleto("R. Jorn. Zoltán Gluek, 93 - Cidade Industrial, Contagem - MG, 32210-090")).toBe(true);
    expect(enderecoCompleto("Mg 30 4003 Santa Rita")).toBe(false);
  });
  test("versões para o mapa tiram o complemento e somam o estado", () => {
    const v = variacoesEndereco("Avenida Portugal 340 ap. 402 / B: Jardim Atlântico- BH");
    expect(v[0]).toBe("Avenida Portugal 340 ap. 402 / B: Jardim Atlântico- BH");
    expect(v.some((x) => !/ap\.?\s*402/i.test(x) && /Jardim Atlântico/.test(x) && /MG, Brasil$/.test(x))).toBe(true);
    expect(variacoesEndereco("R. São Paulo, 2472 - São Roque, Divinópolis - MG, 35502-455")).toContain("35502-455, Brasil");
  });
});

describe("pergunta sobre robô x pergunta sobre o equipamento", () => {
  test("pergunta técnica com 'máquina' não é sobre robô", () => {
    expect(perguntaSeERobo("O que você acha que está acontecendo? É o aparelho, a alimentação da máquina, o que seria?")).toBe(false);
    expect(perguntaSeERobo("o rastreador da máquina não tá funcionando?")).toBe(false);
  });
  test("continua reconhecendo quem pergunta se é robô", () => {
    expect(perguntaSeERobo("é robô?")).toBe(true);
    expect(perguntaSeERobo("to falando com uma máquina?")).toBe(true);
    expect(perguntaSeERobo("isso é resposta automática?")).toBe(true);
    expect(perguntaSeERobo("é um bot?")).toBe(true);
  });
  test("na conversa, não oferece atendente", () => {
    const m = [robo("Me confirme o endereço", "2026-12-21T14:10:00Z"), cli("O que você acha que está acontecendo? É o aparelho, a alimentação da máquina?", "2026-12-21T14:10:30Z")];
    expect(pedidoSobreRobo(m)).toBeNull();
  });
});

describe("encerramento do cliente", () => {
  test("'Somente, obrigada!' depois de 'Algo mais?' fecha a conversa", () => {
    const m = [equipe("ótimo! Reagendei.\nAlgo mais que possa ajudar?", "2026-12-21T13:25:00Z"), cli("Somente, obrigada!", "2026-12-21T13:26:00Z")];
    expect(fechamentoDoCliente(m)).toBe("agradeceu");
    expect(clienteSemRespostaDesde(m)).toBeNull();
  });
  test("'Não, mas preciso do boleto' depois de 'Algo mais?' não fecha", () => {
    const m = [equipe("Ajudo em algo mais?", "2026-12-21T13:25:00Z"), cli("Não, mas preciso do boleto", "2026-12-21T13:26:00Z")];
    expect(fechamentoDoCliente(m)).toBeNull();
  });
  test("pergunta comum continua esperando resposta", () => {
    const m = [equipe("Qual a placa?", "2026-12-21T13:25:00Z"), cli("ok", "2026-12-21T13:26:00Z")];
    expect(fechamentoDoCliente(m)).toBeNull();
  });
  test("votos de fim de ano com agradecimento", () => {
    expect(ehAgradecimento("Bom dia, Daryanne!\nCombinado!\nUm Feliz Natal e próspero Ano Novo pra todos vocês também!!!🙏🏻\nMuito obrigada!!!")).toBe(true);
    expect(ehAgradecimento("Feliz Natal, obrigado! Mas quando vem o técnico da placa ABC?")).toBe(false);
  });
});

describe("cobrança ignora a mensagem automática de inatividade", () => {
  const INAT = "Estou finalizando outro atendimento e já te atualizo por aqui, tudo bem?";
  const m = [cli("Aceito.", "2026-12-21T16:35:00Z"), robo(INAT, "2026-12-21T16:35:05Z")];
  const agora = new Date("2026-12-21T16:46:00Z");
  test("sem a lista, cobraria (comportamento de hoje)", () => {
    expect(precisaCobrarCliente(m, {}, 10, agora)).toBe("2026-12-21T16:35:05Z");
  });
  test("com a lista, não cobra", () => {
    expect(precisaCobrarCliente(m, {}, 10, agora, [INAT])).toBeNull();
  });
});
