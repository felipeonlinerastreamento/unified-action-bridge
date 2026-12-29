/**
 * Respostas simples do robô nas conversas em que ele NÃO está habilitado (só Online, 28/12).
 *
 * Com o robô em escuta ele só simula. Aqui ficam as poucas exceções em que ele pode falar, uma por
 * assunto e cada uma com a própria chave (`robo_simples_assuntos`, vazia = desligado). Nada de IA:
 * a regra é estreita, o texto é o cumprimento que já está no ar ou a resposta aprovada no cadastro.
 * Na dúvida, fica quieto e a equipe atende como hoje. Regras puras, sem banco.
 */
import {
  aguardandoTexto,
  comecaComCumprimento,
  mensagemHumana,
  pedidoUrgente,
  respostaDaEquipe,
  type EstadoAgente,
  type MensagemConversa,
} from "./robo-agente";

export type AssuntoSimples = "cumprimento" | "acesso" | "sem_posicao";

/** `regra`: nome da resposta aprovada em bot_auto_reply_rules (sem ela ligada, o robô não responde). */
export const ASSUNTOS_SIMPLES: { key: AssuntoSimples; nome: string; exemplo: string; regra: string | null }[] = [
  { key: "cumprimento", nome: "Cliente só cumprimentou", exemplo: "\"Bom dia, tudo bem?\": o robô cumprimenta, pergunta em que pode ajudar e passa a conversa para a equipe.", regra: null },
  { key: "acesso", nome: "Senha ou acesso ao sistema", exemplo: "\"Esqueci minha senha\": o robô pede o e-mail ou usuário e a equipe segue.", regra: "Suporte ao app / senha" },
  { key: "sem_posicao", nome: "Veículo não aparece ou não comunica", exemplo: "\"Não consigo rastrear a moto\": o robô pede a placa e a equipe segue.", regra: "Equipamento sem comunicação" },
];

/** Respostas simples por atendimento: depois disso, só a equipe. */
export const MAX_SIMPLES = 2;
/** Espera o cliente terminar de escrever (e dá a vez ao atendente) antes de responder. */
export const ESPERA_SIMPLES_MS = 45_000;

const semAcento = (t: string) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const textoDe = (m: MensagemConversa) => String(m.transcricao || m.text || "");

export function lerAssuntosSimples(v: unknown): AssuntoSimples[] {
  const lista = Array.isArray(v) ? v : [];
  return ASSUNTOS_SIMPLES.map((a) => a.key).filter((k) => lista.includes(k));
}

/** Roubo, emergência, reclamação, dinheiro, contrato ou cancelamento: sempre com a equipe. */
const DA_EQUIPE = new RegExp([
  "roub", "robar", "robad", "furt", "assalt", "sequestr", "sumi(u|da|do)", "panico", "sirene", "alarme", "apit", "acident", "socorro", "urgen", "emergenc", "policia",
  "bloque", "desliga", "cancel", "rescis", "encerrar", "desist", "retira", "reclam", "absurdo", "descaso", "palhacad", "pessim", "procon", "advogad", "processo", "insatisf",
  "negoci", "descont", "valor", "preco", "orcament", "quanto custa", "cobranc", "cobrand", "multa", "contrato", "boleto", "fatura", "pagamento", "reembols", "estorn", "nota fiscal",
  "ninguem (me )?respond", "ninguem (me )?atend", "sem retorno", "algum retorno", "aguardando", "ate agora", "de novo", "novamente", "outra vez",
].map((p) => `\\b${p}`).join("|"));

export function assuntoDaEquipe(texto: string): boolean {
  return pedidoUrgente(texto) || DA_EQUIPE.test(semAcento(texto));
}

const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;
const PLACA = /\b[a-z]{3}[\s-]?\d[a-z0-9]\d{2}\b/i;

const ACESSO = [
  /\b(esqueci|perdi|resetar|redefinir|recuperar|trocar|mudar)\b.{0,25}\b(senha|login)\b/,
  /\bsenha\b.{0,30}\b(nao (funciona|entra|esta entrando)|invalida|incorreta|expirou|errada)\b/,
  /\b(estou|estamos|to|fiquei|ficamos) sem (o )?(acesso|login|senha)\b/,
  /\bnao (consigo|estou conseguindo|to conseguindo|conseguimos) (entrar|acessar|logar|fazer (o )?login)\b.{0,25}\b(sistema|site|plataforma|app|aplicativo|portal|conta)\b/,
  /\b(solicitar|preciso d[eo]|gostaria d[eo]|criar|liberar)\b.{0,12}\bmeu (acesso|login|usuario)\b/,
];

const VEICULO = "(veiculo|carro|moto|caminhao|caminhonete|van|onibus|maquina|trator|rastreador|frota|carros|veiculos|motos|rastreadores|placa)";
const SEM_POSICAO = [
  new RegExp(`\\bnao (estou |to |estamos )?(consigo|conseguindo|conseguimos)\\b.{0,30}\\b(rastrear|localizar|visualiza\\w*|ver)\\b.{0,30}\\b${VEICULO}\\b`),
  new RegExp(`\\b${VEICULO}\\b.{0,40}\\b(sem (comunicacao|comunicar|sinal|atualizar|posicao)|nao (esta |estao )?(comunica\\w*|atualiza\\w*|aparec\\w*))\\b`),
  /\brastreador(es)?\b.{0,40}\bnao (esta|estao) funcionando\b|\brastreador(es)? de nenhum\b.{0,30}\bfuncionando\b/,
];

