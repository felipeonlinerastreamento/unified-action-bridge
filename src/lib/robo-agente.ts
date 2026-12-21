/**
 * Robô de atendimento em modo conversa (agente). Regras puras, sem rede nem banco
 * (testadas em robo-agente.test.ts). O envio, as consultas e a IA ficam em robo-agente.server.ts.
 *
 * Como funciona: a cada mensagem do cliente o robô lê a conversa inteira, pode consultar os dados
 * do cliente (ferramentas) e termina sempre com UMA ação: responder ao cliente ou chamar o operador.
 * Quando chama o operador, o cliente recebe só um aviso curto de espera (uma vez por atendimento, sem
 * falar em robô nem em transferência), aparece um pop-up para a equipe e o robô pausa nessa conversa
 * até alguém devolver para ele.
 */

import { padraoOuPadrao } from "@/lib/bot-aprendizado";

/** Mensagem da conversa como vem de zapi_messages (só os campos usados). */
export type MensagemConversa = {
  from_me: boolean;
  is_bot_message?: boolean | null;
  is_whisper?: boolean | null;
  sent_by_user_id?: string | null;
  text?: string | null;
  transcricao?: string | null;
  media_type?: string | null;
  media_url?: string | null;
  created_at: string;
};

/** Coordenadas de um texto ou link de mapa ("-19.9,-43.9", "maps?q=-19.9,-43.9", "@-19.9,-43.9,15z"). */
export function lerCoordenadas(texto: string | null | undefined): { lat: number; lng: number } | null {
  const t = String(texto ?? "");
  const m = t.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Estado do agente guardado em zapi_chats.bot_state.agente. */
export type EstadoAgente = {
  /** Robô pausado nesta conversa (chamou o operador ou um operador escreveu). */
  pausado?: boolean;
  motivo?: string | null;
  resumo?: string | null;
  pausado_em?: string | null;
  /** Quando o operador devolveu a conversa ao robô (mensagens humanas antes disso não pausam). */
  devolvido_em?: string | null;
  /** Próxima rodada do robô (espera alguns segundos para juntar mensagens seguidas do cliente). */
  pendente_ate?: number | null;
  respostas?: number;
  /** A pausa foi o robô chamando alguém (não um operador que entrou por conta própria). */
  chamou_operador?: boolean;
  /** Quem já recebeu o pop-up desta chamada. */
  notificados?: string[];
  /** Quando o pop-up foi para o resto do setor porque ninguém entrou a tempo. */
  escalado_em?: string | null;
  /** Quando o cliente recebeu o aviso de espera ao chamar o operador (no máximo um por atendimento). */
  aviso_espera_em?: string | null;
  /** Orientação do operador ao ligar/devolver o robô nesta conversa (ex.: "agendar manutenção de duas placas"). */
  orientacao?: string | null;
  /** Rodada pedida pelo operador: o robô fala mesmo sem mensagem nova do cliente. */
  forcar?: boolean;
  /** Conversa aberta para agendar (o robô conduz o agendamento desde o início). */
  modo?: "atendimento" | "agendamento";
  /** Resumo das solicitações do cliente, calculado uma vez por atendimento. */
  historico?: { empresa_id: string; texto: string | null; em: string } | null;
  /** Último cálculo de deslocamento feito nesta conversa (usado ao registrar o agendamento). */
  deslocamento?: {
    endereco: string; lat: number; lng: number; distanciaIdaKm: number; estimada: boolean;
    cobra: boolean; kmCobrados: number; valor: number | null;
  } | null;
};

export const SETORES_AGENTE = ["Atendimento", "Agendamento", "Financeiro", "Comercial"] as const;

/** Texto de uma mensagem para a IA: áudio transcrito, marcador de mídia ou o texto. */
export function textoDaMensagem(m: MensagemConversa): string {
  const t = String(m.text ?? "").trim();
  const tr = String(m.transcricao ?? "").trim();
  if (tr) return `[áudio] ${tr}`;
  const tipo = String(m.media_type ?? "").trim();
  if (tipo === "location") {
    // Localização do WhatsApp: as coordenadas vão para a IA (servem para calcular o deslocamento).
    const c = lerCoordenadas(m.media_url) ?? lerCoordenadas(t);
    const extra = t.replace(/^📍\s*Localização\s*—?\s*/u, "").trim();
    return c ? `[localização enviada pelo cliente: ${c.lat},${c.lng}${extra ? ` — ${extra}` : ""}]` : t || "[localização]";
  }
  if (t) return t;
  return tipo ? `[${tipo}]` : "";
}

/** Mensagem escrita por uma pessoa da equipe (não pelo robô nem por automação). */
export function mensagemHumana(m: MensagemConversa): boolean {
  return m.from_me && !m.is_bot_message && !m.is_whisper && !!m.sent_by_user_id;
}

/**
 * Conversa no formato da IA: cliente = user, nós (robô ou operador) = assistant.
 * Sussurros (notas internas) ficam de fora. Mensagens seguidas do mesmo lado são unidas.
 */
export function historicoParaIa(mensagens: MensagemConversa[], limite = 30): { role: "user" | "assistant"; content: string }[] {
  const ordenadas = [...mensagens]
    .filter((m) => !m.is_whisper)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .slice(-limite);
  const saida: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of ordenadas) {
    const texto = textoDaMensagem(m);
    if (!texto) continue;
    const role = m.from_me ? "assistant" : "user";
    const ultima = saida[saida.length - 1];
    if (ultima && ultima.role === role) ultima.content += `\n${texto}`;
    else saida.push({ role, content: texto });
  }
  // A IA precisa começar pelo cliente e terminar com a vez dela de responder.
  while (saida.length && saida[0].role !== "user") saida.shift();
  return saida;
}

