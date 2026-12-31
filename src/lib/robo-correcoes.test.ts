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
  test("sem a lista, também não cobra (o 'tudo bem?' é de cortesia, 22/12)", () => {
    expect(precisaCobrarCliente(m, {}, 10, agora)).toBeNull();
  });
  test("com a lista, não cobra", () => {
    expect(precisaCobrarCliente(m, {}, 10, agora, [INAT])).toBeNull();
  });
});

// ---------- 22/12: cobrança, endereço por bairro/link do Maps, "é robô?" ----------
import { bairroECidade, coordenadasDoLinkMaps, linkMaps, lugarDoLinkMaps, perguntaDeVerdade } from "./robo-agente";

describe("cobrança só depois de pergunta de verdade", () => {
  test("aviso com 'tudo bem?' no fim não é pergunta", () => {
    expect(perguntaDeVerdade("Estou finalizando outro atendimento e já te atualizo por aqui, tudo bem?")).toBe(false);
    expect(perguntaDeVerdade("_*Paulo*_\nSó um minutinho, já estou analisando sua situação e te atualizo.")).toBe(false);
    expect(perguntaDeVerdade("Já passei para o agendamento, ok?")).toBe(false);
  });
  test("pergunta de verdade continua", () => {
    expect(perguntaDeVerdade("_*Andreia*_\nCerto,\nMe confirme por favor, qual serviço você precisa: instalação, manutenção ou retirada?")).toBe(true);
    expect(perguntaDeVerdade("Tudo bem? Qual a placa do veículo?")).toBe(true);
    expect(perguntaDeVerdade("Me informe a placa do veículo, por favor.")).toBe(false);
  });
  test("sem a lista de inatividade, o aviso também não gera cobrança", () => {
    const m = [cli("Aceito.", "2026-12-21T16:35:00Z"), robo("Estou finalizando outro atendimento e já te atualizo por aqui, tudo bem?", "2026-12-21T16:35:05Z")];
    expect(precisaCobrarCliente(m, {}, 10, new Date("2026-12-21T16:46:00Z"))).toBeNull();
  });
});

describe("endereço: bairro e cidade", () => {
  test("casos de 21/12", () => {
    expect(bairroECidade("Rua mar Jônico n°95 serra verde Belo Horizonte")).toBe("serra verde Belo Horizonte, MG, Brasil");
    expect(bairroECidade("Rua Mar Jônico, 95, Serra Verde, Belo Horizonte, MG")).toBe("Serra Verde, Belo Horizonte, MG, Brasil");
    expect(bairroECidade("R. Jornalista Zoltan Gluek, 93 - Cidade Industrial, Contagem - MG")).toBe("Cidade Industrial, Contagem, MG, Brasil");
    expect(bairroECidade("Av. Brasil, 1853, Novo Horizonte, Serra - ES, CEP 29163-165")).toBe("Novo Horizonte, Serra, ES, Brasil");
    expect(bairroECidade("Avenida Portugal 340 ap. 402 / B: Jardim Atlântico- BH")).toBe("Jardim Atlântico, BH, MG, Brasil");
  });
  test("versões trazem bairro e cidade e não quebram CEP nem rodovia", () => {
    const v = variacoesEndereco("Av da Industrias, 1295, Vila Olga, Santa Luzia, MG, CEP 33040-130");
    expect(v).toContain("Av da Industrias, 1295, Vila Olga, Santa Luzia, MG");
    expect(v).toContain("Vila Olga, Santa Luzia, MG, Brasil");
    expect(variacoesEndereco("MG-30, 4003, Santa Rita, Nova Lima, MG")).toContain("MG-30, 4003, Santa Rita, Nova Lima, MG");
  });
});

