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
  /** Segundo aviso (só o responsável da conversa) quando, mesmo depois do primeiro, ninguém respondeu. */
  escalado_gestao_em?: string | null;
  /** Na escuta: quando a simulação "chamaria a equipe" (daí em diante fica quieta, como no modo real). */
  simulou_chamada_em?: string | null;
  /** Quando o cliente recebeu o aviso de espera ao chamar o operador (no máximo um por atendimento). */
  aviso_espera_em?: string | null;
  /** Quando o robô respondeu que é o atendimento virtual e ofereceu passar para um atendente. */
  ofereceu_atendente_em?: string | null;
  /** Orientação do operador ao ligar/devolver o robô nesta conversa (ex.: "agendar manutenção de duas placas"). */
  orientacao?: string | null;
  /** Rodada pedida pelo operador: o robô fala mesmo sem mensagem nova do cliente. */
  forcar?: boolean;
  /** Conversa aberta para agendar (o robô conduz o agendamento desde o início). */
  modo?: "atendimento" | "agendamento";
  /** Cobranças feitas para a pergunta em `cobrou_de` (23/12). */
  cobrancas?: number;
  /** Quando o robô respondeu a um agradecimento do cliente (no máximo uma cortesia por atendimento). */
  cortesia_em?: string | null;
  /** Quando o robô cumprimentou o cliente neste atendimento (real ou simulado): não cumprimenta de novo. */
  cumprimentou_em?: string | null;
  /** created_at da última mensagem do cliente pela qual o robô já esperou o texto (só foto ou só "bom dia"). */
  esperou_texto_de?: string | null;
  /** Quando o robô já perguntou o que o cliente precisa depois de receber só fotos/arquivos. */
  pediu_texto_em?: string | null;
  /** Mensagem urgente do cliente (ex.: alarme disparou) que já gerou alerta à equipe. */
  alerta_urgente_de?: string | null;
  /** Aviso de roubo do cliente que já foi mandado para quem acompanha todo roubo (`roubo_avisar_user_ids`). */
  alerta_roubo_de?: string | null;
  /** Empresa que o cliente informou pelo CNPJ nesta conversa (telefone fora do cadastro), 23/12. */
  cliente_cnpj?: { empresa_id: string; em: string } | null;
  /** Resumo das solicitações do cliente, calculado uma vez por atendimento. */
  historico?: { empresa_id: string; texto: string | null; em: string } | null;
  /** Nota interna de uma rodada só (ex.: "o cliente tentou ligar"); a rodada seguinte já não a vê. */
  nota_unica?: string | null;
  /** created_at da mensagem do cliente pela qual o robô já voltou sozinho à conversa (uma vez por espera). */
  retomou_de?: string | null;
  /** created_at da pergunta do robô pela qual ele já cobrou o cliente (uma cobrança por pergunta). */
  cobrou_de?: string | null;
  /** Quando um operador desligou o robô nesta conversa: o robô não volta sozinho neste atendimento. */
  desligado_em?: string | null;
  /** Respostas simples já dadas com o robô desligado (28/12): assuntos e quando foi a última. */
  simples?: string[];
  simples_em?: string | null;
  /** Quando o robô puxou a conversa depois de uma ligação recebida (uma vez a cada 10 minutos). */
  ligacao_em?: string | null;
  /** Último cálculo de deslocamento feito nesta conversa (usado ao registrar o agendamento). */
  deslocamento?: {
    endereco: string; lat: number; lng: number; distanciaIdaKm: number; estimada: boolean;
    cobra: boolean; kmCobrados: number; valor: number | null;
    /** Acima do limite da região de BH: o robô não informa valor (21/12). */
    foraDaRegiao?: boolean;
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

const VOTOS = /\b(feliz natal|boas festas|feliz ano novo|prospero ano( novo)?|otimo natal|bom natal|boas ferias|bom fim de semana|otima semana|boa semana)\b/;
const PEDIDO_NO_MEIO = /\b(mas|porem|so que|e o|e a|e os|e as|preciso|precisa|precisamos|quando|como|onde|qual|quais|pode|poderia|consegue|conseguem|falta|faltou|ainda nao|nao chegou|nao funcion|nao esta|problema|erro|boleto|nota|placa)\b/;

/**
 * Agradecimento sem pedido novo, mesmo em frase longa ("Entendi, muito obrigado pelo retorno e feedback").
 * Não conta quando traz pergunta ou um pedido junto ("obrigado, mas o boleto não chegou").
 */
export function ehAgradecimento(texto: string): boolean {
  const bruto = String(texto ?? "").trim();
  if (!bruto || bruto.includes("?")) return false;
  const n = normalizarConfirmacao(bruto);
  if (!/\b(obrigad[oa]s?|obg|brigad[oa]|valeu|vlw|agradec\w*|grat[oa]|gratidao)\b/.test(n)) return false;
  // Votos de fim de ano alongam a frase sem trazer pedido (21/12).
  const limite = VOTOS.test(n) ? 30 : 14;
  if (n.split(" ").length > limite) return false;
  return !PEDIDO_NO_MEIO.test(n);
}

/**
 * Como o cliente encerrou: "agradeceu" (há um agradecimento) ou "confirmou" ("ok", "no aguardo", 👍),
 * sem pedido novo desde a nossa última mensagem. Null quando há algo para responder, ou quando a nossa
 * última mensagem era uma pergunta (aí "ok" é resposta e o robô segue).
 */
export function fechamentoDoCliente(mensagens: MensagemConversa[]): "agradeceu" | "confirmou" | null {
  const lista = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at));
  let i = lista.length - 1;
  const doCliente: MensagemConversa[] = [];
  while (i >= 0 && !lista[i].from_me) doCliente.unshift(lista[i--]);
  if (!doCliente.length) return null;
  const soTexto = (m: MensagemConversa) => !m.media_type || m.media_type === "text";
  const textos = doCliente.map((m) => (soTexto(m) ? String(m.text ?? "") : null));
  const encerrando = i >= 0 && perguntaDeEncerramento(String(lista[i].text ?? ""));
  if (textos.some((t) => t === null || !(soConfirmacao(t) || ehAgradecimento(t) || (encerrando && soNadaMais(t))))) return null;
  const nossa = i >= 0 ? String(lista[i].text ?? "").trim() : "";
  if (nossa.endsWith("?") && !perguntaDeEncerramento(nossa)) return null;
  return textos.some((t) => ehAgradecimento(t as string)) ? "agradeceu" : "confirmou";
}

/**
 * O robô encerra sozinho (23/12): a última mensagem nossa foi do próprio robô perguntando "algo mais?",
 * o cliente só agradeceu ou disse que não precisa de mais nada, e a conversa não passou para a equipe.
 */
export function roboPodeEncerrar(mensagens: MensagemConversa[], estado: EstadoAgente | null | undefined, atribuida: boolean): boolean {
  if (atribuida || estado?.chamou_operador || !fechamentoDoCliente(mensagens)) return false;
  const lista = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at));
  let i = lista.length - 1;
  while (i >= 0 && !lista[i].from_me) i--;
  if (i < 0 || !lista[i].is_bot_message) return false;
  return perguntaDeEncerramento(String(lista[i].text ?? ""));
}

/** "Algo mais?", "Ajudo em algo mais?": pergunta de encerramento (a resposta "não, obrigada" fecha a conversa). */
export function perguntaDeEncerramento(texto: string): boolean {
  const n = normalizarConfirmacao(String(texto ?? ""));
  return /\b(algo mais|em algo mais|mais alguma coisa|mais alguma duvida|alguma outra (coisa|duvida)|posso ajudar em mais)\b/.test(n) && String(texto ?? "").trim().endsWith("?");
}

/** Resposta a "algo mais?" sem pedido novo: "somente", "só isso", "não, obrigada", "tudo certo". */
export function soNadaMais(texto: string | null): boolean {
  const n = normalizarConfirmacao(String(texto ?? ""));
  if (!n || n.split(" ").length > 8 || PEDIDO_NO_MEIO.test(n.replace(/^nao\b/, ""))) return false;
  return /^(somente|so isso|somente isso|apenas isso|nao|no momento nao|por enquanto nao|nada|tudo certo|e so|era so|so)\b/.test(n);
}

/** O robô fica quieto ou só agradece de volta: o cliente confirmou ou agradeceu, sem pedido novo. */
export function clienteSoConfirmou(mensagens: MensagemConversa[]): boolean {
  return fechamentoDoCliente(mensagens) !== null;
}

/** Já mandou a cortesia neste atendimento? */
export function jaAgradeceu(estado: EstadoAgente | null | undefined, inicioAtendimento: string | null): boolean {
  const em = estado?.cortesia_em;
  return !!em && (!inicioAtendimento || em >= inicioAtendimento);
}

/**
 * Resposta curta e natural a um agradecimento, variando entre conversas. Não diz que é pessoa
 * nem que é robô: só retribui e deixa o canal aberto.
 */