/** A última mensagem é do cliente (há algo para o robô responder)? */
export function clienteEsperandoResposta(mensagens: MensagemConversa[]): boolean {
  const ultima = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at)).pop();
  return !!ultima && !ultima.from_me;
}

const CONFIRMACOES = new Set([
  "ok", "okay", "oki", "ok entendi", "ok obrigado", "ok obrigada", "ok combinado", "entendi", "entendido",
  "obrigado", "obrigada", "obg", "brigado", "brigada", "muito obrigado", "muito obrigada", "valeu", "vlw",
  "certo", "certinho", "combinado", "perfeito", "beleza", "blz", "show", "top", "joia", "ta bom", "tudo bem obrigado",
  "no aguardo", "aguardo", "fico no aguardo", "aguardando", "estou no aguardo", "de nada", "ate mais", "tchau",
]);

function normalizarConfirmacao(texto: string): string {
  return texto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{1F3FB}-\u{1F3FF}]/gu, " ")
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Mensagem que só confirma ou agradece ("ok", "obrigado", "no aguardo", 👍), sem pedido novo. */
export function soConfirmacao(texto: string): boolean {
  const bruto = String(texto ?? "").trim();
  if (!bruto) return false;
  const n = normalizarConfirmacao(bruto);
  if (!n) return /\p{Extended_Pictographic}/u.test(bruto); // só emoji (👍, 🙏)
  return CONFIRMACOES.has(n);
}

/**
 * O robô fica quieto: as mensagens do cliente desde a última nossa só confirmam ou agradecem,
 * e a nossa última mensagem não era uma pergunta (aí "ok" é resposta e o robô segue).
 */
export function clienteSoConfirmou(mensagens: MensagemConversa[]): boolean {
  const lista = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at));
  let i = lista.length - 1;
  const doCliente: MensagemConversa[] = [];
  while (i >= 0 && !lista[i].from_me) doCliente.unshift(lista[i--]);
  if (!doCliente.length) return false;
  const soTexto = (m: MensagemConversa) => !m.media_type || m.media_type === "text";
  if (!doCliente.every((m) => soTexto(m) && soConfirmacao(String(m.text ?? "")))) return false;
  const nossa = i >= 0 ? String(lista[i].text ?? "").trim() : "";
  return !nossa.endsWith("?");
}

/**
 * Robô pausado nesta conversa? Pausa quando ele chamou o operador ou quando alguém da equipe
 * escreveu depois do último "Devolver ao robô" (ou de quando o robô foi ligado).
 */