describe("link do Google Maps", () => {
  test("acha o link no texto", () => {
    expect(linkMaps("Olha se agora consegue https://maps.app.goo.gl/vY2wdFawpmPri8hX6 obrigado")).toBe("https://maps.app.goo.gl/vY2wdFawpmPri8hX6");
    expect(linkMaps(" https://maps.app.goo.gl/DJA8xUutcRJN3GSa7?g_st=iw")).toBe("https://maps.app.goo.gl/DJA8xUutcRJN3GSa7?g_st=iw");
    expect(linkMaps("Rua A, 10, Centro")).toBeNull();
  });
  test("lê as coordenadas dos formatos do Google", () => {
    expect(coordenadasDoLinkMaps("https://www.google.com/maps/place/Oficina/@-19.9601,-43.9301,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-19.9612!4d-43.9288")).toEqual({ lat: -19.9612, lng: -43.9288 });
    expect(coordenadasDoLinkMaps("https://www.google.com/maps/@-19.95,-44.03,15z")).toEqual({ lat: -19.95, lng: -44.03 });
    expect(coordenadasDoLinkMaps("https://maps.google.com/?q=-19.8312,-43.9512")).toEqual({ lat: -19.8312, lng: -43.9512 });
    expect(coordenadasDoLinkMaps("https://consent.google.com/m?continue=https://www.google.com/maps/search/-19.85,%2B-43.99%3Fentry%3Dtts")).toEqual({ lat: -19.85, lng: -43.99 });
    expect(coordenadasDoLinkMaps("https://maps.app.goo.gl/vY2wdFawpmPri8hX6")).toBeNull();
  });
  test("nome do lugar quando não há coordenadas", () => {
    expect(lugarDoLinkMaps("https://www.google.com/maps/place/Oficina+do+Kledin,+Nova+Lima+-+MG/data=!4m2")).toBe("Oficina do Kledin, Nova Lima - MG");
  });
});

describe("'é robô?' só quando perguntam de quem responde", () => {
  test("não dispara com robô/bot de outro assunto", () => {
    for (const t of ["o robô de vocês mandou mensagem errada?", "Vocês têm robô pra avisar o motorista?", "o bot do sistema travou?", "a máquina tá sem sinal, é o aparelho?"])
      expect(perguntaSeERobo(t)).toBe(false);
  });
  test("continua reconhecendo", () => {
    for (const t of ["robô?", "É bot?", "quem tá respondendo é um robô?", "é o robô que tá respondendo?", "vocês são robô?"])
      expect(perguntaSeERobo(t)).toBe(true);
  });
});

// ---------- 22/12: cliente reconhecido pelos chamados ----------
import { empresaDosChamados, variacoesTelefone } from "./robo-agente";

describe("empresa pelos chamados do telefone", () => {
  test("Fóssil Limpeza: dois chamados da mesma empresa", () => {
    expect(empresaDosChamados([
      { company_id: "fossil", contact_name: "Talita l Fossil Limpeza", created_at: "2026-12-21T10:00:00Z" },
      { company_id: "fossil", contact_name: "Talita l Fossil Limpeza", created_at: "2026-12-16T10:00:00Z" },
    ])).toEqual({ empresaId: "fossil", contato: "Talita" });
  });
  test("empresas diferentes (técnico, parceiro): não escolhe", () => {
    expect(empresaDosChamados([{ company_id: "a" }, { company_id: "b" }])).toBeNull();
    expect(empresaDosChamados([])).toBeNull();
    expect(empresaDosChamados([{ company_id: null }])).toBeNull();
  });
  test("o telefone gravado no chamado bate com as variações buscadas", () => {
    expect(variacoesTelefone("5531994920703")).toContain("5531994920703");
  });
});

// Agendamento, casos de 22/12.
import { FERRAMENTAS_AGENDAMENTO, conferirLocalDaVisita, pendenciasDaFicha as fichaPend, promptAgendamento, proximoHorarioLivre } from "./robo-agendamento";