/** Cumprimentos que sozinhos seriam ambíguos ("tudo certo" também é confirmação), mas valem na abertura da conversa. */
const ABERTURA = /^(tudo (certo|joia|tranquilo|ok|em paz)( (com )?(voce|vc|vcs|voces))?|como (vai|vao|esta|estao)( (voce|vc|vcs|voces))?|(oi |ola )?tem alguem ai|alo+|hola|buen[oa]s? (dias?|tardes?|noches?))$/;

/** O cliente só cumprimentou desde o começo do atendimento? */
function soCumprimentos(doCliente: MensagemConversa[]): boolean {
  if (doCliente.some((m) => String(m.media_type ?? "").trim())) return false;
  const resto = doCliente.filter((m) => !ABERTURA.test(semAcento(textoDe(m)).replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim()));
  return !resto.length || aguardandoTexto(resto) === "cumprimento";
}

/** Assunto simples do que o cliente escreveu neste atendimento, ou null (fica com a equipe). */
export function assuntoSimples(mensagens: MensagemConversa[]): AssuntoSimples | null {
  const doCliente = mensagens.filter((m) => !m.from_me);
  if (!doCliente.length) return null;
  const tudo = doCliente.map(textoDe).join("\n");
  if (assuntoDaEquipe(tudo)) return null;
  // Só cumprimentos desde o começo do atendimento (não vale o "bom dia" de quem já fez um pedido).
  if (soCumprimentos(doCliente)) return "cumprimento";
  // Foto, vídeo, arquivo ou áudio junto do pedido: a equipe precisa ver.
  if (doCliente.some((m) => String(m.media_type ?? "").trim())) return null;
  if (tudo.length > 300) return null;
  const t = semAcento(tudo).replace(/\s+/g, " ");
  if (ACESSO.some((r) => r.test(t))) return EMAIL.test(tudo) ? null : "acesso";
  if (SEM_POSICAO.some((r) => r.test(t))) return PLACA.test(tudo) ? null : "sem_posicao";
  return null;
}

/**
 * O robô pode dar a resposta simples agora? Devolve o assunto, ou null. Fica quieto quando alguém da equipe
 * já falou neste atendimento, quando um atendente desligou o robô ou assumiu a conversa, quando ele já chamou
 * a equipe e depois de `MAX_SIMPLES` respostas (nunca duas do mesmo assunto).
 */
export function podeResponderSimples(p: {
  /** Mensagens só do atendimento atual. */
  mensagens: MensagemConversa[];
  estado: EstadoAgente | null | undefined;
  ligados: AssuntoSimples[];
}): AssuntoSimples | null {
  if (!p.ligados.length || !p.mensagens.length) return null;
  const lista = [...p.mensagens].sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (lista[lista.length - 1].from_me && !lista[lista.length - 1].is_whisper) return null;
  if (lista.some((m) => mensagemHumana(m) || respostaDaEquipe(m))) return null;
  const inicio = lista[0].created_at;
  const e = p.estado ?? {};
  const nesteAtendimento = (em?: string | null) => !!em && em >= inicio;
  if (nesteAtendimento(e.desligado_em)) return null;
  if (e.pausado && (!e.pausado_em || nesteAtendimento(e.pausado_em))) return null;
  const feitas = nesteAtendimento(e.simples_em) ? e.simples ?? [] : [];
  if (feitas.length >= MAX_SIMPLES) return null;
  const assunto = assuntoSimples(lista);
  if (!assunto || !p.ligados.includes(assunto) || feitas.includes(assunto)) return null;
  return assunto;
}

/** Motivo que a equipe vê quando o robô cumprimentou, perguntou e passou a conversa (29/12). */
export const MOTIVO_CUMPRIMENTO = "Cliente só cumprimentou. O robô perguntou o que ele precisa e passou a conversa para você";

/** O robô cumprimentou, passou para a equipe e o cliente não escreveu mais nada: nada novo a perguntar. */
export function soCumprimentouENadaMais(mensagens: MensagemConversa[], estado: EstadoAgente | null | undefined): boolean {
  const e = estado ?? {};
  if (!e.simples_em || !e.chamou_operador || !(e.simples ?? []).includes("cumprimento")) return false;
  const doCliente = mensagens.filter((m) => !m.from_me);
  return doCliente.length > 0 && doCliente.every((m) => m.created_at <= e.simples_em!);
}

/** Texto aprovado com a saudação do período, quando o cliente cumprimentou e ninguém respondeu ao cumprimento. */
export function textoSimples(aprovado: string, saudacao: string | null): string {
  const texto = String(aprovado ?? "").split(/\n-{3,}\n/)[0].trim();
  if (!texto || /\{\{/.test(texto)) return "";
  return saudacao && !comecaComCumprimento(texto) ? `${saudacao}!\n${texto}` : texto;
}