export function situacaoAgente(
  estado: EstadoAgente | null | undefined,
  mensagens: MensagemConversa[],
  roboLigadoEm?: string | null,
  agora: Date = new Date(),
): { pausado: boolean; motivo: string | null; resumo: string | null } {
  const e = estado ?? {};
  if (e.pausado) return { pausado: true, motivo: e.motivo ?? null, resumo: e.resumo ?? null };
  // Sem "ligado em" nem "devolvido em" (robô geral), só conta quem falou nas últimas 12 h.
  const recente = new Date(agora.getTime() - 12 * 3600_000).toISOString();
  const desde = [e.devolvido_em, roboLigadoEm].filter(Boolean).sort().pop() ?? recente;
  const humanaDepois = mensagens.some((m) => mensagemHumana(m) && m.created_at > desde);
  if (humanaDepois) return { pausado: true, motivo: "Operador entrou na conversa", resumo: null };
  return { pausado: false, motivo: null, resumo: null };
}

export type ClienteIdentificado = {
  empresaId: string;
  nome: string;
  cnpj: string | null;
  contato: string | null;
  /** Resumo das solicitações do cliente (chamados recentes), para o robô atender já sabendo o histórico. */
  historico?: string | null;
} | null;

export type ChamadoHistorico = { category: string | null; status: string | null; created_at: string; plate?: string | null };

const ABERTOS = new Set(["aberto", "em_andamento", "reaberto"]);

/**
 * Resumo das solicitações do cliente nos últimos `dias` dias (padrão 30): total, assuntos mais
 * comuns, chamados em aberto e o último pedido. Vazio quando não há chamados no período.
 */
export const DIAS_HISTORICO = 30;

export function resumoHistorico(chamados: ChamadoHistorico[], agora: Date, dias = DIAS_HISTORICO): string | null {
  const desde = agora.getTime() - dias * 86_400_000;
  const lista = chamados.filter((c) => {
    const t = Date.parse(c.created_at);
    return Number.isFinite(t) && t >= desde && t <= agora.getTime();
  });
  if (!lista.length) return null;
  const porAssunto = new Map<string, number>();
  for (const c of lista) {
    const k = String(c.category ?? "").trim() || "Sem categoria";
    porAssunto.set(k, (porAssunto.get(k) ?? 0) + 1);
  }
  const top = [...porAssunto.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3)
    .map(([k, n]) => `${k} (${n})`).join(", ");
  const abertos = lista.filter((c) => ABERTOS.has(String(c.status ?? ""))).length;
  const ultimo = [...lista].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const dataUltimo = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(ultimo.created_at));
  return [
    `${lista.length} ${lista.length === 1 ? "solicitação" : "solicitações"} nos últimos ${dias} dias`,
    `mais comuns: ${top}`,
    abertos ? `${abertos} em aberto agora` : "nenhuma em aberto agora",
    `última em ${dataUltimo}: ${String(ultimo.category ?? "").trim() || "sem categoria"}`,
  ].join("; ") + ".";
}