describe("agendamento 22/12: duas opções de horário (Cofermon)", () => {
  const agora = new Date("2026-12-22T14:53:00Z");
  const ficha = {
    servico: "manutencao",
    endereco: "Rua Aquiles de Almeida, 100, Casa Grande, São Joaquim de Bicas - MG",
    opcoes: [{ data: "2026-12-23", horario: "8h às 11h" }, { data: "2026-12-28", horario: "manhã" }],
    placas: ["OMH9353", "SHD9J31"],
    contato_nome: "Ronaldo",
    contato_telefone: "11940084378",
    aceite_taxa: true,
  };
  const taxa = { distanciaIdaKm: 55.9, cobra: true, kmCobrados: 55.9, valor: 139.8 };
  test("2 opções completam a ficha", () => {
    expect(fichaPend(ficha, taxa, agora)).toEqual([]);
  });
  test("1 opção ainda falta", () => {
    expect(fichaPend({ ...ficha, opcoes: ficha.opcoes.slice(0, 1) }, taxa, agora)).toEqual(["2 opções de dia e horário a partir de hoje (há 1)"]);
  });
  test("o prompt pede 2 opções e não uma terceira", () => {
    const t = promptAgendamento({ modoAgendamento: true, cfg: { raioKm: 30, valorKm: 2.5, idaVolta: false }, hoje: "2026-12-22" });
    expect(t).toContain("2 opções de dia e horário");
    expect(t).not.toContain("3 opções");
    expect(t).toContain("não peça uma terceira");
  });
});

describe("agendamento 22/12: endereço da visita antes da taxa", () => {
  test("sem confirmar que é o local da visita, não calcula", () => {
    expect(conferirLocalDaVisita({ endereco: "Avenida Jorge Sachs, 1075" })).toContain("onde o veículo vai estar");
    expect(conferirLocalDaVisita({ endereco: "Avenida Jorge Sachs, 1075", local_da_visita: false })).not.toBeNull();
    expect(conferirLocalDaVisita({ endereco: "Rua Aquiles de Almeida, 100", local_da_visita: true })).toBeNull();
  });
  test("a ferramenta exige o campo e o prompt manda perguntar", () => {
    const f = FERRAMENTAS_AGENDAMENTO.find((x) => x.name === "calcular_deslocamento") as any;
    expect(f.input_schema.required).toContain("local_da_visita");
    const t = promptAgendamento({ modoAgendamento: false, cfg: { raioKm: 30, valorKm: 2.5, idaVolta: false }, hoje: "2026-12-22" });
    expect(t).toContain("entrega de cartão");
  });
});

describe("agendamento 22/12: horário de hoje que já passou", () => {
  test("terça 9h24: oferece hoje a partir das 11h", () => {
    expect(proximoHorarioLivre(new Date("2026-12-22T12:24:00Z"))).toBe("hoje a partir das 11h");
  });
  test("antes das 8h: hoje a partir das 8h", () => {
    expect(proximoHorarioLivre(new Date("2026-12-22T09:30:00Z"))).toBe("hoje a partir das 8h");
  });
  test("terça 16h30: amanhã às 8h", () => {
    expect(proximoHorarioLivre(new Date("2026-12-22T19:30:00Z"))).toBe("amanhã (23/12) a partir das 8h");
  });
  test("sexta à tarde: segunda", () => {
    expect(proximoHorarioLivre(new Date("2026-12-25T20:00:00Z"))).toBe("segunda (28/12) a partir das 8h");
  });
  test("o prompt não deixa citar a hora atual", () => {
    const t = promptAgendamento({ modoAgendamento: false, cfg: { raioKm: 30, valorKm: 2.5, idaVolta: false }, hoje: "2026-12-22", proximoHorario: "hoje a partir das 11h" });
    expect(t).toContain('não diga a hora atual nem que "já passou"');
    expect(t).toContain("hoje a partir das 11h");
  });
});

// Robô mais assertivo, casos de 21 a 23/12.
import { boletosDoGsystem, cnpjDoTexto, cnpjValido, FERRAMENTAS_AGENTE as FERR, FERRAMENTAS_SO_PELO_TELEFONE, mensagemAutomatica, promptAgente as pAg } from "./robo-agente";