export function cortesia(semente: string, agora: Date = new Date()): string {
  const hora = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(agora));
  const periodo = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  const opcoes = [
    "Imagina, estamos sempre por aqui! Qualquer coisa é só chamar.",
    `Por nada! Fico feliz em ajudar. ${periodo} pra você.`,
    "Disponha! Precisando, é só mandar mensagem.",
    "Nós que agradecemos! Qualquer coisa, estamos por aqui.",
  ];
  let h = 0;
  for (const ch of `${semente}|${agora.toISOString().slice(0, 10)}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return opcoes[h % opcoes.length];
}

/** "Certo, Me confirme" → "Certo, me confirme": maiúscula depois de vírgula denuncia texto montado. */
const MINUSCULA_DEPOIS_DA_VIRGULA = /([,;] )(Me|Anotei|Vou|Recebi|Pode|Poderia|Vamos|Estou|Já|Seguimos|Aguardo|Consegue|Confirme|Envie|Mande|Informe)\b/g;
export function ajustarMaiusculas(texto: string): string {
  return String(texto ?? "").replace(MINUSCULA_DEPOIS_DA_VIRGULA, (_, sep: string, w: string) => sep + w.charAt(0).toLowerCase() + w.slice(1));
}

// ---------- "É robô?": responde sem negar e oferece um atendente ----------

const SOBRE_ROBO = /\b(robo|robozinho|bot|chatbot|inteligencia artificial)\b/;
// "Máquina", "automático", "virtual" e "gravação" aparecem em perguntas sobre o equipamento ("é o aparelho,
// a alimentação da máquina?"): só contam quando a pergunta é sobre quem responde (21/12).
const SOBRE_ROBO_QUEM = /\b(e|eh|voce e|vc e|voces sao|vcs sao|isso e|e isso|aqui e|to falando com|estou falando com|tou falando com|falando com|sera que e|quem (ta|esta) (respondendo|falando) e) (um |uma |o |a |com um |com uma )?(robo|robozinho|bot|chatbot|inteligencia artificial)\b|\b(robo|bot|chatbot) (que|quem) (ta|esta|fica)? ?(respondendo|falando|atendendo)\b/;
const SOBRE_ROBO_FRACO = /\b(e|eh|voce e|vc e|isso e|e isso|aqui e|to falando com|estou falando com|falando com|sera que e|e uma|e um|eh uma|eh um) (um |uma |o |a )?(maquina|resposta automatica|mensagem automatica|atendimento automatico|atendimento virtual|gravacao|virtual|automatico|automatica)\b/;
const SOBRE_PESSOA = /\b(pessoa|humano|humana|gente|atendente) (de verdade|real|mesmo)\b|\b(e|eh|voce e|vc e|e voce|sera que e|to falando com|estou falando com|falando com) (uma |um )?(pessoa|humano|humana)\b/;
const PEDE_ATENDENTE = /\b(quero|queria|prefiro|preciso|gostaria de|posso|pode|me passa|passa|transfere|transferir|chama|chamar)\b.*\b(atendente|pessoa|humano|humana|alguem da equipe|alguem de verdade|falar com alguem)\b/;
const ACEITE = new Set([
  "sim", "s", "quero", "quero sim", "sim quero", "pode", "pode sim", "sim pode", "por favor", "sim por favor", "pode ser",
  "prefiro", "prefiro sim", "transfere", "pode transferir", "sim pode transferir", "transfere sim", "quero falar com atendente",
  "quero falar com um atendente", "ok", "ok pode", "pode passar", "passa", "pode chamar", "chama", "isso", "isso mesmo", "beleza", "blz",
]);

/** O cliente quer saber se está falando com robô ("é robô?", "tô falando com uma pessoa?"). */
export function perguntaSeERobo(texto: string): boolean {
  const bruto = String(texto ?? "");
  const n = normalizarConfirmacao(bruto);
  if (!n || n.split(" ").length > 20) return false;
  if (SOBRE_PESSOA.test(n)) return true;
  if (SOBRE_ROBO_FRACO.test(n) && bruto.includes("?")) return true;
  if (!SOBRE_ROBO.test(n)) return false;
  // Só quando a pergunta é sobre quem responde ("é robô?", "tô falando com um bot?"), não sobre um robô
  // ou bot qualquer ("o robô de vocês mandou mensagem errada?", "vocês têm robô pra avisar o motorista?"). 22/12.
  if (SOBRE_ROBO_QUEM.test(n)) return true;
  return n.split(" ").length <= 3 && (bruto.includes("?") || /^(e|eh)\b/.test(n));
}

/** O cliente já pede para falar com uma pessoa ("quero falar com um atendente"). */
export function pedeAtendente(texto: string): boolean {
  const n = normalizarConfirmacao(String(texto ?? ""));
  return !!n && n.split(" ").length <= 20 && PEDE_ATENDENTE.test(n) && !/\b(nao|n) (quero|precisa|precisa nao)\b/.test(n);
}

/** Respostas à pergunta "é robô?": sem negar, curtas, com a oferta de passar para um atendente. */
export function ofertasDeAtendente(empresa: string): string[] {
  const nome = String(empresa ?? "").trim() || "Online";
  return [
    `Sou o atendimento virtual da ${nome}, e a equipe acompanha toda a conversa por aqui. Se preferir, transfiro agora mesmo para um atendente. Quer?`,
    `Isso, aqui é o atendimento virtual da ${nome}, com a equipe acompanhando tudo. Prefere que eu transfira agora mesmo para um atendente?`,
    `Aqui é o atendimento virtual da ${nome}, e a equipe está acompanhando a conversa. Se quiser falar com um atendente, transfiro agora mesmo. Quer?`,
  ];
}

export function ofertaDeAtendente(semente: string, empresa: string): string {
  const opcoes = ofertasDeAtendente(empresa);
  let h = 0;
  for (const ch of semente) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return opcoes[h % opcoes.length];
}

/** O que dizer ao cliente quando ele aceita o atendente. */
export function avisoDeTransferencia(semente: string): string {
  const opcoes = [
    "Combinado! Já chamei um atendente, em instantes alguém da equipe fala com você.",
    "Certo! Já avisei a equipe, um atendente responde você em instantes.",
    "Perfeito, já chamei um atendente pra continuar com você. É rapidinho.",
  ];
  let h = 0;
  for (const ch of semente) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return opcoes[h % opcoes.length];
}

/**
 * Pergunta sobre robô na última fala do cliente: "oferta" (responde que é o atendimento virtual e
 * oferece um atendente) ou "transferir" (pediu um atendente, ou aceitou a oferta que o robô fez).
 * Null quando a conversa segue normal.
 */
export function pedidoSobreRobo(mensagens: MensagemConversa[]): "oferta" | "transferir" | null {
  const lista = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at));
  let i = lista.length - 1;
  const doCliente: string[] = [];
  while (i >= 0 && !lista[i].from_me) {
    doCliente.unshift(String(lista[i].transcricao || lista[i].text || ""));
    i--;
  }
  if (!doCliente.length) return null;
  const fala = doCliente.join(" ").trim();
  const nossa = i >= 0 && lista[i].is_bot_message ? normalizarConfirmacao(String(lista[i].text ?? "")) : "";
  const ofereceu = !!nossa && /\batendimento virtual\b/.test(nossa) && /\btransf(iro|ira)\b/.test(nossa);
  if (ofereceu) {
    const n = normalizarConfirmacao(fala);
    if (ACEITE.has(n) || pedeAtendente(fala) || /^(sim|quero|pode|prefiro)\b/.test(n) && !/\bnao\b/.test(n)) return "transferir";
  }
  if (pedeAtendente(fala) && perguntaSeERobo(fala)) return "transferir";
  if (perguntaSeERobo(fala)) return ofereceu ? null : "oferta";
  return null;
}

// ---------- Pedidos urgentes (alarme, roubo) sem resposta ----------

const URGENTE = /\b(alarme\w*|sirene|panico)\b/;

const VEICULO = "(?:carros?|motos?|motocas?|motociclet\\w*|bikes?|veicul\\w*|vehicul\\w*|caminhao|caminhoes|caminhone\\w*|camion\\w*|camionet\\w*|carretas?|vans?|onibus|tratore?s?|maquinas?|retro\\w*|reboques?|frota|auto|coche)";
const DO_CLIENTE = "(?:(?:o|a|os|as|um|uma|el|la|los|las|meu|minha|meus|minhas|mi|nosso|nossa|nossos|nossas|nuestr[oa]|esse|essa|este|esta|dele|dela|do|da|de|seu|sua|cliente|embora) ){0,3}";
const LUGAR_COMUM = "(?:oficina|manutencao|revisao|conserto|garagem|base|patio|loja|mecanic\\w*|concessionaria|lavar|lavagem|vistoria|instalar|instalacao|borracharia|abastecer|local|voces|ai)";
const DA_TELA = "(?:mapa|aplicativo|app|sistema|plataforma|rastre\\w*|tela|lista|site|painel|relatorio|cadastro|login)";

/** Roubo e furto, em português e espanhol, com os erros comuns de digitação ("roubaro", "robaram", "asalto"). */
const ROUBO = new RegExp(
  "\\b(?:" + [
    "r+oub\\w*",
    "r+[ou]b(?:ar|aram|aran|arao|aro|aron|ado|ada|ados|adas|ou|am|ando)", // "robô", "Roberto" e "Robson" ficam de fora
    "f(?:ur|ul|u)t(?:o|os|ar|ad[oa]s?|aram|aran|aro|arao|aron|ou)",
    "hurt(?:o|os|ar|ad[oa]s?|aron|aram|ou)",
    "as+aut(?:o|os|ar|ad[oa]s?|aram|aro|ou)",
    "as+alt(?:o|os|ar|ad[oa]s?|ante?s?|aram|aran|aro|arao|aron|ou)",
    "se[qc]uestr\\w*",
    "ladrao|ladroes|ladron(?:es)?|bandid[oa]s?",
    "arromb(?:ar|aram|aro|ado|ada|ou)",
    "render?am (?:o|a|os|as|meu|nosso)? ?(?:motorista|motoboy|funcionari\\w*|condutor|ajudante)",
    `(?:levaram|levaro|levaran|levarao|llevaron|tomaram|tomaro) ${DO_CLIENTE}${VEICULO}(?! (?:\\w+ ){0,2}(?:para|pra|pro|na|no|ao|ate) (?:\\w+ ){0,2}${LUGAR_COMUM}\\b)`,
    `(?:sumiu|sumiram|desapareceu|desapareceram|fugiu|fugiram) com ${DO_CLIENTE}${VEICULO}`,
    `${VEICULO} (?:\\w+ ){0,2}(?:sumiu|sumiram|sumid[oa]s?|desapareceu|desapareceram|desaparecid[oa]s?)(?! (?:\\w+ ){0,2}${DA_TELA}\\b)`,
  ].join("|") + ")\\b",
);

/** Quem pergunta do produto ou de uma hipótese ("vacina anti furto", "caso seja roubado") não foi roubado. */
const SO_PERGUNTA = [
  /\b(?:ant[ie]?|contra|evitar?|prevenir|prevencao(?: de| ao?| contra)?) ?(?:o |a |os )?(?:furto|roubo|assalto)s?(?: (?:e|ou|a) (?:furto|roubo|assalto)s?)?\b/g,
  /\b(?:em|no|nos|para|pra) casos? (?:de|que) (?:\w+ ){0,3}?(?:furt|roub|assalt)\w*(?: (?:e|ou) (?:furt|roub|assalt)\w*)?/g,
  /\b(?:caso|se) (?:\w+ ){0,4}?(?:for|fosse|forem|seja|sejam|ser) (?:furt|roub|assalt)\w*(?: (?:e|ou) (?:furt|roub|assalt)\w*)?/g,
  /\bnao (?:foi|e|era|houve|teve) (?:um |uma |caso de )?(?:furt|roub|assalt)\w*/g,
];

/** O cliente está avisando de um roubo ou furto (e não perguntando do produto)? */
export function avisoDeRoubo(texto: string): boolean {
  const n = SO_PERGUNTA.reduce((t, r) => t.replace(r, " , "), normalizarConfirmacao(String(texto ?? "")));
  return ROUBO.test(n);
}

/** Mensagem do cliente que pede atenção imediata (alarme disparou, roubo, botão de pânico). */
export function pedidoUrgente(texto: string): boolean {
  return URGENTE.test(normalizarConfirmacao(String(texto ?? ""))) || avisoDeRoubo(texto);
}

/**
 * Pedaços de palavra para o banco achar as mensagens que podem ser urgentes; quem decide é
 * `pedidoUrgente`. Palavra nova em ROUBO ou URGENTE precisa de um pedaço aqui (o teste confere).
 */
export const PEDACOS_URGENTES = [
  "alarme", "sirene", "panico", "pânico", "roub", "robar", "robad", "robou", "roband", "robam", "rubar", "rubad", "rubou",
  "furt", "fult", "futar", "futad", "hurt", "assal", "asal", "assau", "asau", "uestr", "ladr", "bandid",
  "arromb", "render", "levar", "tomar", "sumi", "desapare", "fugi",
];

/** Resposta de verdade da equipe (não conta robô, nota interna nem aviso automático do canal). */
export function respostaDaEquipe(m: MensagemConversa): boolean {
  if (!m.from_me || m.is_bot_message || m.is_whisper) return false;
  return !/mensagem automatica/.test(normalizarConfirmacao(String(m.text ?? "")));
}

/**
 * Pedido urgente sem resposta da equipe há `minutos` ou mais: devolve o horário da mensagem urgente
 * (para alertar uma vez só por mensagem). Null quando não há pedido urgente pendente.
 */
export function urgenteSemResposta(mensagens: MensagemConversa[], agora: Date, minutos: number): string | null {
  const lista = [...mensagens].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const urgentes = lista.filter((m) => !m.from_me && pedidoUrgente(String(m.transcricao || m.text || "")));
  const ultima = urgentes.pop();
  if (!ultima) return null;
  if (lista.some((m) => m.created_at > ultima.created_at && respostaDaEquipe(m))) return null;
  if (agora.getTime() - Date.parse(ultima.created_at) < minutos * 60_000) return null;
  return ultima.created_at;
}

/** Aviso de ausência ou de encerramento, mandado pelo celular ou pelo sistema: não é a equipe respondendo. */
const AUSENCIA = /\b(?:fora do (?:nosso )?horario|estamos offline|atendimento foi (?:finalizado|encerrado))\b/;

/**
 * Aviso de roubo sem resposta da equipe há `minutos` ou mais (qualquer hora do dia): devolve o horário
 * da mensagem. Mais rígido que `urgenteSemResposta`: aviso de ausência também não conta como resposta.
 */
export function rouboSemResposta(mensagens: MensagemConversa[], agora: Date, minutos: number): string | null {
  const lista = [...mensagens].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const ultima = lista.filter((m) => !m.from_me && avisoDeRoubo(String(m.transcricao || m.text || ""))).pop();
  if (!ultima) return null;
  const respondeu = lista.some((m) => m.created_at > ultima.created_at && respostaDaEquipe(m)
    && !AUSENCIA.test(normalizarConfirmacao(String(m.text ?? ""))));
  if (respondeu || agora.getTime() - Date.parse(ultima.created_at) < minutos * 60_000) return null;
  return ultima.created_at;
}

/** Quem acompanha todo roubo, além da equipe (configuração `roubo_avisar_user_ids`; vazia = ninguém). */
export function destinosDoRoubo(lista: unknown): string[] {
  return [...new Set(Array.isArray(lista) ? lista.filter((u) => typeof u === "string" && u) as string[] : [])];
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
  /** Identificado só pelo CNPJ que o cliente digitou (não pelo telefone): não vê posição nem placas. */
  porCnpj?: boolean;
} | null;

/** CNPJ válido (14 dígitos com os dígitos verificadores certos) dentro de um texto, ou null. */
export function cnpjDoTexto(texto: string): string | null {
  const candidatos = String(texto ?? "").match(/\d[\d.\/\-\s]{12,22}\d/g) ?? [];
  for (const c of candidatos) {
    const d = c.replace(/\D/g, "");
    if (d.length === 14 && cnpjValido(d)) return d;
  }
  return null;
}

export function cnpjValido(d: string): boolean {
  if (!/^\d{14}$/.test(d) || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (base: string) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = [...base].reduce((s, n, i) => s + Number(n) * pesos[i], 0);
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(d.slice(0, 12)) === Number(d[12]) && dv(d.slice(0, 13)) === Number(d[13]);
}

/** Com o cliente identificado só pelo CNPJ digitado, estas consultas ficam com a equipe (posição e placas da frota). */
export const FERRAMENTAS_SO_PELO_TELEFONE = new Set(["situacao_do_veiculo", "placas_sem_comunicacao", "dados_do_cliente"]);

export type BoletoAberto = { vencimento: string | null; valor: number | null; linha_digitavel: string | null; pix_copia_e_cola: string | null; link: string | null };

/** Faturas em aberto como o GSystem devolve em /faturas/{cnpj} ({ Faturas: [{ Vencimento, Valor, BarCode, Pix, PixUrl }] }). */
/** Resposta do robô quando o cliente pede boleto e o GSystem não tem nada em aberto (31/12). */
export function respostaSemBoleto(nomeContato: string | null | undefined): string {
  const primeiro = String(nomeContato ?? "").trim().split(/[\s|]+/)[0] ?? "";
  const nome = /^[\p{L}]{2,}$/u.test(primeiro) ? primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase() : "";
  return `${nome ? `${nome}, c` : "C"}onferi aqui e não há nenhum boleto em aberto no seu cadastro.\nPosso te ajudar em algo mais?`;
}

/** A consulta respondeu e não há fatura em aberto (erro ou cliente sem CNPJ não contam). */
export function faturasVazias(saida: any): boolean {
  return !!saida && saida.fonte === "GSystem" && Array.isArray(saida.faturas) && saida.faturas.length === 0;
}

/**
 * A IA quis chamar a equipe por causa de boleto ou pagamento, mas a consulta mostrou que não há nada em
 * aberto: o robô responde ao cliente (pedido do Felipe, 31/12). Outros motivos seguem para a equipe.
 */
export function trocarPorSemBoleto(d: { acao: string; motivo?: string; resumo?: string }, consultaVazia: boolean): boolean {
  if (!consultaVazia || d.acao !== "chamar_operador") return false;
  const t = `${d.motivo ?? ""} ${d.resumo ?? ""}`.toLowerCase();
  if (/prorrog|desconto|juros|duplic|negocia|parcel|cancel|contrato|reclama/.test(t)) return false;
  return /boleto|fatura|pagar|pagamento|cobran|2[ªa] via|segunda via/.test(t);
}

export function boletosDoGsystem(resp: any): BoletoAberto[] {
  const lista: any[] = Array.isArray(resp) ? resp : Array.isArray(resp?.Faturas) ? resp.Faturas : Array.isArray(resp?.faturas) ? resp.faturas
    : Array.isArray(resp?.items) ? resp.items : Array.isArray(resp?.Items) ? resp.Items : [];
  const txt = (v: any) => (v == null || String(v).trim() === "" ? null : String(v).trim());
  return lista
    .filter((f) => !/pago|quitad|liquidad|baixad|cancel/i.test(String(f?.Status ?? f?.status ?? f?.Situacao ?? f?.SituacaoDescricao ?? "")))
    .map((f) => {
      const v = f?.Valor ?? f?.valor ?? f?.ValorTotal;
      const valor = typeof v === "number" ? v : v != null ? Number(String(v).replace(/\./g, "").replace(",", ".")) : NaN;
      return {
        vencimento: txt(f?.Vencimento ?? f?.DataVencimento ?? f?.vencimento),
        valor: Number.isFinite(valor) ? valor : null,
        linha_digitavel: txt(f?.BarCode ?? f?.LinhaDigitavel ?? f?.linhaDigitavel ?? f?.CodigoBarras),
        pix_copia_e_cola: txt(f?.Pix ?? f?.pix),
        link: txt(f?.PixUrl ?? f?.LinkBoleto ?? f?.UrlBoleto ?? f?.Url ?? f?.url),
      };
    })
    .filter((b) => b.valor != null || b.linha_digitavel || b.pix_copia_e_cola);
}

const AUTOMATICA_RE = /(mensagem autom[aá]tica|resposta autom[aá]tica|atendimento autom[aá]tico|n[aã]o responda (a )?esta mensagem|seu atendimento foi (encerrado|finalizado)|estamos fora do hor[aá]rio de atendimento|digite o n[uú]mero da op[cç][aã]o|agradece (o )?seu contato|obrigad[oa] pelo (seu )?contato e at[eé] breve|equipe estar[aá] ausente|registre seu chamado em nosso portal)/i;

/** Resposta automática de outro sistema (aviso de recesso, encerramento, menu): o robô não responde nem chama a equipe. */
export function mensagemAutomatica(texto: string): boolean {
  const t = String(texto ?? "");
  return t.length >= 25 && AUTOMATICA_RE.test(t);
}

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
  /** O cliente já foi cumprimentado neste atendimento (pelo robô ou pela equipe). */
  jaCumprimentou?: boolean;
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
    : `O telefone NÃO está cadastrado em nenhuma empresa${p.nomeContato ? ` (nome no WhatsApp: ${p.nomeContato})` : ""}. Peça o CNPJ da empresa e use identificar_por_cnpj; se já estiver na conversa, use direto, sem pedir de novo. Identificado pelo CNPJ, você pode tratar de faturas, chamados e agendamento; posição, placas e acessos da plataforma ficam com a equipe. Sem cliente identificado, não informe faturas, placas, chamados nem posições.`;
  const exemplos = (p.exemplos ?? []).slice(0, 25)
    .map((e) => `- ${e.assunto}: ${e.resposta.replace(/\n+/g, " / ")}`).join("\n");
  const instrucoes = (p.instrucoes ?? "").trim();
  const quem = outra ? `${outra} (serviços técnicos: instalação, manutenção e retirada de rastreadores e acessórios veiculares)` : "Online Rastreamento (rastreamento veicular e gestão de frotas)";
  return `Você é da equipe de atendimento da ${quem} no WhatsApp.
Escreva de forma natural e calorosa, como a equipe escreve, sem frases prontas de robô e sem se apresentar como robô ou assistente virtual. Nunca diga que é uma pessoa. Se o cliente perguntar com sinceridade se está falando com um robô, não negue: diga com naturalidade que é o atendimento virtual da Online, que a equipe acompanha a conversa e que você transfere agora mesmo para um atendente se ele preferir (e chame o operador se ele quiser).
Agora: ${data} (horário de Brasília).
${cliente}

Como conduzir:
- Leia a conversa inteira. Cumprimente só no início, uma vez por atendimento, e responda ao "tudo bem?" uma vez só.${p.jaCumprimentou ? " Neste atendimento o cliente JÁ foi cumprimentado: não comece com bom dia/boa tarde nem com \"tudo bem\"; vá direto ao assunto." : ""}
- Se o cliente só mandou fotos ou arquivos sem explicar, não fique perguntando: peça uma vez, numa frase, o que ele precisa.
- "Bom dia", "boa tarde" ou "olá" no começo da conversa é abertura, não despedida: nunca responda com "qualquer coisa é só chamar" ou "estamos por aqui". Descubra o que o cliente precisa e peça só o dado que falta, um de cada vez quando possível.
- Não peça de novo o que a pessoa já mandou. Se ela mandou a localização ou o endereço, aceite; se ainda faltar algo (número, ponto de referência, nome do local), peça tudo numa pergunta só, uma vez.
- Com técnico parceiro, prestador, loja ou auto elétrica (a orientação do operador indica isso), aceite os dias e horários que ele oferecer, mesmo que seja uma opção só; com cliente, peça 2 opções.
- Use as ferramentas para consultar os dados do cliente antes de responder sobre faturas, placas sem comunicação ou chamados. Nunca invente dado, prazo, valor ou procedimento.
- Boleto ou 2ª via: consulte faturas_em_aberto e mande você mesmo, para cada fatura, vencimento, valor, a linha digitável e o Pix copia e cola (e o link, se vier). Se faturas_em_aberto vier com a lista vazia, responda ao cliente que não há boleto em aberto no cadastro e pergunte se pode ajudar em algo mais, mesmo que ele diga que não consegue pagar: não chame a equipe só por isso. Pedido de prorrogação, desconto, juros ou boleto em duplicidade fica com o Financeiro (chame o operador do Financeiro com o pedido).
- Nota fiscal: consulte notas_fiscais; com uma nota (ou o cliente indicando qual), envie com enviar_nota_fiscal e confirme em uma frase. Com várias, pergunte qual (pelo vencimento). Só há notas de faturas em aberto com boleto; se a nota pedida não aparecer, for de produto (NF-e) ou o envio falhar, Não responda nada ao cliente sobre a nota: chame o operador do Financeiro com o pedido e mensagem_ao_cliente vazia.
- Comprovante de pagamento: agradeça e chame o operador do Financeiro com mensagem_ao_cliente dizendo que o financeiro vai dar a baixa.
- Data de visita técnica ("tem data marcada?", "o técnico vem que horas?"): consulte chamados_abertos; se vier a data do serviço, informe. Se não vier data, chame o operador do Agendamento com o pedido.
- Cliente pedindo para a equipe ligar: confirme que vão ligar e chame o operador com mensagem_ao_cliente (ex.: "Certo, peço para te ligarem.").
- Cliente perguntando se um veículo está comunicando ou ligado agora: consulte situacao_do_veiculo (só responde placas da empresa do cliente).
- Perguntas sobre produto, equipamento ou acessório (TAG, cartão ou crachá de motorista, câmera, bloqueio, sensor, telemetria, como o sistema funciona, o que está incluso): só responda se a resposta estiver nestas instruções, nas respostas aprovadas ou nas ferramentas. Se não estiver, não responda sim nem não: chame o operador com a pergunta do cliente.
- Se foi a equipe que começou a conversa (ou a última mensagem da equipe propôs algo: agendar uma manutenção, um dia, um teste), a pergunta do cliente é sobre essa proposta. Responda com o que a equipe já disse (o serviço, a placa, o dia) e não pergunte de novo o que ele precisa. Se não souber explicar, chame o operador.
- Se a equipe pediu um teste ao cliente (ligar o veículo, passar o crachá, mandar foto ou vídeo), quem conclui o diagnóstico é a equipe: não decida que vai haver manutenção; agradeça o retorno e chame o operador.
- Relatório de posições/percurso: confirme placa, período e o tipo (posições, percurso, paradas, velocidade). Com tudo confirmado, avise o cliente que vai gerar e envie ("Certo, já gero e te envio aqui.") e chame o operador com o resumo do pedido para ele gerar.
- Chame o operador (chamar_operador) quando: não entender o pedido depois de uma tentativa; o cliente pedir uma pessoa; o cliente estiver irritado ou reclamando; o assunto for cancelamento, contrato, negociação, preço, desconto, bloqueio/desbloqueio, agendamento de visita, ou qualquer coisa que exija decisão ou acesso que você não tem; ou a ferramenta não trouxer o que precisa.
- Mais de um pedido na mesma vez (numa mensagem só ou em mensagens seguidas): separe os pedidos e trate todos. Consulte as ferramentas para cada um que elas resolvem antes de escolher a ação final.
  - Sabe responder todos: use responder, com todos na mesma mensagem, na ordem em que o cliente pediu. Se para um deles falta um dado do cliente (placa, período), responda os outros e peça esse dado na mesma mensagem.
  - Sabe só uma parte e o resto depende da equipe: use chamar_operador com resposta_parcial (só a parte que você sabe, completa), aviso_do_resto (uma frase dizendo que você já está vendo o outro ponto, sem prazo e sem falar em transferir ou chamar alguém), ja_respondido e falta_responder. Nunca use responder deixando um pedido sem menção.
  - Só entra em resposta_parcial o que veio das ferramentas, destas instruções, das respostas aprovadas ou do que a equipe já disse na conversa. Na dúvida sobre um ponto, ele vai para falta_responder. Não repita o que a conversa já mostra respondido.
  - Se o que falta é uma nota fiscal que não apareceu ou não foi enviada, deixe aviso_do_resto vazio e não cite a nota ao cliente.
  - Roubo, furto ou outra urgência, cliente irritado ou reclamando, cliente pedindo uma pessoa, ou pedido que você não entendeu: não use resposta_parcial; chame o operador com tudo.
- Ao chamar o operador porque não entendeu ou não consegue resolver nenhum dos pedidos, NÃO escreva nada ao cliente (deixe mensagem_ao_cliente vazia). Nunca diga ao cliente que não entendeu, que vai transferir ou que vai chamar alguém.
- Depois de resolver o pedido você mesmo (ex.: mandou o boleto ou o Pix), termine a resposta perguntando "Posso te ajudar em algo mais?". Se o cliente disser que não, o sistema encerra o atendimento.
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
    name: "situacao_do_veiculo",
    description: "Situação agora de um veículo do cliente identificado na plataforma de rastreamento: se está comunicando, há quanto tempo comunicou e a ignição. Só para placas da empresa do cliente.",
    input_schema: { type: "object", properties: { placa: { type: "string", description: "Placa do veículo." } }, required: ["placa"] },
  },
  {
    name: "faturas_em_aberto",
    description: "Faturas em aberto do cliente, direto do sistema de cobrança: vencimento, valor, linha digitável do boleto, Pix copia e cola e link de pagamento. Use para 2ª via de boleto.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "notas_fiscais",
    description: "Notas fiscais (NFS-e) das faturas em aberto do cliente no GSystem: número, emissão, vencimento e valor da fatura, e se o PDF está disponível. Use quando o cliente pedir a nota fiscal.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "enviar_nota_fiscal",
    description: "Envia ao cliente, nesta conversa, o PDF da nota fiscal pelo número (de notas_fiscais). Sem número, só funciona quando há uma única nota. Depois de enviar, confirme ao cliente com responder.",
    input_schema: { type: "object", properties: { numero: { type: "string", description: "Número da nota, como veio em notas_fiscais." } }, required: [] },
  },
  {
    name: "chamados_abertos",
    description: "Chamados e visitas técnicas do cliente (protocolo, assunto, situação, placa) e as visitas com data marcada (dia do serviço e se o termo foi aceito).",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "identificar_por_cnpj",
    description: "Identifica a empresa pelo CNPJ que o cliente informou, quando o telefone não está no cadastro. Depois disso dá para consultar faturas e chamados e agendar.",
    input_schema: { type: "object", properties: { cnpj: { type: "string", description: "CNPJ como o cliente escreveu." } }, required: ["cnpj"] },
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
        resposta_parcial: { type: "string", description: "Só quando o cliente fez mais de um pedido e você já tem a resposta de parte deles: a resposta dessa parte, no padrão de escrita, sem \"algo mais?\" no fim. Vazio nos outros casos." },
        aviso_do_resto: { type: "string", description: "Só com resposta_parcial: uma frase curta dizendo que já está vendo o outro ponto (ex.: \"Sobre o valor da câmera, já estou verificando e te retorno por aqui.\")." },
        ja_respondido: { type: "string", description: "Só com resposta_parcial: para o operador, o que a resposta_parcial já resolve, em poucas palavras." },
        falta_responder: { type: "string", description: "Só com resposta_parcial: para o operador, o que o cliente pediu e ainda falta responder." },
      },
      required: ["motivo", "resumo"],
    },
  },
] as const;