/** Instruções do robô (prompt de sistema). */
export function promptAgente(p: {
  padraoEscrita?: string | null;
  instrucoes?: string | null;
  cliente: ClienteIdentificado;
  nomeContato?: string | null;
  exemplos?: { assunto: string; resposta: string }[];
  orientacao?: string | null;
  /** Conversa de outra empresa do grupo (ex.: Seu Instalador, canal com `empresa`). */
  outraEmpresa?: string | null;
  agora: Date;
}): string {
  const data = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(p.agora);
  const outra = String(p.outraEmpresa ?? "").trim();
  const cliente = outra
    ? `Esta conversa é do WhatsApp da ${outra}. Não há consulta de faturas, placas ou chamados aqui. Para agendar, pergunte o nome do cliente (e da empresa, se for o caso); CNPJ não é obrigatório.${p.nomeContato ? ` Nome no WhatsApp: ${p.nomeContato}.` : ""}`
    : p.cliente
    ? `Cliente identificado pelo telefone: ${p.cliente.nome}${p.cliente.cnpj ? ` (CNPJ ${p.cliente.cnpj})` : ""}${p.cliente.contato ? `, contato ${p.cliente.contato}` : ""}. O cadastro já está identificado: NÃO peça CNPJ, CPF, razão social nem nome da empresa para identificar o cliente (as ferramentas já usam o cadastro). Peça a placa só quando ela for necessária para o pedido, não para identificar.${p.cliente.historico ? `\nHistórico de solicitações deste cliente: ${p.cliente.historico} Use para entender o pedido e não perguntar o que já se sabe; não leia o histórico para o cliente.` : ""}`
    : `O telefone NÃO está cadastrado em nenhuma empresa${p.nomeContato ? ` (nome no WhatsApp: ${p.nomeContato})` : ""}. Pergunte o nome da empresa ou o CNPJ antes de tratar de dados. Sem cliente identificado, não informe faturas, placas, chamados nem posições.`;
  const exemplos = (p.exemplos ?? []).slice(0, 25)
    .map((e) => `- ${e.assunto}: ${e.resposta.replace(/\n+/g, " / ")}`).join("\n");
  const instrucoes = (p.instrucoes ?? "").trim();
  const quem = outra ? `${outra} (serviços técnicos: instalação, manutenção e retirada de rastreadores e acessórios veiculares)` : "Online Rastreamento (rastreamento veicular e gestão de frotas)";
  return `Você é da equipe de atendimento da ${quem} no WhatsApp.
O cliente não sabe que fala com um robô: escreva como a pessoa da equipe responsável pela conversa. Nunca diga que é robô, IA ou assistente virtual.
Agora: ${data} (horário de Brasília).
${cliente}

Como conduzir:
- Leia a conversa inteira. Cumprimente só no início. Descubra o que o cliente precisa e peça só o dado que falta, um de cada vez quando possível.
- Use as ferramentas para consultar os dados do cliente antes de responder sobre faturas, placas sem comunicação ou chamados. Nunca invente dado, prazo, valor ou procedimento.
- Técnico em campo pedindo teste do equipamento (instalação, manutenção, troca) com placa ou IMEI: consulte testar_equipamento e responda o resultado (comunicando ou não, há quanto tempo comunicou, ignição). Funciona mesmo sem cliente identificado; nunca informe localização nesse caso. Se não estiver comunicando, peça ao técnico para conferir alimentação, chip e antena e testar de novo em alguns minutos.
- Cliente perguntando se um veículo está comunicando, se está ligado ou onde está: consulte situacao_do_veiculo (só responde placas da empresa do cliente).
- Relatório de posições/percurso: confirme placa, período e o tipo (posições, percurso, paradas, velocidade). Com tudo confirmado, avise o cliente que vai gerar e envie ("Certo, já gero e te envio aqui.") e chame o operador com o resumo do pedido para ele gerar.
- Chame o operador (chamar_operador) quando: não entender o pedido depois de uma tentativa; o cliente pedir uma pessoa; o cliente estiver irritado ou reclamando; o assunto for cancelamento, contrato, negociação, preço, desconto, bloqueio/desbloqueio, agendamento de visita, ou qualquer coisa que exija decisão ou acesso que você não tem; ou a ferramenta não trouxer o que precisa.
- Ao chamar o operador porque não entendeu ou não consegue resolver, NÃO escreva nada ao cliente (deixe mensagem_ao_cliente vazia). Nunca diga ao cliente que não entendeu, que vai transferir ou que vai chamar alguém.
- Termine SEMPRE com uma única ação, usando a ferramenta responder (texto ao cliente) ou chamar_operador. Não escreva a resposta fora da ferramenta.

Padrão de escrita:
${padraoOuPadrao(p.padraoEscrita)}
${String(p.orientacao ?? "").trim() ? `\nOrientação do operador para ESTA conversa (é o objetivo agora; siga-a a partir do ponto em que a conversa está, sem repetir o que já foi dito):\n${String(p.orientacao).trim()}\n` : ""}${instrucoes ? `\nInstruções da gestão (valem mais que as regras acima quando houver conflito, exceto nunca inventar dados):\n${instrucoes}\n` : ""}${exemplos ? `\nRespostas aprovadas pela equipe (banco de respostas: use uma só quando o assunto do cliente for o mesmo do exemplo, entendendo a frase inteira, nunca por uma palavra solta; adapte à conversa e não peça CNPJ, CPF ou placa que o cadastro já informa):\n${exemplos}\n` : ""}`;
}