describe("23/12: cliente identificado pelo CNPJ", () => {
  test("lê o CNPJ do jeito que o cliente escreve", () => {
    expect(cnpjDoTexto("11.300.101 0001 02")).toBe("11300101000102"); // com espaços, como a Fóssil mandou
    expect(cnpjDoTexto("11.300.101/0001-03")).toBeNull(); // dígito verificador errado não passa
    expect(cnpjDoTexto("cnpj 05.863.009/0001-40 Synergia Consultoria")).toBe("05863009000140");
    expect(cnpjDoTexto("05863009000140")).toBe("05863009000140");
    expect(cnpjValido("11111111111111")).toBe(false);
  });
  test("ferramenta existe e posição/placas ficam com a equipe", () => {
    expect(FERR.some((f) => f.name === "identificar_por_cnpj")).toBe(true);
    expect(FERRAMENTAS_SO_PELO_TELEFONE.has("situacao_do_veiculo")).toBe(true);
    expect(FERRAMENTAS_SO_PELO_TELEFONE.has("faturas_em_aberto")).toBe(false);
    expect(FERRAMENTAS_SO_PELO_TELEFONE.has("chamados_abertos")).toBe(false);
  });
  test("prompt sem cadastro manda usar o CNPJ", () => {
    const t = pAg({ padraoEscrita: "", instrucoes: "", cliente: null, nomeContato: null, exemplos: [], orientacao: null, agora: new Date("2026-12-23T15:00:00Z") } as any);
    expect(t).toContain("identificar_por_cnpj");
  });
});

describe("23/12: boleto pelo GSystem", () => {
  test("lê BarCode, Pix e PixUrl", () => {
    const b = boletosDoGsystem({ Faturas: [{ Vencimento: "21/12/2026", Valor: 255.06, BarCode: "40192.02631 35000.000006", Pix: "000201abc", PixUrl: "https://link.gsystem.com.br/x" }] });
    expect(b).toEqual([{ vencimento: "21/12/2026", valor: 255.06, linha_digitavel: "40192.02631 35000.000006", pix_copia_e_cola: "000201abc", link: "https://link.gsystem.com.br/x" }]);
  });
  test("ignora paga e lista vazia", () => {
    expect(boletosDoGsystem({ Faturas: [{ Valor: 10, Status: "Pago" }] })).toEqual([]);
    expect(boletosDoGsystem({ Faturas: [] })).toEqual([]);
    expect(boletosDoGsystem(null)).toEqual([]);
  });
  test("prompt: robô manda o boleto e passa a nota fiscal ao Financeiro", () => {
    const t = pAg({ padraoEscrita: "", instrucoes: "", cliente: { empresaId: "x", nome: "Empresa", cnpj: "1", contato: null }, nomeContato: null, exemplos: [], orientacao: null, agora: new Date() } as any);
    expect(t).toContain("Pix copia e cola");
    expect(t).toContain("Nota fiscal");
    expect(t).toContain("Comprovante de pagamento");
  });
});

describe("23/12: mensagem automática de outro sistema", () => {
  test("Intelbras e Zenet ficam sem resposta", () => {
    expect(mensagemAutomatica("Obrigado pelo seu contato e até breve! Informamos que nossa equipe estará ausente nos dias 24/12/26 e 25/12/26")).toBe(true);
    expect(mensagemAutomatica("ZENET TECNOLOGIA agradece seu contato. Atenção! Para agilizar seu atendimento, registre seu chamado em nosso portal")).toBe(true);
  });
  test("cliente de verdade não", () => {
    expect(mensagemAutomatica("Vamos entrar de recesso dia 24, o técnico pode vir dia 5?")).toBe(false);
    expect(mensagemAutomatica("Preciso da segunda via do boleto, por favor")).toBe(false);
  });
});

// 23/12: acima do raio sem taxa (30 km) o robô não informa valor e passa para o Agendamento.
import { calcularTaxa as taxa30, promptAgendamento as pAg30 } from "./robo-agendamento";

describe("23/12: taxa acima de 30 km fica com o Agendamento", () => {
  const cfg = { raioKm: 30, valorKm: 2.5, idaVolta: false, informaValor: false };
  test("até 30 km: sem taxa", () => {
    expect(taxa30(28, cfg)).toEqual({ distanciaIdaKm: 28, cobra: false, kmCobrados: 0, valor: 0 });
  });
  test("acima de 30 km: sem valor, vai para o Agendamento", () => {
    expect(taxa30(45, cfg)).toMatchObject({ cobra: true, valor: null, foraDaRegiao: true });
    expect(taxa30(55.9, cfg).valor).toBeNull();
  });
  test("sem o campo, o cálculo antigo continua", () => {
    expect(taxa30(45, { raioKm: 30, valorKm: 2.5, idaVolta: false }).valor).toBe(112.5);
  });
  test("prompt: acima de 30 km não fala valor", () => {
    const t = pAg30({ modoAgendamento: true, cfg, hoje: "2026-12-23" });
    expect(t).toContain("Acima de 30 km, NÃO fale de taxa");
    expect(t).not.toContain("informe o valor que a ferramenta devolver");
  });
});