export const FERRAMENTAS_FINAIS = new Set(["responder", "chamar_operador"]);

export { ROBO_NOME, ROBO_USUARIO_ID } from "./robo-usuario";

export type DecisaoAgente =
  | { acao: "responder"; texto: string }
  | { acao: "chamar_operador"; motivo: string; resumo: string; setor: string | null; mensagemAoCliente: string; parcial?: RespostaParcial | null };

/** Cliente fez mais de um pedido e o robô só sabe parte: o que ele responde já e o que fica para a equipe (28/12). */
export type RespostaParcial = { texto: string; avisoDoResto: string; jaRespondido: string; falta: string };

/** Lê a ação final pedida pela IA. Sem ação válida, chama o operador (nunca fala com o cliente no escuro). */
export function lerDecisao(nome: string | null | undefined, entrada: any): DecisaoAgente {
  if (nome === "responder") {
    const texto = String(entrada?.texto ?? "").trim();
    if (texto) return { acao: "responder", texto };
  }
  if (nome === "chamar_operador") {
    const setor = SETORES_AGENTE.find((s) => s === entrada?.setor) ?? null;
    const campo = (v: unknown) => String(v ?? "").trim();
    const textoParcial = campo(entrada?.resposta_parcial);
    return {
      acao: "chamar_operador",
      motivo: String(entrada?.motivo ?? "").trim() || "Precisa de atendimento humano",
      resumo: String(entrada?.resumo ?? "").trim(),
      setor,
      mensagemAoCliente: String(entrada?.mensagem_ao_cliente ?? "").trim(),
      ...(textoParcial ? { parcial: {
        texto: textoParcial, avisoDoResto: campo(entrada?.aviso_do_resto), jaRespondido: campo(entrada?.ja_respondido), falta: campo(entrada?.falta_responder),
      } } : {}),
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

// ---------- Mais de um pedido na mesma vez: responde o que sabe e passa o resto (28/12) ----------

/** Fim da resposta parcial quando a IA não disse o que fica para depois. */
export const AVISO_DO_RESTO = "Sobre o restante, já estou verificando e te retorno por aqui.";

/** Tira o "Posso te ajudar em algo mais?" do fim: ainda falta responder uma parte. */
function semPerguntaDeEncerramento(texto: string): string {
  const linhas = texto.trim().split("\n");
  const frases = (linhas.pop() ?? "").split(/(?<=[.!?])\s+/);
  if (perguntaDeEncerramento(frases[frases.length - 1] ?? "")) frases.pop();
  return [...linhas, frases.join(" ")].join("\n").trim();
}

/**
 * Mensagem ao cliente com a parte que o robô sabe e, no fim, o aviso de que o resto está sendo visto.
 * Null (vale a passagem comum, só com o aviso de espera) quando não há resposta parcial, quando o texto
 * não pode ir ao cliente (`respostaPermitida`) ou quando o cliente avisou de roubo ou outra urgência.
 * Não depende de o aviso de espera já ter saído neste atendimento: aqui há resposta nova para o cliente.
 */
export function mensagemParcial(
  parcial: RespostaParcial | null | undefined,
  mensagens: MensagemConversa[],
  cumprimentado: boolean,
): string | null {
  if (!parcial) return null;
  if (pendentesDoCliente(mensagens).some((m) => pedidoUrgente(String(m.transcricao || m.text || "")))) return null;
  let texto = semPerguntaDeEncerramento(ajustarMaiusculas(parcial.texto));
  if (cumprimentado) texto = tirarCumprimento(texto);
  if (!texto || !respostaPermitida(texto)) return null;
  const resto = parcial.avisoDoResto.trim();
  return `${texto}\n\n${resto && respostaPermitida(resto) ? resto : AVISO_DO_RESTO}`;
}

/**
 * Resumo para o operador quando havia resposta parcial: primeiro o que falta, depois o que o cliente já
 * recebeu. Se a resposta não saiu (barrada ou falha no envio), diz que nada foi respondido, porque o
 * resumo da IA conta com ela.
 */
export function resumoDaParcial(parcial: RespostaParcial | null | undefined, resumo: string, enviada: boolean): string {
  if (!parcial) return resumo;
  const linhas = enviada
    ? [`Falta responder: ${parcial.falta || "o restante do pedido (veja o resumo)"}`, `Já respondido ao cliente: ${parcial.jaRespondido || "parte do pedido (veja a última mensagem do robô)"}`]
    : ["Atenção: nada foi respondido ainda. Responda todos os pedidos do cliente."];
  return [linhas.join("\n"), resumo].filter(Boolean).join("\n\n");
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

/** Minutos do segundo aviso ("Cliente sem resposta há X min"): 3× o primeiro, pelo menos 15. */
export function minutosSegundoAviso(minutosPrimeiro: number | null | undefined): number {
  const m = Math.max(1, Number(minutosPrimeiro) || 5);
  return Math.max(15, m * 3);
}

/**
 * Mesmo depois do primeiro aviso ninguém da equipe escreveu? Segundo e último aviso, para o
 * responsável da conversa (`destinosSegundoAviso`), quando passaram `minutos` desde a chamada do
 * robô (até 3 h depois dela).
 */
export function precisaSegundoAviso(
  estado: EstadoAgente | null | undefined,
  mensagens: MensagemConversa[],
  minutos: number,
  agora: Date = new Date(),
): boolean {
  const e = estado ?? {};
  if (!e.pausado || !e.chamou_operador || !e.escalado_em || e.escalado_gestao_em || !e.pausado_em) return false;
  const passou = agora.getTime() - new Date(e.pausado_em).getTime();
  if (passou < Math.max(1, Number(minutos) || 15) * 60_000) return false;
  if (passou > 3 * 3600_000) return false; // chamada antiga (ex.: ficou de um dia para o outro): não avisa tarde demais
  return !mensagens.some((m) => mensagemHumana(m) && m.created_at > e.pausado_em!);
}

/**
 * Quem recebe o segundo aviso ("Cliente sem resposta há X min"): só o responsável da conversa
 * (pedido do Felipe em 21/12: admin/gestor não recebem mais esse aviso de todas as conversas).
 * Sem responsável, vai para as pessoas ativas do setor da conversa; só se o setor não tiver
 * ninguém cai na gestão, para o cliente não ficar sem ninguém avisado.
 */
export function destinosSegundoAviso(
  responsavel: string | null | undefined,
  pessoasDoSetor: string[],
  gestaoAtiva: string[],
): string[] {
  if (responsavel) return [responsavel];
  const setor = [...new Set(pessoasDoSetor.filter(Boolean))];
  if (setor.length) return setor;
  return [...new Set(gestaoAtiva.filter(Boolean))];
}

/** Quantas mensagens o cliente mandou depois de `desde` (ex.: depois que o robô chamou a equipe). */
export function mensagensDoClienteDesde(mensagens: MensagemConversa[], desde: string | null | undefined): number {
  if (!desde) return 0;
  return mensagens.filter((m) => !m.from_me && !m.is_whisper && m.created_at > desde).length;
}

/**
 * A última fala da conversa é de uma pessoa da equipe, há menos de `minutos`? Numa rodada pedida pelo
 * operador (ligou o robô com orientação), o robô espera o cliente responder em vez de falar por cima.
 */
export function equipeAcabouDeFalar(mensagens: MensagemConversa[], agora: Date = new Date(), minutos = 10): boolean {
  const ultima = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at)).pop();
  if (!ultima || !mensagemHumana(ultima)) return false;
  return agora.getTime() - Date.parse(ultima.created_at) < minutos * 60_000;
}

/**
 * Na escuta a simulação já "chamaria a equipe" neste atendimento e ninguém da equipe escreveu desde então?
 * No modo real o robô estaria pausado, então a simulação fica quieta também (uma passagem por assunto).
 */
export function simulacaoJaChamou(
  estado: EstadoAgente | null | undefined,
  mensagens: MensagemConversa[],
  agora: Date = new Date(),
): boolean {
  const em = estado?.simulou_chamada_em;
  if (!em) return false;
  if (agora.getTime() - Date.parse(em) > 12 * 3600_000) return false;
  const inicio = [...mensagens].sort((a, b) => a.created_at.localeCompare(b.created_at))[0]?.created_at ?? null;
  if (inicio && em < inicio) return false; // chamada de um atendimento anterior
  return !mensagens.some((m) => mensagemHumana(m) && m.created_at > em);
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
  notaUnica?: string | null,
): { role: "user" | "assistant"; content: string }[] {
  const h = historico.map((m) => ({ ...m }));
  const ultima = h[h.length - 1];
  const extra = String(notaUnica ?? "").trim();
  if (ultima && ultima.role === "user") {
    // Nota de uma rodada só (ex.: cliente tentou ligar, ficou horas sem resposta): vai junto da última mensagem do cliente.
    if (extra) ultima.content = `${ultima.content}\n\n[Nota interna, não é do cliente: ${extra}]`;
    return h;
  }
  if (extra) {
    return [...h, { role: "user", content: `[Nota interna, não é do cliente: ${extra}${orientacao ? ` Objetivo: ${orientacao}` : ""}. Escreva a próxima mensagem ao cliente para seguir a partir daqui.]` }];
  }
  const nota = `[Nota interna, não é do cliente: você assumiu a conversa agora${orientacao ? `. Objetivo: ${orientacao}` : ""}. Escreva a próxima mensagem ao cliente para seguir a partir daqui.]`;
  return [...h, { role: "user", content: nota }];
}

/** Mensagem de encerramento do atendimento (mensagem automática de finalização/protocolo). */
const ENCERRAMENTO = /atendimento (foi )?(finalizado|encerrado)|protocolo de atendimento/i;

/**
 * Só o atendimento atual: descarta o que veio até o último encerramento (mensagem de "atendimento finalizado"
 * da equipe, o fechamento da conversa em `fechadoEm` ou uma parada de dias). Assim o robô não retoma assunto de atendimento anterior.
 */
export function mensagensDoAtendimentoAtual(mensagens: MensagemConversa[], fechadoEm?: string | null): MensagemConversa[] {
  const ordenadas = [...mensagens].sort((a, b) => a.created_at.localeCompare(b.created_at));
  let corte = "";
  for (const m of ordenadas) {
    if (m.from_me && !m.is_whisper && ENCERRAMENTO.test(String(m.text ?? ""))) corte = m.created_at;
  }
  if (fechadoEm && fechadoEm > corte) corte = fechadoEm;
  // Atendimento antigo que ninguém finalizou: conversa parada há dias recomeça do zero.
  for (let i = 1; i < ordenadas.length; i++) {
    const parada = Date.parse(ordenadas[i].created_at) - Date.parse(ordenadas[i - 1].created_at);
    if (parada >= DIAS_NOVO_ATENDIMENTO * 86_400_000 && ordenadas[i - 1].created_at > corte) corte = ordenadas[i - 1].created_at;
  }
  if (!corte) return ordenadas;
  const depois = ordenadas.filter((m) => m.created_at > corte);
  // Conversa fechada sem nada depois (não deveria chegar aqui): mantém a última mensagem do cliente.
  return depois.length ? depois : ordenadas.slice(-1);
}

// ---------- Cumprimento, foto sem texto e "bom dia" de abertura (17/12) ----------

/** Uma conversa parada há mais que isso começa um atendimento novo (o anterior não foi finalizado). */
export const DIAS_NOVO_ATENDIMENTO = 3;

/** Texto sem acento, minúsculo, só letras e números. */
function normalizar(texto: string): string {
  return String(texto ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{1F3FB}-\u{1F3FF}]/gu, " ")
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

const SAUDACOES = /\b(bom dia+|boa tarde+|boa noite+|ola|oi+e?|ei+|opa|e ai|eai|salve|hello)\b/g;
const TEM_SAUDACAO = /\b(bom dia+|boa tarde+|boa noite+|ola|oi+e?|ei+|opa|e ai|eai|salve|tudo bem|tudo bom)\b/;
const COMO_ESTA = /\b(tudo (bem|bom|certo|joia|tranquilo|ok|otimo|em paz)|td (bem|bom|certo)|como (vai|esta|vao|estao)( (voce|vc|vcs|voces))?|blz|beleza|tranquilo|joia|bem)( sim)?(( e)? (com |contigo )?(voce|vc|vcs|voces))?\b/g;
const APRESENTACAO = /\b(aqui e|aqui quem fala e|quem fala e|aqui|meu nome e|me chamo|sou) (o |a |do |da )?[a-z]+( [a-z]+)?\b/g;
const VOCATIVOS = new Set(["pessoal", "galera", "amigo", "amiga", "amigos", "equipe", "time", "senhor", "senhora", "sr", "sra", "a", "o", "e", "td", "tudo", "pra", "voce", "vc", "voces", "vcs", "tbm", "tambem", "todos", "turma"]);

/** Mensagem que só cumprimenta ("Bom dia", "Olá, tudo bem? Aqui é a Paula"), sem pedido. */
export function ehSoCumprimento(texto: string | null | undefined): boolean {
  const bruto = String(texto ?? "").trim();
  if (!bruto) return false;
  const n = normalizar(bruto);
  if (!n || n.split(" ").length > 10) return false;
  if (!TEM_SAUDACAO.test(n)) return false;
  const resto = n.replace(APRESENTACAO, " ").replace(COMO_ESTA, " ").replace(SAUDACOES, " ")
    .split(" ").filter((w) => w && !VOCATIVOS.has(w));
  if (!resto.length) return true;
  if (/\b(obrigad|brigad|valeu|vlw|agradec)/.test(n)) return false;
  // Sobra no máximo um nome, escrito com maiúscula ("Bom dia Andreia, tudo bem?"), ou uma menção (@número).
  if (resto.length > 1) return false;
  const w = resto[0];
  if (/^\d{6,}$/.test(w)) return true;
  return bruto.split(/[^\p{L}]+/u).some((p) => /^\p{Lu}/u.test(p) && normalizar(p) === w);
}

/** O cliente perguntou como estamos ("tudo bem?", "como vai?"). */
export function perguntouComoEsta(texto: string | null | undefined): boolean {
  return /\b(tudo (bem|bom|certo|joia|tranquilo|ok)|td (bem|bom)|como (vai|esta))\b/.test(normalizar(String(texto ?? "")));
}

/** Nome com que o cliente se apresentou ("Aqui é a Paula", "meu nome é Danielle"), se houver. */
export function nomeApresentado(texto: string | null | undefined): string | null {
  const m = /(?:[Aa]qui(?: (?:é|e))?|[Mm]eu nome (?:é|e)|[Mm]e chamo)\s+(?:o |a )?([A-ZÀ-Ý][a-zà-ÿ]+)/u.exec(String(texto ?? ""));
  return m ? m[1] : null;
}

const MARCADOR_MIDIA = /^\[(imagem|image|foto|documento|document|arquivo|video|vídeo|figurinha|sticker)\]$/i;
const TIPOS_MIDIA = new Set(["image", "document", "video", "sticker", "imagem", "documento", "arquivo", "figurinha"]);

/** Foto, arquivo, vídeo ou figurinha sem legenda (não conta áudio transcrito nem localização). */
export function midiaSemTexto(m: MensagemConversa): boolean {
  const tipo = String(m.media_type ?? "").trim().toLowerCase();
  const t = String(m.text ?? "").trim();
  if (TIPOS_MIDIA.has(tipo)) return !t || MARCADOR_MIDIA.test(t);
  return !tipo && MARCADOR_MIDIA.test(t);
}

/** Mensagens do cliente depois da nossa última mensagem (robô ou equipe), sem sussurros. */
export function pendentesDoCliente(mensagens: MensagemConversa[]): MensagemConversa[] {
  const lista = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const saida: MensagemConversa[] = [];
  for (let i = lista.length - 1; i >= 0 && !lista[i].from_me; i--) saida.unshift(lista[i]);
  return saida;
}

/**
 * O cliente ainda não disse o que precisa? "midia" = mandou foto/arquivo sem explicar (com ou sem "bom dia");
 * "cumprimento" = só cumprimentou. Nos dois casos o robô espera o texto antes de responder.
 */
export function aguardandoTexto(mensagens: MensagemConversa[]): "midia" | "cumprimento" | null {
  const p = pendentesDoCliente(mensagens);
  if (!p.length) return null;
  const temMidia = p.some(midiaSemTexto);
  const resto = p.filter((m) => !midiaSemTexto(m));
  if (resto.some((m) => String(m.transcricao ?? "").trim() || String(m.media_type ?? "").trim() || !ehSoCumprimento(m.text))) return null;
  return temMidia ? "midia" : "cumprimento";
}

/** Quanto o robô espera pelo texto: depois de foto o cliente costuma mandar mais fotos e explicar. */
export function esperaPeloTexto(tipo: "midia" | "cumprimento"): number {
  return tipo === "midia" ? 120_000 : 45_000;
}

/** Tira a assinatura do atendente ("_*Flavio*_\n") do começo do texto. */
function semAssinatura(texto: string): string {
  return String(texto ?? "").replace(/^\s*_?\*[^*\n]+\*_?\s*\n/, "").trim();
}

const COMECA_COM_CUMPRIMENTO = /^\s*(bom dia|boa tarde|boa noite|ol[aá]|oi)(?!\p{L})/iu;

/** Texto nosso que abre com cumprimento ("Boa tarde, Thiago", "Olá Paula, tudo ótimo"). */
export function comecaComCumprimento(texto: string | null | undefined): boolean {
  return COMECA_COM_CUMPRIMENTO.test(semAssinatura(String(texto ?? "")));
}

/**
 * O cliente já foi cumprimentado neste atendimento: o robô já cumprimentou (estado, inclusive na
 * simulação) ou alguém nosso (robô ou equipe) já mandou mensagem que abre com cumprimento.
 */
export function jaCumprimentou(estado: EstadoAgente | null | undefined, mensagens: MensagemConversa[]): boolean {
  const inicio = [...mensagens].sort((a, b) => a.created_at.localeCompare(b.created_at))[0]?.created_at ?? null;
  const em = estado?.cumprimentou_em;
  if (em && (!inicio || em >= inicio)) return true;
  return mensagens.some((m) => m.from_me && !m.is_whisper && comecaComCumprimento(m.text));
}

const CUMPRIMENTO_NO_INICIO = /^\s*(?:bom dia|boa tarde|boa noite|ol[aá]|oi)(?!\p{L})[\s,.!]*/iu;
/** Nome logo depois do cumprimento, só quando fecha a saudação ("Thiago," / "Paula!" / "Thiago" no fim da linha / "Paula, tudo"). */
const NOME_DO_CUMPRIMENTO = /^[A-ZÀ-Ý][\p{L}]+(?:[,.!]+\s*|\s*$|(?=\s+tudo\b))/u;
const RESPOSTA_COMO_ESTA = /^\s*(?:e\s+)?(?:tudo\s+(?:bem|ótimo|otimo|joia|certo|tranquilo|ok)(?:\s+sim)?(?:\s+por\s+aqui)?|(?:estou|estamos)\s+bem(?:\s+sim)?)(?:\s*,?\s*e\s+(?:com\s+)?(?:você|voce|vc)\s*\??|\s*[,.!?]+|\s*$)\s*/iu;

/**
 * Tira do começo da resposta o cumprimento e o "tudo bem sim, e você?" quando o cliente já foi
 * cumprimentado. "Boa tarde, tudo bem sim.\nCerto, o endereço..." → "Certo, o endereço...".
 * Devolve "" quando a resposta era só cumprimento.
 */
export function tirarCumprimento(texto: string): string {
  let linhas = String(texto ?? "").split("\n");
  for (let volta = 0; volta < 3 && linhas.length; volta++) {
    const antes = linhas[0];
    let l = antes;
    const c = CUMPRIMENTO_NO_INICIO.exec(l);
    if (c) {
      l = l.slice(c[0].length);
      const n = NOME_DO_CUMPRIMENTO.exec(l);
      if (n) l = l.slice(n[0].length);
    }
    l = l.replace(RESPOSTA_COMO_ESTA, "").trim();
    if (l === antes.trim()) break;
    if (l) { linhas[0] = l; break; }
    linhas = linhas.slice(1);
  }
  const out = linhas.join("\n").trim();
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : "";
}

/** Resposta curta a um cliente que só cumprimentou: abre a conversa, nunca se despede. */
export function respostaAoCumprimento(p: {
  semente: string;
  agora?: Date;
  nome?: string | null;
  perguntouComoEsta?: boolean;
  jaCumprimentou?: boolean;
}): string {
  const agora = p.agora ?? new Date();
  const hora = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(agora));
  const periodo = hora < 12 ? "Bom dia" : hora < 18 ? "Boa tarde" : "Boa noite";
  let h = 0;
  for (const ch of `${p.semente}|${agora.toISOString().slice(0, 10)}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const pergunta = ["Em que posso ajudar?", "Como posso te ajudar?", "Me conta, em que posso ajudar?"][h % 3];
  if (p.jaCumprimentou) return pergunta;
  const nome = String(p.nome ?? "").trim();
  const abre = `${periodo}${nome ? `, ${nome}` : ""}!`;
  const como = p.perguntouComoEsta ? (h % 2 ? " Tudo bem sim, e com você?" : " Tudo ótimo, e você?") : "";
  return `${abre}${como} ${pergunta}`;
}

// ---------- O robô volta sozinho, ligação recebida e cobrança do cliente (18/12) ----------

/** Aviso automático do WhatsApp de que o número não aceita ligações (não é resposta da equipe). */
export function avisoDeLigacao(texto: string | null | undefined): boolean {
  return /nao aceita (as |a |nossas |nenhuma )?(ligac|chamad)/.test(normalizar(String(texto ?? "")));
}

/** Resposta de verdade da equipe: o robô, sussurros, mensagens automáticas e o aviso de ligação não contam. */
export function respostaRealDaEquipe(m: MensagemConversa): boolean {
  return respostaDaEquipe(m) && !avisoDeLigacao(m.text);
}

/**
 * Desde quando o cliente espera resposta da equipe: horário da primeira mensagem do cliente depois da última
 * resposta de verdade da equipe. Null quando ninguém espera: a última palavra foi da equipe, o cliente só
 * confirmou ou agradeceu, ou o robô está conduzindo a conversa (última mensagem é do robô sem ter chamado ninguém).
 */
export function clienteSemRespostaDesde(
  mensagens: MensagemConversa[],
  estado?: EstadoAgente | null,
): string | null {
  const lista = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!lista.length) return null;
  let ultimaEquipe = -1;
  lista.forEach((m, i) => { if (respostaRealDaEquipe(m)) ultimaEquipe = i; });
  const depois = lista.slice(ultimaEquipe + 1);
  const primeira = depois.find((m) => !m.from_me);
  if (!primeira) return null;
  const ultima = lista[lista.length - 1];
  const esperando = !ultima.from_me
    || avisoDeLigacao(ultima.text)
    || (!!ultima.is_bot_message && !!estado?.pausado && !!estado?.chamou_operador);
  if (!esperando) return null;
  if (!ultima.from_me && fechamentoDoCliente(lista)) return null;
  return primeira.created_at;
}

/** Pausas feitas por um operador que entrou ou assumiu a conversa (o robô pode voltar se ele sair sem resolver). */
export function pausadoPeloOperador(estado: EstadoAgente | null | undefined): boolean {
  const motivo = String(estado?.motivo ?? "");
  return !!estado?.pausado && (motivo === "Operador entrou na conversa" || motivo === "Operador assumiu a conversa");
}

export type RetomadaConfig = {
  /** Minutos de espera sem resposta da equipe para o robô entrar sozinho (vazio ou 0 = desligado). */
  minutosEspera?: number | null;
  /** Minutos de espera para o robô voltar depois que o operador entrou e parou de responder (vazio ou 0 = desligado). */
  minutosOperador?: number | null;
};

/**
 * O robô deve voltar (ou entrar) sozinho nesta conversa? Devolve qual regra vale e desde quando o cliente espera.
 * - "operador": o robô estava ligado, um operador entrou ou assumiu e saiu sem responder ao cliente por X minutos.
 * - "espera": o cliente está há X minutos sem resposta da equipe (robô desligado ou parado depois de chamar alguém).
 * Uma vez por espera (`retomou_de`); esperas de mais de 3 dias são atendimento antigo e ficam de fora.
 */
export function precisaRetomar(
  mensagens: MensagemConversa[],
  estado: EstadoAgente | null | undefined,
  roboLigado: boolean,
  cfg: RetomadaConfig,
  agora: Date = new Date(),
): { regra: "operador" | "espera"; desde: string; minutos: number } | null {
  const desde = clienteSemRespostaDesde(mensagens, estado);
  if (!desde || estado?.retomou_de === desde) return null;
  const minutos = Math.floor((agora.getTime() - Date.parse(desde)) / 60_000);
  if (minutos > DIAS_NOVO_ATENDIMENTO * 24 * 60) return null;
  // A equipe está no meio de um processo: o robô não atravessa (21/12).
  if (agendamentoEmAndamento(mensagens) || equipeEmTeste(mensagens, agora)) return null;
  const doOperador = Number(cfg.minutosOperador ?? 0) || 0;
  if (roboLigado && doOperador > 0 && pausadoPeloOperador(estado) && minutos >= doOperador) {
    return { regra: "operador", desde, minutos };
  }
  const espera = Number(cfg.minutosEspera ?? 0) || 0;
  if (espera > 0 && minutos >= espera) {
    // Robô ligado e conversando normalmente não precisa ser "ligado": só entra se estiver desligado ou parado.
    if (roboLigado && !estado?.pausado) return null;
    return { regra: "espera", desde, minutos };
  }
  return null;
}

/** Nota interna para a rodada em que o robô volta sozinho. */
export function notaDaRetomada(regra: "operador" | "espera" | "ligacao", minutos = 0): string {
  if (regra === "ligacao") {
    return "o cliente tentou ligar pelo WhatsApp e recebeu o aviso automático de que este número não aceita ligações. Cumprimente, diga que pode ajudar por aqui e pergunte em uma frase do que ele precisa, sem repetir o aviso. Se o assunto da conversa já estiver claro nas mensagens acima, siga a partir dele";
  }
  const espera = minutos >= 120 ? `${Math.floor(minutos / 60)} horas` : `${minutos} minutos`;
  return regra === "operador"
    ? `o atendente que estava nesta conversa saiu sem responder ao cliente, que espera há ${espera}. Peça desculpas pela demora em uma frase e siga o atendimento a partir do ponto em que parou`
    : `o cliente está há ${espera} sem resposta da equipe. Peça desculpas pela demora em uma frase e siga o atendimento a partir do que ele pediu`;
}

/** Final de 8 dígitos do telefone (compara números com e sem DDI/9), ou null para números curtos. */
export function finalDoTelefone(telefone: string | null | undefined): string | null {
  const d = String(telefone ?? "").replace(/\D/g, "");
  return d.length >= 8 ? d.slice(-8) : null;
}

export type ConversaParaRetomar = {
  phone: string | null;
  contact_name?: string | null;
  sector_name?: string | null;
  status?: string | null;
};

/**
 * Por que o robô NÃO pode entrar sozinho nesta conversa (null = pode). Fica de fora quem não é cliente
 * esperando atendimento: grupos, o setor Comercial, contatos que o nome marca como técnico ou do Seu
 * Instalador, e números do cadastro de técnicos, de fornecedores, da equipe ou de oportunidades em
 * negociação (`bloqueados`, finais de 8 dígitos). Vale também no canal do Seu Instalador (18/12). Também respeita o operador que desligou o robô neste atendimento.
 */
/**
 * Conversa de grupo pelo telefone salvo. A Z-API grava grupos como "120363402025129913-" (id + hífen)
 * ou "553194730315-1592946780" (formato antigo); também aceita "-group" e "@g.us" (18/12).
 */
export function ehGrupo(phone: unknown): boolean {
  const raw = String(phone ?? "").trim();
  if (/-group$|@g\.us$/i.test(raw) || raw.includes("-")) return true;
  return raw.replace(/\D/g, "").length > 15;
}

export function motivoParaNaoRetomar(
  c: ConversaParaRetomar,
  bloqueados: Map<string, string>,
  estado?: EstadoAgente | null,
  inicioDoAtendimento?: string | null,
): string | null {
  const fone = String(c.phone ?? "");
  if (ehGrupo(fone)) return "grupo";
  if (String(c.status ?? "") === "finalizado") return "conversa finalizada";
  if (normalizar(String(c.sector_name ?? "")) === "comercial") return "setor Comercial";
  if (/^\s*(t[eé]c|t[eé]cnico)(?![\p{L}])/iu.test(String(c.contact_name ?? ""))) return "técnico";
  const nome = normalizar(String(c.contact_name ?? ""));
  // "Guilherme | técnico", "TS - Planejamento Técnico": técnico em qualquer parte do nome (18/12).
  if (/(^|[^\p{L}])tecnic[oa]s?($|[^\p{L}])/u.test(nome)) return "técnico";
  // Contatos salvos como "Nome / Seu Instalador" são técnicos e parceiros do Seu Instalador (18/12).
  if (nome.replace(/\s+/g, "").includes("seuinstalador")) return "contato do Seu Instalador";
  const final = finalDoTelefone(fone);
  if (!final) return "telefone curto";
  const lista = bloqueados.get(final);
  if (lista) return lista;
  if (estado?.desligado_em && (!inicioDoAtendimento || estado.desligado_em >= inicioDoAtendimento)) return "operador desligou o robô";
  return null;
}

/**
 * A mensagem termina numa pergunta que pede resposta do cliente? Não conta a pergunta só de cortesia
 * ("tudo bem?", "ok?", "certo?") no fim de um aviso, nem o aviso de espera.
 */
export function perguntaDeVerdade(texto: string | null | undefined): boolean {
  const t = semAssinatura(String(texto ?? "")).trim();
  if (!/\?[\s\p{Extended_Pictographic}\u{FE0F}]*$/u.test(t)) return false;
  if (t === AVISO_ESPERA) return false;
  const frases = t.split(/(?<=[.!?])\s+|\n+/).map((f) => f.trim()).filter(Boolean);
  const ultima = normalizarConfirmacao(frases[frases.length - 1] ?? "");
  const pedaco = normalizarConfirmacao(t.split(/[,;\n]/).pop() ?? "");
  const cortesia = /^(tudo (bem|bom|certo|ok)|ok|certo|combinado|pode ser|beleza|blz|ta bom|tudo bem pra (voce|vc))$/;
  if (cortesia.test(pedaco) || cortesia.test(ultima)) return false;
  return true;
}

export const COBRANCA_TEXTO = "Conseguiu ver minha pergunta acima? Fico no aguardo para seguir com o seu atendimento.";
/** Segunda cobrança e aviso de inatividade do robô (23/12). */
export const COBRANCA_TEXTO_2 = "Ainda está por aí? Assim que puder, me responda para eu seguir com o seu atendimento.";
export const INATIVIDADE_ROBO_TEXTO = "Como não tive retorno, vou encerrar este atendimento em alguns minutos. Se precisar, é só me chamar por aqui que eu continuo.";
/** Sequência quando o cliente não responde a uma pergunta do robô: quantas cobranças e os minutos até o aviso e até encerrar. */
export const SEQUENCIA_SEM_RESPOSTA = { cobrancas: 2, minutosInatividade: 10, minutosEncerrar: 10 };

export type PassoSemResposta = { passo: "cobrar" | "inatividade" | "encerrar"; pergunta: string; texto: string | null; cobrancas: number };

/**
 * Cliente parou de responder a uma pergunta do robô (23/12): cobra 2 vezes a cada `minutos`, depois manda
 * o aviso de inatividade e, sem resposta, encerra. Qualquer mensagem do cliente ou da equipe interrompe,
 * e conversa que passou para a equipe não entra.
 */
export function proximoPassoSemResposta(
  mensagens: MensagemConversa[],
  estado: EstadoAgente | null | undefined,
  minutos: number,
  agora: Date = new Date(),
  ignorar: string[] = [],
  seq = SEQUENCIA_SEM_RESPOSTA,
): PassoSemResposta | null {
  if (!(minutos > 0) || estado?.pausado || estado?.chamou_operador) return null;
  const ultima = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at)).pop();
  if (!ultima || !ultima.from_me || !ultima.is_bot_message) return null;
  const texto = semAssinatura(String(ultima.text ?? "")).trim();
  const passou = agora.getTime() - Date.parse(ultima.created_at);
  if (passou > 2 * 3600_000) return null;
  const pergunta = estado?.cobrou_de ?? null;
  const feitas = estado?.cobrancas ?? (pergunta ? 1 : 0);
  if (texto === INATIVIDADE_ROBO_TEXTO) {
    return pergunta && passou >= seq.minutosEncerrar * 60_000 ? { passo: "encerrar", pergunta, texto: null, cobrancas: feitas } : null;
  }
  if (texto === COBRANCA_TEXTO || texto === COBRANCA_TEXTO_2) {
    if (!pergunta) return null;
    if (feitas < seq.cobrancas) return passou >= minutos * 60_000 ? { passo: "cobrar", pergunta, texto: COBRANCA_TEXTO_2, cobrancas: feitas + 1 } : null;
    return passou >= seq.minutosInatividade * 60_000 ? { passo: "inatividade", pergunta, texto: INATIVIDADE_ROBO_TEXTO, cobrancas: feitas } : null;
  }
  const de = precisaCobrarCliente(mensagens, estado, minutos, agora, ignorar);
  return de ? { passo: "cobrar", pergunta: de, texto: COBRANCA_TEXTO, cobrancas: 1 } : null;
}

/**
 * O robô perguntou algo ao cliente e ele não respondeu em `minutos`: devolve o horário da pergunta (uma
 * cobrança por pergunta). Só vale quando a última mensagem é do robô e termina em pergunta, e por até 2 horas.
 */
export function precisaCobrarCliente(
  mensagens: MensagemConversa[],
  estado: EstadoAgente | null | undefined,
  minutos: number,
  agora: Date = new Date(),
  /** Textos automáticos que não são pergunta do robô (ex.: a mensagem de inatividade), 21/12. */
  ignorar: string[] = [],
): string | null {
  if (!(minutos > 0) || estado?.pausado) return null;
  const ultima = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at)).pop();
  if (!ultima || !ultima.from_me || !ultima.is_bot_message) return null;
  const textoUltima = semAssinatura(String(ultima.text ?? "")).trim();
  if (textoUltima === COBRANCA_TEXTO) return null;
  if (ignorar.some((t) => String(t ?? "").trim() && String(t).trim() === textoUltima)) return null;
  // "...e já te atualizo por aqui, tudo bem?", "Só um minutinho...": aviso com "tudo bem?" no fim não é
  // pergunta que o cliente precise responder (22/12).
  if (!perguntaDeVerdade(textoUltima)) return null;
  if (!/\?[\s\p{Extended_Pictographic}\u{FE0F}]*$/u.test(semAssinatura(String(ultima.text ?? "")).trim())) return null;
  if (estado?.cobrou_de === ultima.created_at) return null;
  const passou = agora.getTime() - Date.parse(ultima.created_at);
  if (passou < minutos * 60_000 || passou > 2 * 3600_000) return null;
  return ultima.created_at;
}


// ---------- Correções de 21/12: processo da equipe em andamento, endereço ----------

/** Mensagens automáticas do termo e do agendamento ("✅ Termo de Manutenção ACEITO", "montando sua programação"). */
const AGENDAMENTO_EM_CURSO = /termo de (instala\w+|manuten\w+|retirada)\b.*\baceito\b|montando sua programa/;

/**
 * O cliente já aceitou o termo e o Agendamento está montando a programação: o robô não entra sozinho
 * pedindo de novo endereço ou datas (vale no atendimento atual, até a equipe confirmar).
 */
export function agendamentoEmAndamento(mensagens: MensagemConversa[]): boolean {
  return mensagens.some((m) => m.from_me && !m.is_whisper && AGENDAMENTO_EM_CURSO.test(normalizarConfirmacao(String(m.text ?? ""))));
}

const PEDIDO_DE_TESTE = /\b(lig(ue|ar|a|uem|arem)|passe|passar|passa|teste\w*|testar|validar|validando|verificando|reset\w*|ignicao|crach\w*|button|ibutton|leitora?|led\w*|desligue|desliga|desligar)\b/;

/**
 * A equipe está no meio de um teste técnico com o cliente (pediu para ligar o veículo, passar o crachá,
 * está verificando): o robô não entra sozinho nas 3 horas seguintes à última fala da equipe.
 */
export function equipeEmTeste(mensagens: MensagemConversa[], agora: Date = new Date()): boolean {
  const lista = [...mensagens].filter((m) => !m.is_whisper).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const ultimaEquipe = [...lista].reverse().find((m) => respostaRealDaEquipe(m));
  if (!ultimaEquipe) return false;
  if (agora.getTime() - Date.parse(ultimaEquipe.created_at) > 3 * 3600_000) return false;
  const recentes = lista.filter((m) => respostaRealDaEquipe(m) && Date.parse(m.created_at) >= Date.parse(ultimaEquipe.created_at) - 3600_000);
  return recentes.some((m) => PEDIDO_DE_TESTE.test(normalizarConfirmacao(String(m.text ?? ""))));
}

/** Endereço com rua (ou avenida etc.), número e bairro ou cidade: dá para seguir sem o mapa. */
export function enderecoCompleto(endereco: string | null | undefined): boolean {
  const n = normalizarConfirmacao(String(endereco ?? ""));
  if (n.length < 15) return false;
  const temLogradouro = /\b(rua|r|av|avenida|al|alameda|rod|rodovia|estrada|est|travessa|tv|praca|pc|br|mg|via|beco|largo)\b/.test(n);
  const temNumero = /\b\d{1,5}\b/.test(n);
  const partes = String(endereco ?? "").split(/[,\-–/\n]|\bB:/).map((x) => x.trim()).filter(Boolean);
  return temLogradouro && temNumero && (partes.length >= 3 || /\b\d{5} ?\d{3}\b/.test(n));
}

/**
 * Versões do endereço para o mapa, da original à mais limpa: sem complemento ("ap. 402", "sala 3",
 * "bloco B"), sem rótulos ("B:", "nº", "CEP:") e com ", MG, Brasil" quando não diz o estado.
 */
export function variacoesEndereco(endereco: string): string[] {
  const original = String(endereco ?? "").trim();
  if (!original) return [];
  const limpo = semLinks(original)
    .replace(/\b(ap|apt|apto|apartamento|sala|sl|bloco|bl|casa|loja|lj|fundos|andar|conj|conjunto)\.?\s*[\w-]*\d[\w-]*/gi, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\bB\s*:/g, ", ")
    .replace(/\bn[º°o]\.?\s*/gi, " ")
    .replace(/\bCEP\s*:?/gi, " ")
    .replace(/\b\d{5}-?\d{3}\b/g, " ")
    .replace(/\b(brasil|brazil)\b/gi, " ")
    // Hífen com espaço ("Prado - BH", "Atlântico- BH") separa partes; o de rodovia ("MG-30") fica (22/12).
    .replace(/\s*[–/]\s*|\s+-\s*|\s*-\s+/g, ", ")
    .replace(/\s*,\s*(,\s*)+/g, ", ")
    .replace(/\s+/g, " ")
    .replace(/^[,\s]+|[,\s]+$/g, "");
  const temUf = /\b(MG|SP|RJ|ES|BA|GO|DF|PR|SC|RS|MT|MS|PA|AM|MA|PI|CE|RN|PB|PE|AL|SE|TO|RO|AC|AP|RR|minas gerais)\b/i.test(limpo);
  const cep = original.match(/\b\d{5}-?\d{3}\b/)?.[0];
  const bairro = bairroECidade(original);
  const lista = [
    linkMaps(original) ? null : original, limpo, temUf ? null : `${limpo}, MG, Brasil`,
    bairro, cep ? `${cep}, Brasil` : null,
  ];
  return [...new Set(lista.filter((x): x is string => !!x && x.length >= 5))];
}

/** Sem links (o link do Maps é lido à parte). */
function semLinks(texto: string): string {
  return String(texto ?? "").replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim();
}

const UFS = /^(mg|sp|rj|es|ba|go|df|pr|sc|rs|mt|ms|pa|am|ma|pi|ce|rn|pb|pe|al|se|to|ro|ac|ap|rr|minas gerais|brasil|brazil)$/i;

/**
 * Só bairro e cidade (com o estado), para achar ao menos a região quando o mapa não acha a rua:
 * "Rua Mar Jônico, 95, Serra Verde, Belo Horizonte" → "Serra Verde, Belo Horizonte, MG, Brasil";
 * sem vírgulas, usa o que vem depois do número ("…n°95 serra verde Belo Horizonte"). 22/12.
 */
export function bairroECidade(endereco: string | null | undefined): string | null {
  const texto = semLinks(String(endereco ?? ""))
    .replace(/\([^)]*\)/g, " ")
    .replace(/\bCEP\s*:?\s*/gi, " ")
    .replace(/\b\d{5}-?\d{3}\b/g, " ")
    .replace(/\bB\s*:/g, ", ")
    .replace(/\bbairro\s+/gi, "");
  const uf = texto.match(/(?:^|[\s,\-–/])(MG|SP|RJ|ES|BA|GO|DF|PR|SC|RS|MT|MS)(?=$|[\s,.])/i)?.[1]?.toUpperCase() ?? "MG";
  const partes = texto.split(/\s*[,–/]\s*|\s+-\s*|\s*-\s+/).map((x) => x.trim()).filter(Boolean)
    .filter((x) => !UFS.test(x) && !/^\d+[a-z]?$/i.test(x) && !/^(n[º°o]\.?\s*)?\d/i.test(x));
  let nomes: string[] = [];
  if (partes.length >= 3) {
    nomes = partes.slice(-2);
  } else {
    const depoisDoNumero = texto.match(/\d+[a-z]?\b[\s,.-]+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s.]+)$/)?.[1]?.trim();
    if (depoisDoNumero && depoisDoNumero.split(/\s+/).length >= 2) nomes = [depoisDoNumero.replace(/\s+(mg|sp|rj|es)$/i, "")];
  }
  nomes = nomes.filter((x) => !/^(rua|r\.|av|avenida|rodovia|estrada|travessa|alameda)\b/i.test(x));
  if (!nomes.length) return null;
  return `${nomes.join(", ")}, ${uf}, Brasil`;
}

/** Primeiro link do Google Maps na mensagem (maps.app.goo.gl, goo.gl/maps, google.com/maps). */
export function linkMaps(texto: string | null | undefined): string | null {
  const m = String(texto ?? "").match(/https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)[^\s)]*/i);
  return m ? m[0].replace(/[.,;]+$/, "") : null;
}

/**
 * Coordenadas dentro de um endereço do Google Maps já aberto: "!3d-19.95!4d-44.03" (o ponto do lugar),
 * "@-19.95,-44.03,17z", "?q=-19.95,-44.03", "ll=", "query=", "destination=". Também lê o link de
 * consentimento do Google (o endereço real vem em "continue=").
 */
export function coordenadasDoLinkMaps(url: string | null | undefined): { lat: number; lng: number } | null {
  let u = String(url ?? "");
  for (let i = 0; i < 3; i++) { try { const d = decodeURIComponent(u); if (d === u) break; u = d; } catch { break; } }
  const num = "(-?\\d{1,2}\\.\\d+)";
  const padroes = [
    new RegExp(`!3d${num}!4d(-?\\d{1,3}\\.\\d+)`),
    new RegExp(`[?&](?:q|ll|query|destination|center|daddr)=(?:loc:)?${num},\\s*\\+?(-?\\d{1,3}\\.\\d+)`),
    new RegExp(`/@${num},(-?\\d{1,3}\\.\\d+)`),
    new RegExp(`/maps/(?:search|place|dir)/(?:[^/]*/)?${num},\\s*\\+?(-?\\d{1,3}\\.\\d+)`),
  ];
  for (const re of padroes) {
    const m = u.match(re);
    if (!m) continue;
    const lat = Number(m[1]); const lng = Number(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) return { lat, lng };
  }
  return null;
}

/** Nome do lugar num endereço do Maps ("/maps/place/Oficina+do+Kledin/…"), para buscar quando não há coordenadas. */
export function lugarDoLinkMaps(url: string | null | undefined): string | null {
  let u = String(url ?? "");
  try { u = decodeURIComponent(u); } catch { /* segue */ }
  const m = u.match(/\/maps\/(?:place|search)\/([^/@?]+)/);
  const nome = m?.[1]?.replace(/\+/g, " ").trim();
  return nome && !/^-?\d/.test(nome) ? nome : null;
}


// ---------- 22/12: cliente reconhecido pelos chamados ----------

/**
 * Empresa do contato pelos chamados abertos com o telefone dele, quando o número não está no cadastro de
 * telefones da empresa (ex.: Fóssil Limpeza, 22/12). Só vale quando todos os chamados recentes desse
 * telefone são da mesma empresa; com empresas diferentes (técnico, parceiro) devolve null.
 */
export function empresaDosChamados(
  chamados: { company_id: string | null; contact_name?: string | null; created_at?: string | null }[],
): { empresaId: string; contato: string | null } | null {
  const comEmpresa = chamados.filter((c) => !!c.company_id);
  const empresas = new Set(comEmpresa.map((c) => c.company_id));
  if (empresas.size !== 1) return null;
  const recente = [...comEmpresa].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0];
  // "Talita l Fossil Limpeza" / "Talita | Fossil" → "Talita"
  const nome = String(recente.contact_name ?? "").split(/\s+[l|I/–-]\s+|\s*\|\s*/)[0].trim();
  return { empresaId: recente.company_id as string, contato: nome || null };
}