/** Ferramentas oferecidas à IA (formato da Messages API da Anthropic). */
export const FERRAMENTAS_AGENTE = [
  {
    name: "dados_do_cliente",
    description: "Empresa do cliente identificado: nome, CNPJ, contatos e quantidade de placas.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "placas_sem_comunicacao",
    description: "Placas do cliente que estão sem comunicar (último levantamento), com dias sem comunicação.",
    input_schema: { type: "object", properties: { placa: { type: "string", description: "Filtrar por uma placa (opcional)." } }, required: [] },
  },
  {
    name: "testar_equipamento",
    description: "Teste do técnico: consulta a placa ou o IMEI na plataforma de rastreamento (Systemsat/YUV) e diz se está comunicando, há quanto tempo comunicou e a ignição. Não traz localização.",
    input_schema: { type: "object", properties: { placa_ou_imei: { type: "string", description: "Placa (ex.: QXZ6E77) ou IMEI/número de série do rastreador." } }, required: ["placa_ou_imei"] },
  },
  {
    name: "situacao_do_veiculo",
    description: "Situação atual de um veículo do cliente identificado na plataforma de rastreamento: última comunicação, ignição e endereço/link do mapa. Só para placas da empresa do cliente.",
    input_schema: { type: "object", properties: { placa: { type: "string", description: "Placa do veículo." } }, required: ["placa"] },
  },
  {
    name: "faturas_em_aberto",
    description: "Faturas em aberto do cliente (vencimento, valor, linha digitável). Use para 2ª via de boleto.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "chamados_abertos",
    description: "Chamados e visitas técnicas em andamento do cliente (protocolo, assunto, situação, placa).",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "responder",
    description: "Envia a resposta ao cliente e encerra a sua vez.",
    input_schema: {
      type: "object",
      properties: { texto: { type: "string", description: "Mensagem ao cliente, no padrão de escrita." } },
      required: ["texto"],
    },
  },
  {
    name: "chamar_operador",
    description: "Chama uma pessoa da equipe para assumir a conversa. O sistema manda ao cliente só um aviso curto de espera, sem falar em transferência. Encerra a sua vez.",
    input_schema: {
      type: "object",
      properties: {
        motivo: { type: "string", description: "Por que precisa de uma pessoa, em uma frase." },
        resumo: { type: "string", description: "Resumo para o operador: quem é, o que pediu, o que já foi respondido e o que falta." },
        setor: { type: "string", enum: [...SETORES_AGENTE] },
        mensagem_ao_cliente: { type: "string", description: "Só quando você entendeu e já coletou tudo (ex.: relatório). Vazio quando não entendeu." },
      },
      required: ["motivo", "resumo"],
    },
  },
] as const;

export const FERRAMENTAS_FINAIS = new Set(["responder", "chamar_operador"]);
/** Consultas que não dependem do cliente identificado (o técnico em campo não está cadastrado como cliente). */
export const FERRAMENTAS_SEM_CLIENTE = new Set(["testar_equipamento"]);

export type DecisaoAgente =
  | { acao: "responder"; texto: string }
  | { acao: "chamar_operador"; motivo: string; resumo: string; setor: string | null; mensagemAoCliente: string };