describe("23/12 (28/12): nota fiscal — o robô envia; sem nota, vai direto para o Financeiro", () => {
  test("prompt manda enviar pelo GSystem e, sem nota, não avisa o cliente", () => {
    const t = pAg({ padraoEscrita: "", instrucoes: "", cliente: { empresaId: "x", nome: "Empresa", cnpj: "1", contato: null }, nomeContato: null, exemplos: [], orientacao: null, agora: new Date() } as any);
    expect(t).toContain("enviar_nota_fiscal");
    expect(t).toContain("Não responda nada ao cliente sobre a nota");
    expect(t).not.toContain("o financeiro vai enviar a nota por aqui");
  });
});

// 23/12: aprendizado por empresa, conversas internas de fora e o robô encerrando o que resolveu.
import { conversaInterna, nomeDaEmpresa } from "./bot-aprendizado";
import { roboPodeEncerrar } from "./robo-agente";

describe("23/12: aprendizado separado por empresa", () => {
  test("canal sem empresa é da Online", () => {
    expect(nomeDaEmpresa(null)).toBe("Online");
    expect(nomeDaEmpresa("  ")).toBe("Online");
    expect(nomeDaEmpresa("Seu Instalador")).toBe("Seu Instalador");
  });
  test("conversa com técnico, equipe ou teste de instalação não ensina", () => {
    const internos = new Map([["98765432", "técnico cadastrado"]]);
    expect(conversaInterna({ phone: "5531998765432" }, internos)).toBe("técnico cadastrado");
    expect(conversaInterna({ phone: "5531911112222", teste_instalacao_ativo: true }, internos)).toBe("teste de instalação");
    expect(conversaInterna({ phone: "5531911112222" }, internos)).toBeNull();
  });
});

describe("23/12: o robô encerra o atendimento que resolveu", () => {
  const m = (from_me: boolean, text: string, min: number, bot = false) => ({ from_me, is_bot_message: bot, text, created_at: `2026-12-23T10:${String(min).padStart(2, "0")}:00Z` });
  const conversa = [m(false, "Me manda o boleto", 0), m(true, "Segue o boleto. Posso te ajudar em algo mais?", 1, true), m(false, "Não, obrigado", 2)];
  test("robô perguntou algo mais e o cliente disse que não", () => {
    expect(roboPodeEncerrar(conversa, {}, false)).toBe(true);
  });
  test("não encerra se a conversa passou para a equipe", () => {
    expect(roboPodeEncerrar(conversa, { chamou_operador: true }, false)).toBe(false);
    expect(roboPodeEncerrar(conversa, {}, true)).toBe(false);
  });
  test("não encerra se quem perguntou foi um operador", () => {
    const humano = [conversa[0], { ...conversa[1], is_bot_message: false }, conversa[2]];
    expect(roboPodeEncerrar(humano, {}, false)).toBe(false);
  });
  test("não encerra se o cliente trouxe outro pedido", () => {
    expect(roboPodeEncerrar([...conversa.slice(0, 2), m(false, "Não, mas preciso da nota fiscal também", 2)], {}, false)).toBe(false);
  });
  test("não encerra sem a pergunta de encerramento", () => {
    expect(roboPodeEncerrar([conversa[0], m(true, "Segue o boleto.", 1, true), m(false, "Obrigado", 2)], {}, false)).toBe(false);
  });
});

import { COBRANCA_TEXTO as C1, COBRANCA_TEXTO_2 as C2, INATIVIDADE_ROBO_TEXTO as INAT, proximoPassoSemResposta as passo } from "./robo-agente";