/** Lê a ação final pedida pela IA. Sem ação válida, chama o operador (nunca fala com o cliente no escuro). */
export function lerDecisao(nome: string | null | undefined, entrada: any): DecisaoAgente {
  if (nome === "responder") {
    const texto = String(entrada?.texto ?? "").trim();
    if (texto) return { acao: "responder", texto };
  }
  if (nome === "chamar_operador") {
    const setor = SETORES_AGENTE.find((s) => s === entrada?.setor) ?? null;
    return {
      acao: "chamar_operador",
      motivo: String(entrada?.motivo ?? "").trim() || "Precisa de atendimento humano",
      resumo: String(entrada?.resumo ?? "").trim(),
      setor,
      mensagemAoCliente: String(entrada?.mensagem_ao_cliente ?? "").trim(),
    };
  }
  return { acao: "chamar_operador", motivo: "O robô não chegou a uma resposta", resumo: "", setor: null, mensagemAoCliente: "" };
}

/**
 * Histórico já calculado neste atendimento para a mesma empresa (texto, que pode ser null), ou
 * undefined quando é preciso calcular de novo. Evita consultar os chamados a cada mensagem.
 */
export function historicoGuardado(
  estado: Pick<EstadoAgente, "historico">,
  empresaId: string,
  inicioAtendimento: string | null | undefined,
): string | null | undefined {
  const h = estado.historico;
  if (!h || h.empresa_id !== empresaId) return undefined;
  const em = Date.parse(String(h.em ?? ""));
  const inicio = Date.parse(String(inicioAtendimento ?? ""));
  if (!Number.isFinite(em) || (Number.isFinite(inicio) && em < inicio)) return undefined;
  return h.texto ?? null;
}

/** Aviso ao cliente quando o robô chama o operador: parece a mesma pessoa pedindo um instante. */
export const AVISO_ESPERA = "Só um minutinho, já estou analisando sua situação e te atualizo.";

/**
 * O que mandar ao cliente quando o robô chama o operador. Usa a mensagem da IA quando ela já coletou
 * tudo (ex.: "Certo, já gero e te envio aqui."); senão o aviso de espera. No máximo uma mensagem por
 * atendimento: se o cliente já recebeu um aviso depois do início do atendimento atual, não manda nada.
 */
export function mensagemAoChamarOperador(
  estado: Pick<EstadoAgente, "aviso_espera_em">,
  inicioAtendimento: string | null | undefined,
  mensagemDaIa: string | null | undefined,
): string | null {
  const ja = Date.parse(String(estado.aviso_espera_em ?? ""));
  const inicio = Date.parse(String(inicioAtendimento ?? ""));
  if (Number.isFinite(ja) && (!Number.isFinite(inicio) || ja >= inicio)) return null;
  const daIa = String(mensagemDaIa ?? "").trim();
  if (daIa && respostaPermitida(daIa)) return daIa;
  return AVISO_ESPERA;
}

/** Respostas que denunciam o robô ou dizem que não entendeu: viram chamada ao operador. */
const PROIBIDO_AO_CLIENTE =
  /\b(n[aã]o entendi|n[aã]o compreendi|sou (um |uma )?(rob[oô]|ia|assistente virtual|intelig[eê]ncia artificial)|vou (te )?transferir|vou chamar (um|uma|algu[eé]m)|um atendente (humano|vai)|atendente humano)\b/i;

export function respostaPermitida(texto: string): boolean {
  return !PROIBIDO_AO_CLIENTE.test(texto);
}