describe("23/12: cliente que parou de responder", () => {
  const t0 = Date.parse("2026-12-23T10:00:00Z");
  const em = (min: number) => new Date(t0 + min * 60_000).toISOString();
  const robo = (text: string, min: number) => ({ from_me: true, is_bot_message: true, text, created_at: em(min) });
  const base = [{ from_me: false, text: "Me manda o boleto", created_at: em(-1) }, robo("Qual o CNPJ da empresa?", 0)];
  test("cobrança 1 depois de 10 minutos", () => {
    expect(passo(base, {}, 10, new Date(t0 + 9 * 60_000))).toBeNull();
    expect(passo(base, {}, 10, new Date(t0 + 10 * 60_000))).toMatchObject({ passo: "cobrar", texto: C1, cobrancas: 1 });
  });
  test("cobrança 2, aviso de inatividade e encerramento, a cada 10 minutos", () => {
    const e1 = { cobrou_de: em(0), cobrancas: 1 };
    expect(passo([...base, robo(C1, 10)], e1, 10, new Date(t0 + 20 * 60_000))).toMatchObject({ passo: "cobrar", texto: C2, cobrancas: 2 });
    const e2 = { cobrou_de: em(0), cobrancas: 2 };
    expect(passo([...base, robo(C1, 10), robo(C2, 20)], e2, 10, new Date(t0 + 30 * 60_000))).toMatchObject({ passo: "inatividade", texto: INAT });
    expect(passo([...base, robo(C1, 10), robo(C2, 20), robo(INAT, 30)], e2, 10, new Date(t0 + 40 * 60_000))).toMatchObject({ passo: "encerrar" });
  });
  test("resposta do cliente interrompe; conversa com a equipe não entra", () => {
    expect(passo([...base, robo(C1, 10), { from_me: false, text: "12.345.678/0001-90", created_at: em(12) }], { cobrou_de: em(0), cobrancas: 1 }, 10, new Date(t0 + 30 * 60_000))).toBeNull();
    expect(passo(base, { chamou_operador: true }, 10, new Date(t0 + 10 * 60_000))).toBeNull();
    expect(passo(base, { pausado: true }, 10, new Date(t0 + 10 * 60_000))).toBeNull();
    expect(passo([...base, { from_me: true, is_bot_message: false, text: "Oi, sou a Andreia", created_at: em(5) }], {}, 10, new Date(t0 + 20 * 60_000))).toBeNull();
  });
});

import { faturasVazias, respostaSemBoleto, trocarPorSemBoleto } from "./robo-agente";

describe("31/12: pediu boleto e não há nada em aberto", () => {
  test("texto ao cliente", () => {
    expect(respostaSemBoleto("Rafael Costa")).toBe("Rafael, conferi aqui e não há nenhum boleto em aberto no seu cadastro.\nPosso te ajudar em algo mais?");
    expect(respostaSemBoleto("Jeane l Synergia")).toBe("Jeane, conferi aqui e não há nenhum boleto em aberto no seu cadastro.\nPosso te ajudar em algo mais?");
    expect(respostaSemBoleto(null)).toBe("Conferi aqui e não há nenhum boleto em aberto no seu cadastro.\nPosso te ajudar em algo mais?");
    expect(respostaSemBoleto("5531999998888")).toMatch(/^Conferi aqui/);
  });
  test("só lista vazia do GSystem conta", () => {
    expect(faturasVazias({ faturas: [], fonte: "GSystem" })).toBe(true);
    expect(faturasVazias({ faturas: [{ valor: 10 }], fonte: "GSystem" })).toBe(false);
    expect(faturasVazias({ erro: "Empresa sem CNPJ cadastrado." })).toBe(false);
    expect(faturasVazias({ faturas: [] })).toBe(false); // consulta local, depois de falha no GSystem
  });
  test("troca a chamada da equipe só quando o motivo é boleto", () => {
    const d = (motivo: string) => ({ acao: "chamar_operador", motivo, resumo: "" });
    expect(trocarPorSemBoleto(d("Cliente não consegue pagar os boletos em aberto"), true)).toBe(true);
    expect(trocarPorSemBoleto(d("Cliente não consegue pagar os boletos em aberto"), false)).toBe(false);
    expect(trocarPorSemBoleto(d("Pede prorrogação do boleto"), true)).toBe(false);
    expect(trocarPorSemBoleto(d("Veículo sem comunicar"), true)).toBe(false);
    expect(trocarPorSemBoleto({ acao: "responder" }, true)).toBe(false);
  });
});