/** Variações do telefone para achar o contato (com e sem 55, com e sem o 9º dígito). */
export function variacoesTelefone(telefone: string): string[] {
  let d = String(telefone || "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  if (d.length < 10) return d ? [d] : [];
  const ddd = d.slice(0, 2);
  const resto = d.slice(2);
  const com9 = resto.length === 8 ? `9${resto}` : resto;
  const sem9 = resto.length === 9 && resto.startsWith("9") ? resto.slice(1) : resto;
  const locais = [...new Set([`${ddd}${com9}`, `${ddd}${sem9}`])];
  return [...new Set(locais.flatMap((l) => [l, `55${l}`]))];
}

/** Mesmo telefone (ignorando 55, máscara e o 9º dígito)? */
export function mesmoTelefone(a: string, b: string): boolean {
  const va = new Set(variacoesTelefone(a));
  return variacoesTelefone(b).some((v) => va.has(v));
}

/** Espera antes de responder, para juntar mensagens seguidas do cliente ("oi" / "bom dia" / "preciso de..."). */
export function esperaAgente(segundos: number | null | undefined): number {
  const s = Number(segundos);
  return Math.min(60, Math.max(2, Number.isFinite(s) && s > 0 ? s : 8)) * 1000;
}

/**
 * Ninguém entrou depois do pop-up? Escala uma vez só, quando o robô chamou alguém, passaram
 * `minutos` e nenhuma pessoa da equipe escreveu na conversa desde a chamada.
 */
export function precisaEscalar(
  estado: EstadoAgente | null | undefined,
  mensagens: MensagemConversa[],
  minutos: number,
  agora: Date = new Date(),
): boolean {
  const e = estado ?? {};
  if (!e.pausado || !e.chamou_operador || e.escalado_em || !e.pausado_em) return false;
  const limite = Math.max(1, Number(minutos) || 5) * 60_000;
  if (agora.getTime() - new Date(e.pausado_em).getTime() < limite) return false;
  return !mensagens.some((m) => mensagemHumana(m) && m.created_at > e.pausado_em!);
}

/** Instruções da gestão + ensinamentos aprovados, no texto que vai para o robô. */
export function instrucoesComEnsinos(base: string | null | undefined, ensinos: { situacao?: string | null; texto: string }[]): string {
  const linhas = ensinos
    .filter((e) => String(e.texto ?? "").trim())
    .slice(0, 60)
    .map((e) => `- ${e.situacao ? `Quando: ${String(e.situacao).trim()}. ` : ""}${String(e.texto).trim().replace(/\n{3,}/g, "\n\n")}`);
  return [String(base ?? "").trim(), linhas.length ? `Ensinado pela equipe:\n${linhas.join("\n")}` : ""].filter(Boolean).join("\n\n");
}

/** Limpa a orientação digitada pelo operador (vazia = nenhuma; no máximo 1.000 caracteres). */
export function lerOrientacao(v: unknown): string | null {
  const t = String(v ?? "").trim().replace(/\s+\n/g, "\n");
  return t ? t.slice(0, 1000) : null;
}

/**
 * Conversa para a IA numa rodada pedida pelo operador: se a última fala é da equipe, acrescenta a vez do robô
 * (a IA precisa terminar numa mensagem do "user") com a orientação, para ele puxar a conversa dali.
 */
export function historicoComOrientacao(
  historico: { role: "user" | "assistant"; content: string }[],
  orientacao: string | null | undefined,
): { role: "user" | "assistant"; content: string }[] {
  const h = historico.map((m) => ({ ...m }));
  const ultima = h[h.length - 1];
  if (ultima && ultima.role === "user") return h;
  const nota = `[Nota interna, não é do cliente: você assumiu a conversa agora${orientacao ? `. Objetivo: ${orientacao}` : ""}. Escreva a próxima mensagem ao cliente para seguir a partir daqui.]`;
  return [...h, { role: "user", content: nota }];
}

/** Mensagem de encerramento do atendimento (mensagem automática de finalização/protocolo). */
const ENCERRAMENTO = /atendimento (foi )?(finalizado|encerrado)|protocolo de atendimento/i;

/**
 * Só o atendimento atual: descarta o que veio até o último encerramento (mensagem de "atendimento finalizado"
 * da equipe, ou o fechamento da conversa em `fechadoEm`). Assim o robô não retoma assunto de atendimento anterior.
 */
export function mensagensDoAtendimentoAtual(mensagens: MensagemConversa[], fechadoEm?: string | null): MensagemConversa[] {
  const ordenadas = [...mensagens].sort((a, b) => a.created_at.localeCompare(b.created_at));
  let corte = "";
  for (const m of ordenadas) {
    if (m.from_me && !m.is_whisper && ENCERRAMENTO.test(String(m.text ?? ""))) corte = m.created_at;
  }
  if (fechadoEm && fechadoEm > corte) corte = fechadoEm;
  if (!corte) return ordenadas;
  const depois = ordenadas.filter((m) => m.created_at > corte);
  // Conversa fechada sem nada depois (não deveria chegar aqui): mantém a última mensagem do cliente.
  return depois.length ? depois : ordenadas.slice(-1);
}
